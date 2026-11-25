import type {
  FileInfo,
  ListResponse,
  PreviewData,
  SearchResponse,
  TreeNode,
  TrashItem,
} from './types';

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = { detail: text };
    }
  }
  if (!res.ok) {
    const detail = (data as { detail?: string }).detail;
    throw new Error(detail || `请求失败 (${res.status})`);
  }
  return data as T;
}

const json = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

export const api = {
  health: () => request<{ ok: boolean; assets_root: string }>('/api/health'),

  list: (path: string) =>
    request<ListResponse>(`/api/list?path=${encodeURIComponent(path)}`),

  tree: (path: string) =>
    request<{ path: string; children: TreeNode[] }>(
      `/api/tree?path=${encodeURIComponent(path)}`,
    ),

  mkdir: (path: string, name: string) =>
    request<FileInfo>('/api/dirs', json({ path, name })),

  rename: (path: string, newName: string) =>
    request<FileInfo>('/api/rename', json({ path, new_name: newName })),

  move: (paths: string[], dest: string) =>
    request<FileInfo[]>('/api/move', json({ paths, dest })),

  copy: (paths: string[], dest: string) =>
    request<FileInfo[]>('/api/copy', json({ paths, dest })),

  remove: (paths: string[], permanent = false) =>
    request<{ deleted: number; permanent: boolean }>(
      '/api/delete',
      json({ paths, permanent }),
    ),

  upload: (files: File[], path: string, overwrite = false) => {
    const fd = new FormData();
    files.forEach((f) => fd.append('files', f, f.name));
    fd.append('path', path);
    fd.append('overwrite', String(overwrite));
    return request<{ saved: FileInfo[] }>('/api/upload', { method: 'POST', body: fd });
  },

  preview: (path: string) =>
    request<PreviewData>(`/api/preview/${path.split('/').map(encodeURIComponent).join('/')}`),

  save: (path: string, content: string, create = false) =>
    request<{ name: string; path: string; size: number; modified: number }>(
      '/api/save',
      json({ path, content, create }),
    ),

  search: (q: string, content = true) =>
    request<SearchResponse>(
      `/api/search?q=${encodeURIComponent(q)}&content=${content}`,
    ),

  trash: () => request<{ items: TrashItem[] }>('/api/trash'),

  restore: (trashPath: string) =>
    request<FileInfo>('/api/trash/restore', json({ trash_path: trashPath })),

  purge: (trashPath?: string) =>
    request<{ deleted: number }>('/api/trash/purge', json({ trash_path: trashPath })),
};

export const fileUrl = (path: string, download = false) =>
  `/api/${download ? 'download' : 'files'}/${path
    .split('/')
    .filter(Boolean)
    .map(encodeURIComponent)
    .join('/')}`;
