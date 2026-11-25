/* Asset Studio 前端逻辑 */

const state = {
  categories: [],
  assets: [],
  viewCategoryId: null,
  viewKind: '',
  query: '',
  editingCategoryId: null,
  pendingFiles: [],
  detailAssetId: null,
};

const $ = (id) => document.getElementById(id);
const el = {
  tree: $('tree'),
  grid: $('grid'),
  empty: $('empty'),
  viewTitle: $('viewTitle'),
  viewCount: $('viewCount'),
  search: $('searchInput'),
  statTotal: $('statTotal'),
  statCats: $('statCats'),
  statSize: $('statSize'),
  toast: $('toast'),
};

/* ---------- 工具 ---------- */

const KIND_ICON = { image: '🖼', audio: '🔊', doc: '📄', other: '📦' };
const KIND_LABEL = { image: '图片', audio: '音频', doc: '文档', other: '其他' };

function formatSize(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${(bytes / 1024 ** i).toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function formatDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

let toastTimer;
function toast(message, isError = false) {
  el.toast.textContent = message;
  el.toast.className = isError ? 'toast error' : 'toast';
  el.toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.toast.hidden = true; }, 2800);
}

async function api(url, options = {}) {
  const res = await fetch(url, options);
  const text = await res.text();
  let data = {};
  if (text) {
    try { data = JSON.parse(text); } catch { data = { error: text }; }
  }
  if (!res.ok) throw new Error(data.error || `请求失败 (${res.status})`);
  return data;
}

/* ---------- 数据加载 ---------- */

async function loadAll() {
  const [catRes, assetRes] = await Promise.all([
    api('/api/categories'),
    api('/api/assets'),
  ]);
  state.categories = catRes.categories;
  state.assets = assetRes.assets;
  renderTree();
  renderGrid();
  renderStats();
  syncCategorySelects();
}

function categoryById(id) {
  return state.categories.find((c) => c.id === id);
}

function childrenOf(parentId) {
  return state.categories.filter((c) => (c.parentId || null) === (parentId || null));
}

function assetCount(categoryId) {
  return state.assets.filter((a) => a.categoryId === categoryId).length;
}

function descendantsOf(categoryId) {
  const ids = [categoryId];
  const walk = (pid) => {
    for (const c of childrenOf(pid)) {
      ids.push(c.id);
      walk(c.id);
    }
  };
  walk(categoryId);
  return ids;
}

/* ---------- 分类树 ---------- */

function renderTree() {
  el.tree.innerHTML = '';
  const root = document.createElement('ul');

  const allRow = document.createElement('li');
  allRow.innerHTML = `
    <div class="tree-row ${state.viewCategoryId === null && !state.viewKind ? 'active' : ''}" data-cat-id="">
      <span class="tree-icon">📚</span>
      <span class="tree-name">全部素材</span>
      <span class="tree-count">${state.assets.length}</span>
    </div>`;
  root.appendChild(allRow);

  for (const category of childrenOf(null)) {
    root.appendChild(buildTreeNode(category));
  }
  el.tree.appendChild(root);

  el.tree.querySelectorAll('.tree-row').forEach((row) => {
    row.addEventListener('click', (e) => {
      if (e.target.closest('.tree-actions')) return;
      const id = row.dataset.catId || null;
      state.viewCategoryId = id;
      state.viewKind = '';
      document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
      document.querySelector('.filter-chip[data-kind=""]').classList.add('active');
      renderTree();
      renderGrid();
    });
  });
}

