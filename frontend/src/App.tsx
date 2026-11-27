import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { FolderOpen } from 'lucide-react';
import { api, fileUrl } from './lib/api';
import type { FileInfo, ListResponse, TrashItem } from './lib/types';
import { formatSize } from './lib/utils';
import { ICON_STROKE } from './lib/icons';
import Sidebar from './components/Sidebar';
import Toolbar from './components/Toolbar';
import FileGrid from './components/FileGrid';
import FileList from './components/FileList';
import PreviewPanel from './components/PreviewPanel';
import MarkdownEditor from './components/MarkdownEditor';
import TrashView from './components/TrashView';
import Modal from './components/Modal';
import Toast from './components/Toast';
import ContextMenu from './components/ContextMenu';

export type ViewMode = 'grid' | 'list';
export type Theme = 'light' | 'dark';

export interface ToastState {
  message: string;
  kind: 'info' | 'error';
}

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmText?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export default function App() {
  const [theme, setTheme] = useState<Theme>(
    () => (localStorage.getItem('ga-theme') as Theme) || 'light',
  );
  const [cwd, setCwd] = useState('');
  const [listing, setListing] = useState<ListResponse>({
    path: '',
    parent: null,
    folders: [],
    files: [],
  });
  const [view, setView] = useState<ViewMode>('grid');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [active, setActive] = useState<FileInfo | null>(null);
  const [editing, setEditing] = useState<FileInfo | null>(null);
  const [showTrash, setShowTrash] = useState(false);
  const [trashItems, setTrashItems] = useState<TrashItem[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmRequest | null>(null);
  const [prompt, setPrompt] = useState<{
    title: string;
    label: string;
    defaultValue: string;
    onSubmit: (value: string) => void;
  } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; target: FileInfo | null } | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [loading, setLoading] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  /* ---------- 主题 ---------- */
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    localStorage.setItem('ga-theme', theme);
  }, [theme]);

  /* ---------- 通知 ---------- */
  const notify = useCallback((message: string, kind: 'info' | 'error' = 'info') => {
    setToast({ message, kind });
  }, []);

  /* ---------- 数据加载 ---------- */
  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const data = await api.list(cwd);
      setListing(data);
      setSelected(new Set());
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [cwd, notify]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loadTrash = useCallback(async () => {
    try {
      const data = await api.trash();
      setTrashItems(data.items);
    } catch (err) {
      notify((err as Error).message, 'error');
    }
  }, [notify]);

  useEffect(() => {
    if (showTrash) void loadTrash();
  }, [showTrash, loadTrash]);

  /* ---------- 选择 ---------- */
  const toggleSelect = useCallback((path: string, additive: boolean) => {
    setSelected((prev) => {
      const next = new Set(additive ? prev : []);
      if (additive && prev.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const clearSelection = useCallback(() => setSelected(new Set()), []);

  const selectedItems = useMemo(
    () =>
      [...listing.folders, ...listing.files].filter((f) => selected.has(f.path)),
    [listing, selected],
  );

  /* ---------- 文件操作 ---------- */
  const handleMkdir = useCallback(() => {
    setPrompt({
      title: '新建文件夹',
      label: '文件夹名称',
      defaultValue: '',
      onSubmit: async (name) => {
        if (!name.trim()) return;
        try {
          await api.mkdir(cwd, name.trim());
          notify('文件夹已创建');
          await refresh();
        } catch (err) {
          notify((err as Error).message, 'error');
        }
      },
    });
  }, [cwd, notify, refresh]);

  const handleRename = useCallback(
    (target: FileInfo) => {
      setPrompt({
        title: '重命名',
        label: '新名称',
        defaultValue: target.name,
        onSubmit: async (name) => {
          if (!name.trim() || name.trim() === target.name) return;
          try {
            await api.rename(target.path, name.trim());
            notify('重命名成功');
            setActive(null);
            await refresh();
          } catch (err) {
            notify((err as Error).message, 'error');
          }
        },
      });
    },
    [notify, refresh],
  );

  const handleDelete = useCallback(
    (targets: FileInfo[]) => {
      if (targets.length === 0) return;
      setConfirm({
        title: '移到回收站',
        message: `确定将 ${targets.length} 个项目移到回收站吗？可在回收站中恢复。`,
        confirmText: '移到回收站',
        danger: true,
        onConfirm: async () => {
          try {
            await api.remove(targets.map((t) => t.path), false);
            notify(`已移到回收站（${targets.length} 项）`);
            setActive(null);
            clearSelection();
            await refresh();
          } catch (err) {
            notify((err as Error).message, 'error');
          }
        },
      });
    },
    [notify, refresh, clearSelection],
  );

  const handleUpload = useCallback(
    async (files: File[]) => {
      if (files.length === 0) return;
      try {
        const res = await api.upload(files, cwd);
        notify(`已上传 ${res.saved.length} 个文件`);
        await refresh();
      } catch (err) {
        notify((err as Error).message, 'error');
      }
    },
    [cwd, notify, refresh],
  );

  const handleDownload = useCallback(
    async (target: FileInfo) => {
      try {
        const res = await fetch(fileUrl(target.path, true));
        if (!res.ok) throw new Error('下载失败');
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = target.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
      } catch (err) {
        notify((err as Error).message, 'error');
      }
    },
    [notify],
  );

  const handleOpen = useCallback(
    (target: FileInfo) => {
      if (target.is_dir) {
        setCwd(target.path);
        setActive(null);
        setShowTrash(false);
        return;
      }
      setActive(target);
      setEditing(null);
    },
    [],
  );

  const handleSaveDoc = useCallback(
    async (path: string, content: string, create = false) => {
      await api.save(path, content, create);
      notify('已保存');
      await refresh();
    },
    [notify, refresh],
  );

  /* ---------- 拖拽上传 ---------- */
  useEffect(() => {
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes('Files')) {
        e.preventDefault();
        setDragOver(true);
      }
    };
    const onDragLeave = (e: DragEvent) => {
      if (e.relatedTarget === null) setDragOver(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      setDragOver(false);
      const files = Array.from(e.dataTransfer?.files ?? []);
      if (files.length) void handleUpload(files);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleUpload]);

  /* ---------- 键盘快捷键 ---------- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      const inInput = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (e.key === 'Escape') {
        setMenu(null);
        setConfirm(null);
        setPrompt(null);
        if (inInput) return;
        clearSelection();
        setActive(null);
      }
      if (inInput) return;
      if (e.key === 'Delete' && selectedItems.length) {
        e.preventDefault();
        handleDelete(selectedItems);
      }
      if (e.key === 'F2' && selectedItems.length === 1) {
        e.preventDefault();
        handleRename(selectedItems[0]);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selectedItems, handleDelete, handleRename, clearSelection]);

  /* ---------- 渲染 ---------- */
  const items = [...listing.folders, ...listing.files];
  const totalSize = listing.files.reduce((sum, f) => sum + f.size, 0);

  return (
    <div className="app">
      <Sidebar
        cwd={cwd}
        onNavigate={(path) => {
          setCwd(path);
          setShowTrash(false);
          setActive(null);
        }}
        onShowTrash={() => {
          setShowTrash(true);
          setActive(null);
        }}
        trashActive={showTrash}
        onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        theme={theme}
      />

      <main className="main">
        <Toolbar
          cwd={cwd}
          folderCount={listing.folders.length}
          fileCount={listing.files.length}
          view={view}
          onViewChange={setView}
          onNavigate={(path) => {
            setCwd(path);
            setShowTrash(false);
            setActive(null);
          }}
          onMkdir={handleMkdir}
          onUploadClick={() => fileInputRef.current?.click()}
          onRefresh={showTrash ? loadTrash : refresh}
          showTrash={showTrash}
          selectedCount={selected.size}
          onDeleteSelected={() => handleDelete(selectedItems)}
          onClearSelection={clearSelection}
          loading={loading}
        />

        {showTrash ? (
          <TrashView
            items={trashItems}
            onRefresh={loadTrash}
            notify={notify}
          />
        ) : (
          <div className={`content${dragOver ? ' drag-over' : ''}`}>
            {view === 'grid' ? (
              <FileGrid
                items={items}
                selected={selected}
                active={active}
                onOpen={handleOpen}
                onSelect={toggleSelect}
                onContextMenu={(e, target) => setMenu({ x: e.clientX, y: e.clientY, target })}
              />
            ) : (
              <FileList
                items={items}
                selected={selected}
                active={active}
                onOpen={handleOpen}
                onSelect={toggleSelect}
                onContextMenu={(e, target) => setMenu({ x: e.clientX, y: e.clientY, target })}
              />
            )}

            {items.length === 0 && !loading && (
              <div className="empty">
                <div className="empty-icon">
                  <FolderOpen size={32} strokeWidth={ICON_STROKE} />
                </div>
                <p className="empty-title">这个文件夹是空的</p>
                <p className="empty-sub">把文件拖进来，或用右上角的上传按钮添加素材</p>
              </div>
            )}
          </div>
        )}

        <div className="statusbar">
          <span>{items.length} 个项目</span>
          <span>{formatSize(totalSize)}</span>
          {selected.size > 0 && <span>已选 {selected.size} 项</span>}
        </div>
      </main>

      {active && !editing && (
        <PreviewPanel
          file={active}
          onClose={() => setActive(null)}
          onEdit={() => setEditing(active)}
          onDownload={() => handleDownload(active)}
          onRename={() => handleRename(active)}
          notify={notify}
        />
      )}

      {editing && (
        <MarkdownEditor
          path={editing.path}
          onClose={() => setEditing(null)}
          onSave={(content) => handleSaveDoc(editing.path, content, false)}
          notify={notify}
        />
      )}

      <ContextMenu
        menu={menu}
        onClose={() => setMenu(null)}
        onRename={(t) => handleRename(t)}
        onDelete={(t) => handleDelete([t])}
        onDownload={(t) => handleDownload(t)}
        onNewFile={() => {
          setPrompt({
            title: '新建 Markdown 文件',
            label: '文件名',
            defaultValue: '未命名.md',
            onSubmit: async (name) => {
              const safe = name.trim().endsWith('.md') ? name.trim() : `${name.trim()}.md`;
              try {
                await api.save(joinCwd(cwd, safe), `# ${safe.replace(/\.md$/, '')}\n`, true);
                notify('文件已创建');
                await refresh();
              } catch (err) {
                notify((err as Error).message, 'error');
              }
            },
          });
        }}
        onNewFolder={handleMkdir}
      />

      <Modal
        open={confirm !== null}
        title={confirm?.title ?? ''}
        onClose={() => setConfirm(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirm(null)}>
              取消
            </button>
            <button
              className={`btn ${confirm?.danger ? 'btn-danger' : 'btn-primary'}`}
              onClick={() => {
                confirm?.onConfirm();
                setConfirm(null);
              }}
            >
              {confirm?.confirmText ?? '确定'}
            </button>
          </>
        }
      >
        <p className="modal-text">{confirm?.message}</p>
      </Modal>

      <Modal
        open={prompt !== null}
        title={prompt?.title ?? ''}
        onClose={() => setPrompt(null)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setPrompt(null)}>
              取消
            </button>
            <button
              className="btn btn-primary"
              onClick={() => {
                const input = document.getElementById('prompt-input') as HTMLInputElement | null;
                if (input) prompt?.onSubmit(input.value);
                setPrompt(null);
              }}
            >
              确定
            </button>
          </>
        }
      >
        <label className="field">
          <span>{prompt?.label}</span>
          <input
            id="prompt-input"
            type="text"
            defaultValue={prompt?.defaultValue ?? ''}
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const input = e.currentTarget;
                prompt?.onSubmit(input.value);
                setPrompt(null);
              }
            }}
          />
        </label>
      </Modal>

      <Toast
        toast={toast}
        onDismiss={() => setToast(null)}
      />

      <input
        ref={fileInputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          void handleUpload(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </div>
  );
}

function joinCwd(cwd: string, name: string): string {
  return cwd ? `${cwd}/${name}` : name;
}
