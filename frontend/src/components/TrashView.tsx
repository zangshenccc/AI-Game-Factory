import { useState } from 'react';
import { Folder, FileText, RotateCcw, Trash2 } from 'lucide-react';
import { api } from '../lib/api';
import type { TrashItem } from '../lib/types';
import { ICON_SIZE, ICON_STROKE } from '../lib/icons';
import { formatDate, formatSize } from '../lib/utils';

interface Props {
  items: TrashItem[];
  onRefresh: () => void;
  notify: (msg: string, kind?: 'info' | 'error') => void;
}

export default function TrashView({ items, onRefresh, notify }: Props) {
  const [busy, setBusy] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const restore = async (item: TrashItem) => {
    setBusy(item.trash_path);
    try {
      await api.restore(item.trash_path);
      notify(`已恢复「${item.name}」`);
      onRefresh();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const purge = async (item?: TrashItem) => {
    setBusy(item?.trash_path ?? 'all');
    try {
      const res = await api.purge(item?.trash_path);
      notify(`已彻底删除 ${res.deleted} 项`);
      setConfirming(false);
      onRefresh();
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="content trash-view">
      <div className="trash-head">
        <div>
          <h3>回收站</h3>
          <p className="trash-sub">
            删除的文件先放到这里，确认无用后可彻底删除。当前共 {items.length} 项。
          </p>
        </div>
        {items.length > 0 && (
          <button
            className="btn btn-danger"
            onClick={() => setConfirming(true)}
            disabled={busy !== null}
          >
            <Trash2 size={ICON_SIZE} strokeWidth={ICON_STROKE} />
            清空回收站
          </button>
        )}
      </div>

      {confirming && (
        <div className="inline-confirm">
          <span>确定要彻底删除回收站中的全部 {items.length} 项吗？此操作不可恢复。</span>
          <button className="btn btn-ghost" onClick={() => setConfirming(false)}>
            取消
          </button>
          <button
            className="btn btn-danger"
            onClick={() => void purge()}
            disabled={busy !== null}
          >
            彻底删除
          </button>
        </div>
      )}

      {items.length === 0 ? (
        <div className="empty">
          <div className="empty-icon">
            <Trash2 size={32} strokeWidth={ICON_STROKE} />
          </div>
          <p className="empty-title">回收站是空的</p>
          <p className="empty-sub">删除的文件会先放到这里，可以随时恢复</p>
        </div>
      ) : (
        <div className="list-view">
          <div className="list-head">
            <span className="col-name">名称</span>
            <span className="col-kind">类型</span>
            <span className="col-size">大小</span>
            <span className="col-date">删除时间</span>
            <span className="col-ops">操作</span>
          </div>
          {items.map((item) => (
            <div key={item.trash_path} className="list-row">
              <span className="col-name">
                <span className="row-icon">
                  {item.is_dir ? (
                    <Folder size={ICON_SIZE} strokeWidth={ICON_STROKE} />
                  ) : (
                    <FileText size={ICON_SIZE} strokeWidth={ICON_STROKE} />
                  )}
                </span>
                <span className="row-name" title={item.original_path}>
                  {item.name}
                </span>
              </span>
              <span className="col-kind">{item.is_dir ? '文件夹' : '文件'}</span>
              <span className="col-size">{item.is_dir ? '—' : formatSize(item.size)}</span>
              <span className="col-date">{formatDate(item.deleted_at)}</span>
              <span className="col-ops">
                <button
                  className="link-btn"
                  onClick={() => void restore(item)}
                  disabled={busy !== null}
                >
                  <RotateCcw size={13} strokeWidth={ICON_STROKE} /> 恢复
                </button>
                <button
                  className="link-btn danger"
                  onClick={() => void purge(item)}
                  disabled={busy !== null}
                >
                  彻底删除
                </button>
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
