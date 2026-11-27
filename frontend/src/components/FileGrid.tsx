import { ChevronRight } from 'lucide-react';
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
    <div className="file-groups">
      {[
        { title: '文件夹', entries: items.filter((item) => item.is_dir), isFolderGroup: true },
        { title: '文件', entries: items.filter((item) => !item.is_dir), isFolderGroup: false },
      ].filter(({ entries }) => entries.length > 0).map(({ title, entries, isFolderGroup }) => (
        <section className="file-group" key={title}>
          <h2>{title}</h2>
          <div className={`grid${isFolderGroup ? ' folder-grid' : ''}`}>
            {entries.map((item) => {
              const Icon = item.is_dir ? FolderIcon : KIND_ICON_MAP[item.kind];
              const bar = item.is_dir ? 'var(--kind-folder)' : KIND_BAR[item.kind];
              return (
                <button
                  type="button"
                  aria-label={item.name}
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
                  <span className={`card-thumb${item.kind === 'image' && !item.is_dir ? ' has-image' : ''}`}>
                    {item.kind === 'image' && !item.is_dir ? (
                      <img src={fileUrl(item.path)} alt={item.name} loading="lazy" />
                    ) : (
                      <span className="thumb-icon">
                        <Icon size={item.is_dir ? 28 : 26} strokeWidth={ICON_STROKE} />
                      </span>
                    )}
                  </span>
                  <span className="card-body">
                    <span className="card-name" title={item.name}>
                      {item.name}
                    </span>
                    <span className="card-sub">
                      <span>{item.is_dir ? `${item.child_count ?? 0} 项` : formatSize(item.size)}</span>
                      {!item.is_dir && <span>{formatDate(item.modified)}</span>}
                    </span>
                  </span>
                  {item.is_dir && <ChevronRight className="folder-arrow" size={15} aria-hidden="true" />}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
