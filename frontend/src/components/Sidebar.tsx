import { useEffect, useState } from 'react';
import { Archive, ChevronRight, Folder, House, Moon, Sun, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { TreeNode } from '../lib/types';
import { ICON_SIZE, ICON_STROKE } from '../lib/icons';
import type { Theme } from '../App';

interface Props {
  cwd: string;
  onNavigate: (path: string) => void;
  onShowTrash: () => void;
  trashActive: boolean;
  onToggleTheme: () => void;
  theme: Theme;
}

/** 目录树：按需加载子目录 */
function TreeItems({
  path,
  depth,
  cwd,
  onNavigate,
}: {
  path: string;
  depth: number;
  cwd: string;
  onNavigate: (path: string) => void;
}) {
  const [children, setChildren] = useState<TreeNode[] | null>(null);

  useEffect(() => {
    let alive = true;
    api
      .tree(path)
      .then((data) => {
        if (alive) setChildren(data.children);
      })
      .catch(() => {
        if (alive) setChildren([]);
      });
    return () => {
      alive = false;
    };
  }, [path]);

  if (!children || children.length === 0) return null;

  return (
    <>
      {children.map((child) => (
        <TreeBranch key={child.path} node={child} depth={depth} cwd={cwd} onNavigate={onNavigate} />
      ))}
    </>
  );
}

function TreeBranch({
  node,
  depth,
  cwd,
  onNavigate,
}: {
  node: TreeNode;
  depth: number;
  cwd: string;
  onNavigate: (path: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [hasChildren, setHasChildren] = useState<boolean | null>(null);
  const active = cwd === node.path || cwd.startsWith(`${node.path}/`);

  useEffect(() => {
    let alive = true;
    api
      .tree(node.path)
      .then((data) => {
        if (alive) setHasChildren(data.children.length > 0);
      })
      .catch(() => {
        if (alive) setHasChildren(false);
      });
    return () => {
      alive = false;
    };
  }, [node.path]);

  // 当前路径在子目录中时自动展开
  useEffect(() => {
    if (active && hasChildren) setOpen(true);
  }, [active, hasChildren]);

  return (
    <li className="tree-item">
      <div
        className={`tree-row${active ? ' active' : ''}`}
        style={{ paddingLeft: 8 + depth * 12 }}
        onClick={() => onNavigate(node.path)}
      >
        <button
          className={`tree-toggle${hasChildren ? '' : ' invisible'}`}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          aria-label={open ? '收起' : '展开'}
          tabIndex={-1}
        >
          <ChevronRight
            size={14}
            strokeWidth={ICON_STROKE}
            style={{
              transform: open ? 'rotate(90deg)' : undefined,
              transition: 'transform 140ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
        </button>
        <Folder
          size={ICON_SIZE}
          strokeWidth={ICON_STROKE}
          className={active ? 'tree-folder active' : 'tree-folder'}
        />
        <span className="tree-name">{node.name}</span>
      </div>
      {open && (
        <ul className="tree-children">
          <TreeItems path={node.path} depth={depth + 1} cwd={cwd} onNavigate={onNavigate} />
        </ul>
      )}
    </li>
  );
}

export default function Sidebar({
  cwd,
  onNavigate,
  onShowTrash,
  trashActive,
  onToggleTheme,
  theme,
}: Props) {
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">
          <Archive size={20} strokeWidth={ICON_STROKE} aria-hidden="true" />
        </span>
        <div className="brand-text">
          <div className="brand-name">GameAssets</div>
          <p>素材与资料库</p>
        </div>
      </div>

      <nav className="side-nav">
        <button
          className={`side-item${!trashActive ? ' active' : ''}`}
          onClick={() => onNavigate('')}
        >
          <House size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          全部文件
        </button>
        <button
          className={`side-item${trashActive ? ' active' : ''}`}
          onClick={onShowTrash}
        >
          <Trash2 size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          回收站
        </button>
      </nav>

      <div className="tree-wrap">
        <h3 className="side-title">目录</h3>
        <ul className="tree">
          <TreeItems path="" depth={0} cwd={cwd} onNavigate={onNavigate} />
        </ul>
      </div>

      <button className="theme-toggle" onClick={onToggleTheme}>
        {theme === 'light' ? (
          <Moon size={ICON_SIZE} strokeWidth={ICON_STROKE} />
        ) : (
          <Sun size={ICON_SIZE} strokeWidth={ICON_STROKE} />
        )}
        {theme === 'light' ? '深色模式' : '浅色模式'}
      </button>
    </aside>
  );
}
