import { mkdir, readFile, writeFile, rename, unlink, stat } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(?:[A-Za-z]:)/, (m) => m.slice(1))), '..');
export const PATHS = {
  root: ROOT,
  data: path.join(ROOT, 'data'),
  storage: path.join(ROOT, 'storage'),
  dbFile: path.join(ROOT, 'data', 'assets.json'),
};

const DEFAULT_DB = {
  version: 1,
  categories: [],
  assets: [],
};

async function ensureDirs() {
  await mkdir(PATHS.data, { recursive: true });
  await mkdir(PATHS.storage, { recursive: true });
}

/** 读取数据库，文件缺失或损坏时回退到空库并保留损坏副本 */
async function readDb() {
  await ensureDirs();
  if (!existsSync(PATHS.dbFile)) return structuredClone(DEFAULT_DB);
  try {
    const raw = await readFile(PATHS.dbFile, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      version: parsed.version ?? 1,
      categories: Array.isArray(parsed.categories) ? parsed.categories : [],
      assets: Array.isArray(parsed.assets) ? parsed.assets : [],
    };
  } catch (err) {
    const backup = `${PATHS.dbFile}.corrupt-${Date.now()}`;
    await rename(PATHS.dbFile, backup);
    console.error(`[store] assets.json 解析失败，已备份到 ${backup}`, err.message);
    return structuredClone(DEFAULT_DB);
  }
}

/** 原子写入：先写临时文件再改名，避免中途崩溃产生半截 JSON */
async function writeDb(db) {
  await ensureDirs();
  const tmp = `${PATHS.dbFile}.tmp-${randomUUID()}`;
  await writeFile(tmp, JSON.stringify(db, null, 2), 'utf8');
  await rename(tmp, PATHS.dbFile);
}

/** 串行化写操作，防止并发写覆盖 */
let writeChain = Promise.resolve();
function withLock(fn) {
  const run = writeChain.then(fn, fn);
  writeChain = run.then(() => undefined, () => undefined);
  return run;
}

export async function getSnapshot() {
  return readDb();
}

export async function mutate(mutator) {
  return withLock(async () => {
    const db = await readDb();
    const result = await mutator(db);
    await writeDb(db);
    return result;
  });
}

export async function fileExists(relPath) {
  try {
    await stat(path.join(PATHS.storage, relPath));
    return true;
  } catch {
    return false;
  }
}

export async function removeStoredFile(relPath) {
  const abs = path.join(PATHS.storage, relPath);
  try {
    await unlink(abs);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
}

export { readDb, writeDb, ensureDirs };
