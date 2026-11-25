import http from 'node:http';
import path from 'node:path';
import { createReadStream, existsSync } from 'node:fs';
import { mkdir, writeFile, unlink, stat, readdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { PATHS, getSnapshot, mutate, fileExists, removeStoredFile } from './store.js';

const PORT = Number(process.env.PORT || 4173);
const HOST = process.env.HOST || '127.0.0.1';

const CATEGORY_KINDS = new Set(['image', 'audio', 'doc', 'other']);
const KIND_BY_EXT = {
  '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.gif': 'image', '.webp': 'image',
  '.bmp': 'image', '.svg': 'image', '.ico': 'image',
  '.mp3': 'audio', '.wav': 'audio', '.ogg': 'audio', '.m4a': 'audio', '.flac': 'audio',
  '.aac': 'audio',
  '.md': 'doc', '.txt': 'doc', '.pdf': 'doc', '.docx': 'doc', '.xlsx': 'doc',
  '.csv': 'doc', '.json': 'doc', '.yaml': 'doc', '.yml': 'doc', '.pptx': 'doc',
};

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.webp': 'image/webp', '.bmp': 'image/bmp', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.m4a': 'audio/mp4',
  '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.md': 'text/markdown; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf', '.json': 'application/json; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8', '.yaml': 'text/yaml; charset=utf-8', '.yml': 'text/yaml; charset=utf-8',
};

const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;

function detectKind(filename, explicit) {
  if (explicit && CATEGORY_KINDS.has(explicit)) return explicit;
  const ext = path.extname(filename).toLowerCase();
  return KIND_BY_EXT[ext] || 'other';
}

function mimeFor(filename) {
  const ext = path.extname(filename).toLowerCase();
  return MIME[ext] || 'application/octet-stream';
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sendError(res, status, message) {
  sendJson(res, status, { error: message });
}

/** 只允许安全文件名，防止路径穿越 */
function sanitizeName(name) {
  return path.basename(String(name || '')).replace(/[\\/:*?"<>|]/g, '_').trim();
}

async function readBody(req, limit = MAX_UPLOAD_BYTES) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const err = new Error('请求体超过大小限制');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function parseJsonBody(req) {
  const buf = await readBody(req, 10 * 1024 * 1024);
  if (!buf.length) return {};
  try {
    return JSON.parse(buf.toString('utf8'));
  } catch {
    const err = new Error('请求体不是合法 JSON');
    err.statusCode = 400;
    throw err;
  }
}

/** 极简 multipart/form-data 解析：取第一个文件字段和一个普通字段 */
function parseMultipart(buf, contentType) {
  const match = /boundary=(?:"([^"]+)"|([^;]+))/i.exec(contentType);
  if (!match) return null;
  const boundary = `--${match[1] || match[2]}`.trim();
  const bBuf = Buffer.from(boundary);
  const parts = [];
  let index = buf.indexOf(bBuf);
  if (index === -1) return null;

  while (index !== -1) {
    const partStart = index + bBuf.length;
    if (buf.slice(partStart, partStart + 2).toString() === '--') break;
    const headerStart = partStart + 2;
    const headerEnd = buf.indexOf('\r\n\r\n', headerStart);
    if (headerEnd === -1) break;
    const rawHeaders = buf.slice(headerStart, headerEnd).toString('utf8');
    const next = buf.indexOf(bBuf, headerEnd);
    const bodyEnd = next === -1 ? buf.length : next - 2;
    const body = buf.slice(headerEnd + 4, bodyEnd);

    const nameMatch = /name="([^"]*)"/i.exec(rawHeaders);
    const filenameMatch = /filename="([^"]*)"/i.exec(rawHeaders);
    const typeMatch = /Content-Type:\s*([^\r\n]+)/i.exec(rawHeaders);
    parts.push({
      name: nameMatch ? nameMatch[1] : '',
      filename: filenameMatch ? filenameMatch[1] : null,
      contentType: typeMatch ? typeMatch[1].trim() : 'application/octet-stream',
      body,
    });

    index = next;
  }
  return parts;
}

