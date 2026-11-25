import type { CSSProperties } from 'react';
import type { FileInfo } from '../lib/types';
import { fileUrl } from '../lib/api';
import { ICON_STROKE, KIND_BAR, KIND_ICON_MAP, FolderIcon } from '../lib/icons';
import { formatDate, formatSize } from '../lib/utils';

interface Props {
  items: FileInfo[];
  selected: Set<string>;
  active: FileInfo | null;
  onOpen: (item: FileInfo) => void;
  onSelect: (path: string, additive: boolean) => void;
  onContextMenu: (e: React.MouseEvent, target: FileInfo) => void;
}

export default function FileGrid({
  items,
  selected,
  active,
  onOpen,
  onSelect,
  onContextMenu,
}: Props) {
  if (items.length === 0) return null;

  return (
    <div className="grid">
      {items.map((item) => {
        const Icon = item.is_dir ? FolderIcon : KIND_ICON_MAP[item.kind];
        const bar = item.is_dir ? 'var(--kind-folder)' : KIND_BAR[item.kind];
        return (
          <div
            key={item.path}
            className={`card${selected.has(item.path) ? ' selected' : ''}${
              active?.path === item.path ? ' active' : ''
            }`}
            style={{ '--kind-bar': bar } as CSSProperties}
            onClick={(e) => {
              onSelect(item.path, e.ctrlKey || e.metaKey || e.shiftKey);
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              onOpen(item);
            }}
            onDoubleClick={() => onOpen(item)}
            onContextMenu={(e) => {
              e.preventDefault();
              onSelect(item.path, false);
              onContextMenu(e, item);
            }}
          >
            <div className={`card-thumb${item.kind === 'image' && !item.is_dir ? ' has-image' : ''}`}>
              {item.kind === 'image' && !item.is_dir ? (
                <img src={fileUrl(item.path)} alt={item.name} loading="lazy" />
              ) : (
                <span className="thumb-icon">
                  <Icon size={item.is_dir ? 28 : 26} strokeWidth={ICON_STROKE} />
                </span>
              )}
              {item.is_dir && item.child_count !== null && (
                <span className="item-count">{item.child_count}</span>
              )}
            </div>
            <div className="card-body">
              <div className="card-name" title={item.name}>
                {item.name}
              </div>
              <div className="card-sub">
                <span>{item.is_dir ? '文件夹' : formatSize(item.size)}</span>
                {!item.is_dir && <span>{formatDate(item.modified)}</span>}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