function buildTreeNode(category) {
  const li = document.createElement('li');
  const kids = childrenOf(category.id);
  const count = descendantsOf(category.id)
    .reduce((sum, id) => sum + assetCount(id), 0);

  const row = document.createElement('div');
  row.className = `tree-row ${state.viewCategoryId === category.id ? 'active' : ''}`;
  row.dataset.catId = category.id;
  row.innerHTML = `
    <span class="tree-icon">${KIND_ICON[category.kind] || '📁'}</span>
    <span class="tree-name" title="${category.name}">${escapeHtml(category.name)}</span>
    <span class="tree-count">${count}</span>
    <span class="tree-actions">
      <button data-act="edit" title="重命名">✎</button>
      <button data-act="del" title="删除">🗑</button>
    </span>`;

  row.querySelector('[data-act="edit"]').addEventListener('click', (e) => {
    e.stopPropagation();
    openCategoryModal(category);
  });
  row.querySelector('[data-act="del"]').addEventListener('click', (e) => {
    e.stopPropagation();
    deleteCategory(category);
  });

  li.appendChild(row);

  if (kids.length) {
    const ul = document.createElement('ul');
    for (const kid of kids) ul.appendChild(buildTreeNode(kid));
    li.appendChild(ul);
  }
  return li;
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

/* ---------- 素材网格 ---------- */

function visibleAssets() {
  let items = state.assets;
  if (state.viewCategoryId) {
    const ids = descendantsOf(state.viewCategoryId);
    items = items.filter((a) => ids.includes(a.categoryId));
  }
  if (state.viewKind) items = items.filter((a) => a.kind === state.viewKind);
  if (state.query) {
    const q = state.query.toLowerCase();
    items = items.filter((a) =>
      a.name.toLowerCase().includes(q)
      || a.originalName.toLowerCase().includes(q)
      || (a.note || '').toLowerCase().includes(q)
      || (a.tags || []).some((t) => t.toLowerCase().includes(q)));
  }
  return items;
}

function renderGrid() {
  const items = visibleAssets();
  el.grid.innerHTML = '';
  el.empty.hidden = items.length > 0;

  for (const asset of items) {
    el.grid.appendChild(buildCard(asset));
  }

  el.viewCount.textContent = items.length;
  if (state.viewKind) {
    el.viewTitle.textContent = `${KIND_LABEL[state.viewKind]}素材`;
  } else if (state.viewCategoryId) {
    el.viewTitle.textContent = categoryById(state.viewCategoryId)?.name || '分类';
  } else {
    el.viewTitle.textContent = '全部素材';
  }
}

function buildCard(asset) {
  const card = document.createElement('div');
  card.className = 'card';

  const thumb = document.createElement('div');
  thumb.className = 'card-thumb';
  const badge = document.createElement('span');
  badge.className = 'kind-badge';
  badge.textContent = KIND_LABEL[asset.kind] || '其他';
  thumb.appendChild(badge);

  if (asset.kind === 'image') {
    const img = document.createElement('img');
    img.src = `/api/assets/${asset.id}/file`;
    img.alt = asset.name;
    img.loading = 'lazy';
    thumb.appendChild(img);
  } else {
    const icon = document.createElement('span');
    icon.className = 'thumb-icon';
    icon.textContent = KIND_ICON[asset.kind] || '📦';
    thumb.appendChild(icon);
  }

  const body = document.createElement('div');
  body.className = 'card-body';
  const name = document.createElement('div');
  name.className = 'card-name';
  name.textContent = asset.name;
  name.title = asset.originalName;
  body.appendChild(name);

  const sub = document.createElement('div');
  sub.className = 'card-sub';
  const cat = categoryById(asset.categoryId);
  sub.innerHTML = `<span>${formatSize(asset.size)}</span><span>${formatDate(asset.createdAt)}</span>`
    + (cat ? `<span>· ${escapeHtml(cat.name)}</span>` : '');
  body.appendChild(sub);

  if (asset.tags?.length) {
    const tagWrap = document.createElement('div');
    tagWrap.className = 'card-sub';
    tagWrap.innerHTML = asset.tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join('');
    body.appendChild(tagWrap);
  }

  card.appendChild(thumb);
  card.appendChild(body);
  card.addEventListener('click', () => openDetail(asset.id));
  return card;
}

function renderStats() {
  el.statTotal.textContent = state.assets.length;
  el.statCats.textContent = state.categories.length;
  const total = state.assets.reduce((sum, a) => sum + (a.size || 0), 0);
  el.statSize.textContent = formatSize(total);
}

/* ---------- 分类弹窗 ---------- */

function syncCategorySelects() {
  const parent = $('catParent');
  const current = parent.value;
  parent.innerHTML = '<option value="">（顶级分类）</option>';
  for (const c of state.categories) {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    parent.appendChild(opt);
  }
  parent.value = current;

  const up = $('upCategory');
  const upCurrent = up.value;
  up.innerHTML = '<option value="">（未分类）</option>';
  for (const c of state.categories) {
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    up.appendChild(opt);
  }
  up.value = upCurrent;
}

function openCategoryModal(category = null) {
  state.editingCategoryId = category?.id || null;
  $('catModalTitle').textContent = category ? '编辑分类' : '新建分类';
  $('catName').value = category?.name || '';
  $('catDesc').value = category?.description || '';
  $('catKind').value = category?.kind || 'other';

  const parent = $('catParent');
  parent.innerHTML = '<option value="">（顶级分类）</option>';
  for (const c of state.categories) {
    if (c.id === state.editingCategoryId) continue;
    const opt = document.createElement('option');
    opt.value = c.id;
    opt.textContent = c.name;
    parent.appendChild(opt);
  }
  parent.value = category?.parentId || '';

  $('catError').hidden = true;
  $('catModal').hidden = false;
  setTimeout(() => $('catName').focus(), 30);
}

async function submitCategory() {
  const name = $('catName').value.trim();
  const payload = {
    name,
    parentId: $('catParent').value || null,
    kind: $('catKind').value,
    description: $('catDesc').value.trim(),
  };
  const errorBox = $('catError');
  try {
    if (state.editingCategoryId) {
      await api(`/api/categories/${state.editingCategoryId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      toast('分类已更新');
    } else {
      await api('/api/categories', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      toast('分类已创建');
    }
    $('catModal').hidden = true;
    await loadAll();
  } catch (err) {
    errorBox.textContent = err.message;
    errorBox.hidden = false;
  }
}

async function deleteCategory(category) {
  if (!confirm(`确定删除分类「${category.name}」？`)) return;
  try {
    await api(`/api/categories/${category.id}`, { method: 'DELETE' });
    if (state.viewCategoryId === category.id) state.viewCategoryId = null;
    toast('分类已删除');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

/* ---------- 上传 ---------- */

function openUpload() {
  state.pendingFiles = [];
  $('fileList').innerHTML = '';
  $('upError').hidden = true;
  $('upSubmit').disabled = true;
  $('upTags').value = '';
  $('upNote').value = '';
  $('uploadModal').hidden = false;
}

function renderPendingFiles() {
  const list = $('fileList');
  list.innerHTML = '';
  for (const file of state.pendingFiles) {
    const li = document.createElement('li');
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const icon = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext) ? '🖼'
      : ['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac'].includes(ext) ? '🔊'
        : ['md', 'txt', 'pdf', 'docx', 'xlsx', 'csv', 'json'].includes(ext) ? '📄' : '📦';
    li.innerHTML = `<span class="fi">${icon}</span><span class="fn" title="${escapeHtml(file.name)}">${escapeHtml(file.name)}</span>`
      + `<span class="fs">${formatSize(file.size)}</span>`;
    list.appendChild(li);
  }
  $('upSubmit').disabled = state.pendingFiles.length === 0;
}

function addFiles(fileList) {
  const incoming = Array.from(fileList || []);
  const existing = new Set(state.pendingFiles.map((f) => `${f.name}:${f.size}`));
  for (const f of incoming) {
    const key = `${f.name}:${f.size}`;
    if (!existing.has(key)) {
      state.pendingFiles.push(f);
      existing.add(key);
    }
  }
  renderPendingFiles();
}

async function submitUpload() {
  const errorBox = $('upError');
  errorBox.hidden = true;
  const categoryId = $('upCategory').value;
  const tags = $('upTags').value.trim();
  const note = $('upNote').value.trim();
  const btn = $('upSubmit');
  btn.disabled = true;
  btn.textContent = '上传中…';

  let done = 0;
  try {
    for (const file of state.pendingFiles) {
      const fd = new FormData();
      fd.append('file', file, file.name);
      if (categoryId) fd.append('categoryId', categoryId);
      if (tags) fd.append('tags', tags);
      if (note) fd.append('note', note);
      await api('/api/assets', { method: 'POST', body: fd });
      done += 1;
    }
    $('uploadModal').hidden = true;
    toast(`成功上传 ${done} 个素材`);
    await loadAll();
  } catch (err) {
    errorBox.textContent = `${err.message}（已成功 ${done} 个）`;
    errorBox.hidden = false;
    await loadAll();
  } finally {
    btn.disabled = false;
    btn.textContent = '开始上传';
    renderPendingFiles();
  }
}

/* ---------- 详情 ---------- */

function openDetail(assetId) {
  const asset = state.assets.find((a) => a.id === assetId);
  if (!asset) return;
  state.detailAssetId = assetId;

  $('detailTitle').textContent = asset.name;
  const preview = $('detailPreview');
  preview.innerHTML = '';
  if (asset.kind === 'image') {
    const img = document.createElement('img');
    img.src = `/api/assets/${asset.id}/file`;
    img.alt = asset.name;
    preview.appendChild(img);
  } else if (asset.kind === 'audio') {
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.src = `/api/assets/${asset.id}/file`;
    preview.appendChild(audio);
  } else {
    const icon = document.createElement('span');
    icon.style.fontSize = '52px';
    icon.style.opacity = '.45';
    icon.textContent = KIND_ICON[asset.kind] || '📦';
    preview.appendChild(icon);
  }

  const cat = categoryById(asset.categoryId);
  const rows = [
    ['文件名', asset.originalName],
    ['类型', KIND_LABEL[asset.kind] || '其他'],
    ['所属分类', cat ? cat.name : '未分类'],
    ['大小', formatSize(asset.size)],
    ['尺寸', asset.width && asset.height ? `${asset.width} × ${asset.height}` : '—'],
    ['时长', asset.duration ? `${asset.duration}s` : '—'],
    ['标签', asset.tags?.length ? asset.tags.join('、') : '—'],
    ['备注', asset.note || '—'],
    ['创建时间', formatDate(asset.createdAt)],
  ];
  $('detailMeta').innerHTML = rows.map(([k, v]) =>
    `<div class="detail-row"><span class="k">${k}</span><span class="v">${escapeHtml(v)}</span></div>`).join('');

  $('btnDetailDownload').href = `/api/assets/${asset.id}/file`;
  $('detailModal').hidden = false;
}

async function deleteAsset() {
  const asset = state.assets.find((a) => a.id === state.detailAssetId);
  if (!asset) return;
  if (!confirm(`确定删除素材「${asset.name}」？该操作不可撤销。`)) return;
  try {
    await api(`/api/assets/${asset.id}`, { method: 'DELETE' });
    $('detailModal').hidden = true;
    toast('素材已删除');
    await loadAll();
  } catch (err) {
    toast(err.message, true);
  }
}

/* ---------- 事件绑定 ---------- */

$('btnNewCategory').addEventListener('click', () => openCategoryModal());
$('catSubmit').addEventListener('click', submitCategory);
$('catName').addEventListener('keydown', (e) => { if (e.key === 'Enter') submitCategory(); });

$('btnUpload').addEventListener('click', openUpload);
$('btnUploadEmpty').addEventListener('click', openUpload);
$('upSubmit').addEventListener('click', submitUpload);

$('fileInput').addEventListener('change', (e) => addFiles(e.target.files));

const dropzone = $('dropzone');
['dragenter', 'dragover'].forEach((evt) => dropzone.addEventListener(evt, (e) => {
  e.preventDefault();
  dropzone.classList.add('drag');
}));
['dragleave', 'drop'].forEach((evt) => dropzone.addEventListener(evt, (e) => {
  e.preventDefault();
  dropzone.classList.remove('drag');
}));
dropzone.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));

document.querySelectorAll('.filter-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('.filter-chip').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    state.viewKind = chip.dataset.kind;
    state.viewCategoryId = null;
    renderTree();
    renderGrid();
  });
});

let searchTimer;
el.search.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.query = e.target.value.trim();
    renderGrid();
  }, 180);
});

$('btnDetailDelete').addEventListener('click', deleteAsset);

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => {
    btn.closest('.modal-mask').hidden = true;
  });
});

document.querySelectorAll('.modal-mask').forEach((mask) => {
  mask.addEventListener('click', (e) => {
    if (e.target === mask) mask.hidden = true;
  });
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.querySelectorAll('.modal-mask').forEach((m) => { m.hidden = true; });
  }
});

/* ---------- 启动 ---------- */

loadAll().catch((err) => toast(`加载失败：${err.message}`, true));