/* ---------------- 业务操作 ---------------- */

async function listCategories() {
  const db = await getSnapshot();
  return db.categories.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'));
}

async function createCategory({ name, kind, parentId, description }) {
  const trimmed = String(name || '').trim();
  if (!trimmed) {
    const err = new Error('分类名称不能为空');
    err.statusCode = 400;
    throw err;
  }
  const normalizedKind = CATEGORY_KINDS.has(kind) ? kind : 'other';
  return mutate((db) => {
    const duplicate = db.categories.find(
      (c) => c.name.toLowerCase() === trimmed.toLowerCase()
        && (c.parentId || null) === (parentId || null),
    );
    if (duplicate) {
      const err = new Error(`同级下已存在同名分类「${trimmed}」`);
      err.statusCode = 409;
      throw err;
    }
    const category = {
      id: `cat-${randomUUID().slice(0, 8)}`,
      name: trimmed,
      kind: normalizedKind,
      parentId: parentId || null,
      description: String(description || '').trim(),
      createdAt: new Date().toISOString(),
    };
    db.categories.push(category);
    return category;
  });
}

async function updateCategory(id, patch) {
  return mutate((db) => {
    const category = db.categories.find((c) => c.id === id);
    if (!category) {
      const err = new Error('分类不存在');
      err.statusCode = 404;
      throw err;
    }
    if (patch.name !== undefined) {
      const trimmed = String(patch.name).trim();
      if (!trimmed) {
        const err = new Error('分类名称不能为空');
        err.statusCode = 400;
        throw err;
      }
      category.name = trimmed;
    }
    if (patch.kind !== undefined && CATEGORY_KINDS.has(patch.kind)) category.kind = patch.kind;
    if (patch.description !== undefined) category.description = String(patch.description).trim();
    if (patch.parentId !== undefined) {
      const nextParent = patch.parentId || null;
      if (nextParent === id) {
        const err = new Error('分类不能以自身为父级');
        err.statusCode = 400;
        throw err;
      }
      category.parentId = nextParent;
    }
    category.updatedAt = new Date().toISOString();
    return category;
  });
}

async function deleteCategory(id) {
  return mutate(async (db) => {
    const category = db.categories.find((c) => c.id === id);
    if (!category) {
      const err = new Error('分类不存在');
      err.statusCode = 404;
      throw err;
    }
    const childIds = db.categories.filter((c) => c.parentId === id).map((c) => c.id);
    if (childIds.length) {
      const err = new Error(`该分类下还有 ${childIds.length} 个子分类，请先处理`);
      err.statusCode = 409;
      throw err;
    }
    const owned = db.assets.filter((a) => a.categoryId === id);
    if (owned.length) {
      const err = new Error(`该分类下还有 ${owned.length} 个素材，请先移出或删除`);
      err.statusCode = 409;
      throw err;
    }
    db.categories = db.categories.filter((c) => c.id !== id);
    return { id, deleted: true };
  });
}

/** 收集分类及其所有后代分类 id，供"含子分类"过滤使用 */
function descendantIds(categories, rootId) {
  const ids = new Set([rootId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const c of categories) {
      if (c.parentId && ids.has(c.parentId) && !ids.has(c.id)) {
        ids.add(c.id);
        grew = true;
      }
    }
  }
  return ids;
}

