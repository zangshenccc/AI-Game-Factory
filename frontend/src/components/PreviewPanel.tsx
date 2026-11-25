import { useEffect, useState } from 'react';
import { Download, FileQuestion, Pencil, TextCursorInput, X } from 'lucide-react';
import { api, fileUrl } from '../lib/api';
import type { FileInfo, PreviewData } from '../lib/types';
import { ICON_SIZE, ICON_STROKE } from '../lib/icons';
import { formatDate, formatSize } from '../lib/utils';

interface Props {
  file: FileInfo;
  onClose: () => void;
  onEdit: () => void;
  onDownload: () => void;
  onRename: () => void;
  notify: (msg: string, kind?: 'info' | 'error') => void;
}

export default function PreviewPanel({
  file,
  onClose,
  onEdit,
  onDownload,
  onRename,
  notify,
}: Props) {
  const [data, setData] = useState<PreviewData | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isMarkdown = file.ext === '.md' || file.ext === '.markdown';
  const isEditable = isMarkdown || file.ext === '.txt';

  // 图片/音频/视频由浏览器直接播放原文件，不需要服务端预览接口
  const needsServerPreview =
    file.previewable && file.kind !== 'image' && file.kind !== 'audio' && file.kind !== 'video';

  useEffect(() => {
    let alive = true;
    setData(null);
    setError(null);

    if (!needsServerPreview) {
      setLoading(false);
      return;
    }

    setLoading(true);
    api
      .preview(file.path)
      .then((res) => {
        if (alive) setData(res);
      })
      .catch((err: Error) => {
        if (alive) {
          setError(err.message);
          notify(err.message, 'error');
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [file.path, needsServerPreview, notify]);

  return (
    <aside className="preview-panel">
      <div className="preview-head">
        <div className="preview-title">
          <strong title={file.name}>{file.name}</strong>
          <span className="preview-path">{file.path}</span>
        </div>
        <div className="preview-actions">
          {isEditable && (
            <button className="icon-btn" onClick={onEdit} title="编辑" aria-label="编辑">
              <Pencil size={ICON_SIZE} strokeWidth={ICON_STROKE} />
            </button>
          )}
          <button className="icon-btn" onClick={onRename} title="重命名" aria-label="重命名">
            <TextCursorInput size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          </button>
          <button className="icon-btn" onClick={onDownload} title="下载" aria-label="下载">
            <Download size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          </button>
          <button className="icon-btn" onClick={onClose} title="关闭" aria-label="关闭">
            <X size={ICON_SIZE} strokeWidth={ICON_STROKE} />
          </button>
        </div>
      </div>

      <div className="preview-body">
        {loading && <div className="preview-loading">加载中</div>}
        {error && <div className="preview-error">{error}</div>}

        {!loading && !error && file.kind === 'image' && (
          <div className="preview-image">
            <img src={fileUrl(file.path)} alt={file.name} />
          </div>
        )}

        {!loading && !error && file.kind === 'audio' && (
          <div className="preview-audio">
            <div className="audio-icon">
              <svg
                width="32"
                height="32"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={ICON_STROKE}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M9 18V5l12-2v13" />
                <circle cx="6" cy="18" r="3" />
                <circle cx="18" cy="16" r="3" />
              </svg>
            </div>
            <audio controls src={fileUrl(file.path)} />
          </div>
        )}

        {!loading && !error && file.kind === 'video' && (
          <div className="preview-video">
            <video controls src={fileUrl(file.path)} />
          </div>
        )}

        {!loading && !error && data?.type === 'markdown' && (
          <div
            className="markdown-body"
            // 内容来自本地文件，由后端 markdown-it 渲染
            dangerouslySetInnerHTML={{ __html: data.html }}
          />
        )}

        {!loading && !error && data?.type === 'text' && (
          <pre className="text-preview">{data.raw}</pre>
        )}

        {!loading && !error && data?.type === 'pdf' && (
          <div className="pdf-view">
            {data.error && <div className="preview-error">{data.error}</div>}
            <div className="pdf-count">共 {data.page_count} 页</div>
            {data.pages.map((p) => (
              <section key={p.number} className="pdf-page">
                <h4>第 {p.number} 页</h4>
                <pre>{p.text || '本页无可提取文本'}</pre>
              </section>
            ))}
          </div>
        )}

        {!loading && !error && data?.type === 'docx' && (
          <div className="docx-view">
            {data.error && <div className="preview-error">{data.error}</div>}
            {data.paragraphs.map((p, i) => (
              <p key={i} className={p.style.startsWith('Heading') ? 'docx-heading' : ''}>
                {p.text}
              </p>
            ))}
            {data.tables.map((table, ti) => (
              <table key={ti} className="data-table">
                <tbody>
                  {table.map((row, ri) => (
                    <tr key={ri}>
                      {row.map((cell, ci) => (
                        <td key={ci}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        )}

        {!loading && !error && data?.type === 'xlsx' && (
          <div className="xlsx-view">
            {data.error && <div className="preview-error">{data.error}</div>}
            {data.sheets.map((sheet) => (
              <section key={sheet.name} className="sheet">
                <h4>{sheet.name}</h4>
                <div className="table-scroll">
                  <table className="data-table">
                    <tbody>
                      {sheet.rows.map((row, ri) => (
                        <tr key={ri}>
                          {row.map((cell, ci) => (
                            <td key={ci}>{cell}</td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        )}

        {!loading && !error && data?.type === 'pptx' && (
          <div className="pptx-view">
            {data.error && <div className="preview-error">{data.error}</div>}
            {data.slides.map((slide) => (
              <section key={slide.number} className="slide">
                <h4>第 {slide.number} 页</h4>
                {slide.texts.map((t, i) => (
                  <p key={i}>{t}</p>
                ))}
              </section>
            ))}
          </div>
        )}

        {!loading && !error && !file.previewable && (
          <div className="preview-none">
            <div className="preview-none-icon">
              <FileQuestion size={32} strokeWidth={ICON_STROKE} />
            </div>
            <p>该文件类型不支持在线预览</p>
            <button className="btn btn-primary" onClick={onDownload}>
              下载文件
            </button>
          </div>
        )}
      </div>

      <div className="preview-meta">
        <div>
          <span>大小</span>
          <b>{file.is_dir ? '—' : formatSize(file.size)}</b>
        </div>
        <div>
          <span>修改时间</span>
          <b>{formatDate(file.modified)}</b>
        </div>
        <div>
          <span>类型</span>
          <b>{file.ext.replace('.', '').toUpperCase() || '文件夹'}</b>
        </div>
      </div>
    </aside>
  );
}
