import { useEffect, useRef, useState } from 'react';
import {
  FolderPlus,
  Grid2x2,
  List,
  RefreshCw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { api } from '../lib/api';
import type { SearchHit } from '../lib/types';
import type { ViewMode } from '../App';
import { ICON_SIZE, ICON_STROKE, KIND_ICON_MAP } from '../lib/icons';

interface Props {
  cwd: string;
  folderCount: number;
  fileCount: number;
  view: ViewMode;
  onViewChange: (view: ViewMode) => void;
  onNavigate: (path: string) => void;
  onMkdir: () => void;
  onUploadClick: () => void;
  onRefresh: () => void;
  showTrash: boolean;
  selectedCount: number;
  onDeleteSelected: () => void;
  onClearSelection: () => void;
  loading: boolean;
}

export default function Toolbar({
  cwd,
  folderCount,
  fileCount,
  view,
  onViewChange,
  onNavigate,
  onMkdir,
  onUploadClick,
  onRefresh,
  showTrash,
  selectedCount,
  onDeleteSelected,
  onClearSelection,
  loading,
}: Props) {
  const [keyword, setKeyword] = useState('');
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [searchOpen, setSearchOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!keyword.trim()) {
      setHits([]);
      setSearchOpen(false);
      return;
    }
    setBusy(true);
    const timer = setTimeout(() => {
      api
        .search(keyword.trim())
        .then((res) => {
          setHits(res.hits);
          setSearchOpen(true);
        })
        .catch(() => setHits([]))
        .finally(() => setBusy(false));
    }, 280);
    return () => clearTimeout(timer);
  }, [keyword]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  const crumbs = !showTrash && cwd ? cwd.split('/') : [];

  return (
    <header className="toolbar">
      <div className="toolbar-top">
        <nav className="breadcrumbs" aria-label="当前路径">
          <button
            className={`crumb${!showTrash && cwd === '' ? ' active' : ''}`}
            onClick={() => onNavigate('')}
          >
            GameAssets
          </button>
          {crumbs.map((part, i) => {
            const full = crumbs.slice(0, i + 1).join('/');
            const last = i === crumbs.length - 1;
            return (
              <span key={full} className="crumb-group">
                <span className="crumb-sep">/</span>
                <button
                  className={`crumb${last ? ' active' : ''}`}
                  onClick={() => onNavigate(full)}
                >
                  {part}
                </button>
              </span>
            );
          })}
        </nav>

        <div className="toolbar-actions">
          <div className="search-box" ref={boxRef}>
            <span className="search-icon">
              <Search size={15} strokeWidth={ICON_STROKE} />
            </span>
            <input
              type="search"
              value={keyword}
              placeholder="搜索文件名或正文"
              aria-label="搜索文件名与 Markdown 正文"
              onChange={(e) => setKeyword(e.target.value)}
              onFocus={() => hits.length > 0 && setSearchOpen(true)}
            />
            {keyword && (
              <button
                className="search-clear"
                onClick={() => setKeyword('')}
                aria-label="清除搜索"
              >
                <X size={13} strokeWidth={ICON_STROKE} />
              </button>
            )}
            {busy && <span className="search-spin">…</span>}
            {searchOpen && keyword.trim() && (
              <div className="search-panel">
                <div className="search-panel-head">找到 {hits.length} 条结果</div>
                {hits.length === 0 && <div className="search-empty">没有匹配的内容</div>}
                {hits.slice(0, 30).map((hit) => {
                  const Icon = KIND_ICON_MAP[hit.kind];
                  return (
                    <button
                      key={hit.path}
                      className="search-hit"
                      onClick={() => {
                        setSearchOpen(false);
                        setKeyword('');
                        const parent = hit.path.split('/').slice(0, -1).join('/');
                        onNavigate(parent);
                      }}
                    >
                      <span className="hit-icon">
                        <Icon size={ICON_SIZE} strokeWidth={ICON_STROKE} />
                      </span>
                      <span className="hit-body">
                        <span className="hit-name">{hit.name}</span>
                        <span className="hit-path">{hit.path}</span>
                        {hit.snippet && <span className="hit-snippet">…{hit.snippet}…</span>}
                      </span>
                      <span className={`hit-type${hit.match_type === 'content' ? ' content' : ''}`}>
                        {hit.match_type === 'content' ? '正文' : '文件名'}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <button
            className="icon-btn"
            onClick={onRefresh}
            title="刷新"
            aria-label="刷新"
            disabled={loading}
          >
            <RefreshCw size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          </button>

        </div>
      </div>

      {!showTrash && (
        <div className="directory-header">
          <div className="directory-heading">
            <h1>{crumbs[crumbs.length - 1] || '全部文件'}</h1>
            <p>{folderCount} 个文件夹 <span aria-hidden="true">·</span> {fileCount} 个文件</p>
          </div>
          <div className="directory-actions">
            <div className="view-switch" aria-label="显示方式" role="group">
              <button
                className={view === 'grid' ? 'active' : ''}
                onClick={() => onViewChange('grid')}
                aria-pressed={view === 'grid'}
                title="网格视图"
                aria-label="网格视图"
              >
                <Grid2x2 size={15} strokeWidth={ICON_STROKE} />
              </button>
              <button
                className={view === 'list' ? 'active' : ''}
                onClick={() => onViewChange('list')}
                aria-pressed={view === 'list'}
                title="列表视图"
                aria-label="列表视图"
              >
                <List size={15} strokeWidth={ICON_STROKE} />
              </button>
            </div>
            <button className="btn btn-ghost" onClick={onMkdir}>
              <FolderPlus size={ICON_SIZE} strokeWidth={ICON_STROKE} />
              新建文件夹
            </button>
            <button className="btn btn-primary" onClick={onUploadClick}>
              <Upload size={ICON_SIZE} strokeWidth={ICON_STROKE} />
              上传文件
            </button>
          </div>
        </div>
      )}

      {!showTrash && selectedCount > 0 && (
        <div className="selection-bar">
          <span>已选择 {selectedCount} 项</span>
          <button className="link-btn" onClick={onClearSelection}>
            取消选择
          </button>
          <button className="link-btn danger" onClick={onDeleteSelected}>
            移到回收站
          </button>
        </div>
      )}
    </header>
  );
}
