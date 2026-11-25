import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Download, FilePlus2, FolderPlus, Pencil, Trash2 } from 'lucide-react';
import type { FileInfo } from '../lib/types';
import { ICON_STROKE } from '../lib/icons';

interface Props {
  menu: { x: number; y: number; target: FileInfo | null } | null;
  onClose: () => void;
  onRename: (target: FileInfo) => void;
  onDelete: (target: FileInfo) => void;
  onDownload: (target: FileInfo) => void;
  onNewFile: () => void;
  onNewFolder: () => void;
}

export default function ContextMenu({
  menu,
  onClose,
  onRename,
  onDelete,
  onDownload,
  onNewFile,
  onNewFolder,
}: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });

  useEffect(() => {
    const onDown = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  // 贴近视口边缘时向内翻转
  useLayoutEffect(() => {
    if (!menu || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    let x = menu.x;
    let y = menu.y;
    if (x + rect.width > window.innerWidth - 8) x = window.innerWidth - rect.width - 8;
    if (y + rect.height > window.innerHeight - 8) y = window.innerHeight - rect.height - 8;
    setPos({ x: Math.max(8, x), y: Math.max(8, y) });
  }, [menu]);

  if (!menu) return null;

  const target = menu.target;

  const run = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation();
    onClose();
    fn();
  };

  return (
    <div
      ref={ref}
      className="context-menu"
      style={{ left: pos.x, top: pos.y }}
      onClick={(e) => e.stopPropagation()}
    >
      {target ? (
        <>
          {!target.is_dir && (
            <button className="ctx-item" onClick={run(() => onRename(target))}>
              <Pencil size={15} strokeWidth={ICON_STROKE} />
              重命名
            </button>
          )}
          <button className="ctx-item" onClick={run(() => onDownload(target))}>
            <Download size={15} strokeWidth={ICON_STROKE} />
            下载
          </button>
          <div className="ctx-sep" />
          <button className="ctx-item danger" onClick={run(() => onDelete(target))}>
            <Trash2 size={15} strokeWidth={ICON_STROKE} />
            移到回收站
          </button>
        </>
      ) : (
        <>
          <button className="ctx-item" onClick={run(onNewFolder)}>
            <FolderPlus size={15} strokeWidth={ICON_STROKE} />
            新建文件夹
          </button>
          <button className="ctx-item" onClick={run(onNewFile)}>
            <FilePlus2 size={15} strokeWidth={ICON_STROKE} />
            新建 Markdown
          </button>
        </>
      )}
    </div>
  );
}
