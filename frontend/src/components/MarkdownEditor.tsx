import { useEffect, useRef, useState } from 'react';
import { CircleAlert } from 'lucide-react';
import { api } from '../lib/api';
import { ICON_STROKE } from '../lib/icons';

interface Props {
  path: string;
  onClose: () => void;
  onSave: (content: string) => Promise<void>;
  notify: (msg: string, kind?: 'info' | 'error') => void;
}

export default function MarkdownEditor({ path, onClose, onSave, notify }: Props) {
  const [content, setContent] = useState('');
  const [preview, setPreview] = useState('');
  const [mode, setMode] = useState<'edit' | 'split' | 'preview'>('split');
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api
      .preview(path)
      .then((res) => {
        if (!alive) return;
        const raw =
          res.type === 'markdown' ? res.raw : res.type === 'text' ? res.raw : '';
        setContent(raw);
        setPreview(res.type === 'markdown' ? res.html : `<pre>${raw}</pre>`);
        setDirty(false);
      })
      .catch((err: Error) => notify(err.message, 'error'))
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [path, notify]);

  // 输入停止后自动刷新预览
  useEffect(() => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (!dirty) return;
    timerRef.current = window.setTimeout(() => {
      api
        .preview(path)
        .then((res) => {
          if (res.type === 'markdown') setPreview(res.html);
        })
        .catch(() => undefined);
    }, 600);
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
    };
  }, [content, dirty, path]);

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(content);
      setDirty(false);
    } catch (err) {
      notify((err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  // Ctrl+S 保存
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void handleSave();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return (
    <div className="editor-overlay">
      <div className="editor">
        <div className="editor-head">
          <div className="editor-title">
            <strong>{path.split('/').pop()}</strong>
            <span className="editor-path">{path}</span>
            {dirty && (
              <span className="dirty-dot" title="有未保存的修改">
                <CircleAlert size={13} strokeWidth={ICON_STROKE} />
              </span>
            )}
          </div>
          <div className="editor-actions">
            <div className="mode-switch">
              <button
                className={mode === 'edit' ? 'active' : ''}
                onClick={() => setMode('edit')}
              >
                编辑
              </button>
              <button
                className={mode === 'split' ? 'active' : ''}
                onClick={() => setMode('split')}
              >
                分栏
              </button>
              <button
                className={mode === 'preview' ? 'active' : ''}
                onClick={() => setMode('preview')}
              >
                预览
              </button>
            </div>
            <button className="btn btn-ghost" onClick={onClose}>
              关闭
            </button>
            <button
              className="btn btn-primary"
              onClick={handleSave}
              disabled={saving || !dirty}
            >
              {saving ? '保存中…' : '保存'}
            </button>
          </div>
        </div>

        <div className={`editor-body mode-${mode}`}>
          {mode !== 'preview' && (
            <textarea
              className="editor-input"
              value={content}
              onChange={(e) => {
                setContent(e.target.value);
                setDirty(true);
              }}
              spellCheck={false}
              placeholder="在这里编写 Markdown…"
              disabled={loading}
            />
          )}
          {mode !== 'edit' && (
            <div
              className="editor-preview markdown-body"
              dangerouslySetInnerHTML={{ __html: preview }}
            />
          )}
        </div>

        <div className="editor-foot">
          <span>
            <kbd className="keycap">Ctrl</kbd>
            <kbd className="keycap">S</kbd>
            保存
          </span>
          <span>{content.length} 字符</span>
          {dirty && <span className="unsaved">未保存</span>}
        </div>
      </div>
    </div>
  );
}
