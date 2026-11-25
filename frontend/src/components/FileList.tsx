import type { CSSProperties } from 'react';
import type { FileInfo } from '../lib/types';
import { ICON_SIZE, ICON_STROKE, KIND_BAR, KIND_ICON_MAP, FolderIcon } from '../lib/icons';
import { formatDate, formatSize, KIND_LABEL } from '../lib/utils';

interface Props {
  items: FileInfo[];
  selected: Set<string>;
  active: FileInfo | null;
  onOpen: (item: FileInfo) => void;
  onSelect: (path: string, additive: boolean) => void;
  onContextMenu: (e: React.MouseEvent, target: FileInfo) => void;
}

export default function FileList({
  items,
  selected,
  active,
  onOpen,
  onSelect,
  onContextMenu,
}: Props) {
  if (items.length === 0) return null;

  return (
    <div className="list-view">
      <div className="list-head">
        <span className="col-name">名称</span>
        <span className="col-kind">类型</span>
        <span className="col-size">大小</span>
        <span className="col-date">修改时间</span>
      </div>
      {items.map((item) => {
        const Icon = item.is_dir ? FolderIcon : KIND_ICON_MAP[item.kind];
        const bar = item.is_dir ? 'var(--kind-folder)' : KIND_BAR[item.kind];
        return (
          <div
            key={item.path}
            className={`list-row${selected.has(item.path) ? ' selected' : ''}${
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
            <span className="col-name">
              <span className="row-icon">
                <Icon size={ICON_SIZE} strokeWidth={ICON_STROKE} />
              </span>
              <span className="row-name" title={item.name}>
                {item.name}
              </span>
            </span>
            <span className="col-kind">{item.is_dir ? '文件夹' : KIND_LABEL[item.kind]}</span>
            <span className="col-size">{item.is_dir ? '—' : formatSize(item.size)}</span>
            <span className="col-date">{formatDate(item.modified)}</span>
          </div>
        );
      })}
    </div>
  );
}