async function listAssets({ categoryId, kind, q }) {
  const db = await getSnapshot();
  let items = db.assets;
  if (categoryId) {
    // 选中父分类时包含其所有子分类，与前端分类树行为一致
    const ids = descendantIds(db.categories, categoryId);
    items = items.filter((a) => a.categoryId && ids.has(a.categoryId));
  }
  if (kind) items = items.filter((a) => a.kind === kind);
  if (q) {
    const needle = String(q).toLowerCase();
    items = items.filter(
      (a) => a.name.toLowerCase().includes(needle)
        || (a.originalName || '').toLowerCase().includes(needle)
        || (a.tags || []).some((t) => String(t).toLowerCase().includes(needle))
        || (a.note || '').toLowerCase().includes(needle),
    );
  }
  return items.sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/** 存储文件名加随机后缀，避免同名覆盖 */
function buildStoredName(originalName, id) {
  const ext = path.extname(originalName);
  const base = path.basename(originalName, ext).replace(/[^\w一-龥-]+/g, '_').slice(0, 60) || 'asset';
  return `${base}__${id}${ext.toLowerCase()}`;
}

async function saveAsset({ originalName, buffer, kind, categoryId, tags, note, width, height, duration }) {
  const id = `asset-${randomUUID().slice(0, 8)}`;
  const safeName = sanitizeName(originalName) || `asset${path.extname(originalName) || ''}`;
  const storedName = buildStoredName(safeName, id);
  const kindFinal = detectKind(safeName, kind);

  await mkdir(PATHS.storage, { recursive: true });
  await writeFile(path.join(PATHS.storage, storedName), buffer);

  const now = new Date().toISOString();
  const asset = {
    id,
    name: path.basename(safeName, path.extname(safeName)),
    originalName: safeName,
    storedName,
    kind: kindFinal,
    categoryId: categoryId || null,
    size: buffer.length,
    mime: mimeFor(safeName),
    tags: Array.isArray(tags) ? tags.map((t) => String(t).trim()).filter(Boolean) : [],
    note: String(note || '').trim(),
    width: width ?? null,
    height: height ?? null,
    duration: duration ?? null,
    createdAt: now,
    updatedAt: now,
  };

  return mutate((db) => {
    db.assets.push(asset);
    return asset;
  });
}

async function updateAsset(id, patch) {
  return mutate((db) => {
    const asset = db.assets.find((a) => a.id === id);
    if (!asset) {
      const err = new Error('素材不存在');
      err.statusCode = 404;
      throw err;
    }
    if (patch.name !== undefined) {
      const trimmed = String(patch.name).trim();
      if (!trimmed) {
        const err = new Error('素材名称不能为空');
        err.statusCode = 400;
        throw err;
      }
      asset.name = trimmed;
    }
    if (patch.categoryId !== undefined) asset.categoryId = patch.categoryId || null;
    if (patch.kind !== undefined && CATEGORY_KINDS.has(patch.kind)) asset.kind = patch.kind;
    if (patch.tags !== undefined) {
      asset.tags = Array.isArray(patch.tags) ? patch.tags.map((t) => String(t).trim()).filter(Boolean) : [];
    }
    if (patch.note !== undefined) asset.note = String(patch.note).trim();
    asset.updatedAt = new Date().toISOString();
    return asset;
  });
}

async function deleteAsset(id) {
  const db = await getSnapshot();
  const asset = db.assets.find((a) => a.id === id);
  if (!asset) {
    const err = new Error('素材不存在');
    err.statusCode = 404;
    throw err;
  }
  await removeStoredFile(asset.storedName);
  await mutate((inner) => {
    inner.assets = inner.assets.filter((a) => a.id !== id);
    return true;
  });
  return { id, deleted: true };
}

/* ---------------- 路由 ---------------- */

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method;

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, storage: PATHS.storage });
  }

  if (method === 'GET' && pathname === '/api/categories') {
    return sendJson(res, 200, { categories: await listCategories() });
  }

  if (method === 'POST' && pathname === '/api/categories') {
    const body = await parseJsonBody(req);
    return sendJson(res, 201, { category: await createCategory(body) });
  }

  const catMatch = /^\/api\/categories\/([^/]+)$/.exec(pathname);
  if (catMatch) {
    const id = decodeURIComponent(catMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      const body = await parseJsonBody(req);
      return sendJson(res, 200, { category: await updateCategory(id, body) });
    }
    if (method === 'DELETE') {
      return sendJson(res, 200, await deleteCategory(id));
    }
  }

  if (method === 'GET' && pathname === '/api/assets') {
    const assets = await listAssets({
      categoryId: url.searchParams.get('categoryId'),
      kind: url.searchParams.get('kind'),
      q: url.searchParams.get('q'),
    });
    return sendJson(res, 200, { assets });
  }

  if (method === 'POST' && pathname === '/api/assets') {
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      const err = new Error('请使用 multipart/form-data 上传');
      err.statusCode = 415;
      throw err;
    }
    const buf = await readBody(req);
    const parts = parseMultipart(buf, contentType);
    if (!parts) {
      const err = new Error('multipart 解析失败');
      err.statusCode = 400;
      throw err;
    }
    const filePart = parts.find((p) => p.filename !== null);
    if (!filePart) {
      const err = new Error('未找到上传文件');
      err.statusCode = 400;
      throw err;
    }
    const field = (name) => {
      const p = parts.find((x) => x.name === name && x.filename === null);
      return p ? p.body.toString('utf8') : '';
    };
    const tagsRaw = field('tags');
    const asset = await saveAsset({
      originalName: filePart.filename,
      buffer: filePart.body,
      kind: field('kind') || undefined,
      categoryId: field('categoryId') || null,
      tags: tagsRaw ? tagsRaw.split(/[,，]/).map((t) => t.trim()).filter(Boolean) : [],
      note: field('note'),
      width: field('width') ? Number(field('width')) : null,
      height: field('height') ? Number(field('height')) : null,
      duration: field('duration') ? Number(field('duration')) : null,
    });
    return sendJson(res, 201, { asset });
  }

  const assetMatch = /^\/api\/assets\/([^/]+)$/.exec(pathname);
  if (assetMatch) {
    const id = decodeURIComponent(assetMatch[1]);
    if (method === 'PATCH' || method === 'PUT') {
      const body = await parseJsonBody(req);
      return sendJson(res, 200, { asset: await updateAsset(id, body) });
    }
    if (method === 'DELETE') {
      return sendJson(res, 200, await deleteAsset(id));
    }
  }

  const fileMatch = /^\/api\/assets\/([^/]+)\/file$/.exec(pathname);
  if (fileMatch && method === 'GET') {
    const id = decodeURIComponent(fileMatch[1]);
    const db = await getSnapshot();
    const asset = db.assets.find((a) => a.id === id);
    if (!asset) return sendError(res, 404, '素材不存在');
    const abs = path.join(PATHS.storage, asset.storedName);
    if (!existsSync(abs)) return sendError(res, 404, '素材文件缺失');
    const info = await stat(abs);
    res.writeHead(200, {
      'Content-Type': asset.mime || mimeFor(asset.originalName),
      'Content-Length': info.size,
      'Content-Disposition': `inline; filename*=UTF-8''${encodeURIComponent(asset.originalName)}`,
      'Cache-Control': 'no-cache',
    });
    return createReadStream(abs).pipe(res);
  }

  return sendError(res, 404, '接口不存在');
}

const MIME_STATIC = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

async function serveStatic(res, pathname) {
  const rel = pathname === '/' ? '/index.html' : pathname;
  const abs = path.join(PATHS.root, 'public', path.normalize(rel).replace(/^([/\\])+/, ''));
  if (!abs.startsWith(path.join(PATHS.root, 'public'))) return sendError(res, 403, '禁止访问');
  if (!existsSync(abs)) return sendError(res, 404, '文件不存在');
  const ext = path.extname(abs).toLowerCase();
  res.writeHead(200, { 'Content-Type': MIME_STATIC[ext] || 'application/octet-stream' });
  return createReadStream(abs).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else {
      await serveStatic(res, url.pathname);
    }
  } catch (err) {
    const status = err.statusCode || 500;
    if (status >= 500) console.error('[server]', err);
    if (!res.headersSent) sendError(res, status, err.message || '服务器内部错误');
    else res.end();
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Asset Studio 已启动: http://${HOST}:${PORT}`);
  console.log(`存储目录: ${PATHS.storage}`);
});

export { server, saveAsset, createCategory, listCategories, listAssets, updateAsset, deleteAsset, deleteCategory, updateCategory, buildStoredName, sanitizeName, detectKind };
