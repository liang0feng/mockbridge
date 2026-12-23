import { useEffect, useRef, useState } from 'react';
import Vditor from 'vditor';
import { useThemeMode } from '../theme-context.jsx';
import { appPath } from '../base-path.js';

const CDN = appPath('/vditor');

const MERMAID_SNIPPET = '\n```mermaid\nflowchart LR\n  A[请求] --> B{认证}\n  B -->|通过| C[业务处理]\n  B -->|拒绝| D[401]\n```\n';

export function MarkdownEditor({ value, onChange, height = 'calc(100vh - 360px)', placeholder }) {
  const { isDark } = useThemeMode();
  const hostRef = useRef(null);
  const vditorRef = useRef(null);
  const [ready, setReady] = useState(false);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current) return undefined;
    const vditor = new Vditor(hostRef.current, {
      cdn: CDN,
      height,
      value: value || '',
      mode: 'sv',
      theme: isDark ? 'dark' : 'classic',
      icon: 'ant',
      cache: { enable: false },
      placeholder: placeholder || '用 Markdown 写文档，支持表格与 Mermaid 流程图…',
      preview: {
        markdown: { mermaid: true, toc: true },
        hljs: { style: isDark ? 'github-dark' : 'native', lineNumber: false },
      },
      toolbarConfig: { pin: true },
      toolbar: [
        'headings',
        'bold',
        'italic',
        'strike',
        '|',
        'list',
        'ordered-list',
        'check',
        '|',
        'quote',
        'line',
        'code',
        'inline-code',
        'link',
        'table',
        '|',
        {
          name: 'mermaid-insert',
          tip: '插入流程图',
          icon: '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="5" rx="1"/><rect x="14" y="16" width="7" height="5" rx="1"/><path d="M10 5.5h5a2 2 0 0 1 2 2v8.5"/></svg>',
          click: () => {
            vditorRef.current?.insertValue(MERMAID_SNIPPET);
          },
        },
        '|',
        'undo',
        'redo',
        '|',
        'edit-mode',
        'both',
        'preview',
        'fullscreen',
      ],
      input: (v) => changeRef.current?.(v),
      after: () => {
        vditorRef.current = vditor;
        setReady(true);
        if (value && vditor.getValue() !== value) vditor.setValue(value);
      },
    });
    vditorRef.current = vditor;
    return () => {
      try {
        vditor.destroy();
      } catch {
        /* ignore */
      }
      vditorRef.current = null;
    setReady(false);
    };
    // 仅在挂载时初始化；文档切换由父级 key 控制重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDark]);

  useEffect(() => {
    const vditor = vditorRef.current;
    if (!vditor || !ready) return;
    if (vditor.getValue() !== (value || '')) vditor.setValue(value || '');
  }, [value, ready]);

  return (
    <div className="markdown-editor-fallback-shell" style={{ minHeight: 320 }}>
      {!ready && (
        <textarea
          className="markdown-fallback-editor"
          style={{ minHeight: 320, height }}
          value={value || ''}
          onChange={(event) => changeRef.current?.(event.target.value)}
          placeholder={placeholder || '用 Markdown 写文档，支持表格与 Mermaid 流程图…'}
        />
      )}
      <div
        className="vditor-host"
        ref={hostRef}
        style={{ display: ready ? 'block' : 'none' }}
      />
    </div>
  );
}

export function MarkdownPreview({ content, className = '' }) {
  const { isDark } = useThemeMode();
  const hostRef = useRef(null);
  useEffect(() => {
    if (!hostRef.current) return;
    hostRef.current.innerHTML = '';
    Vditor.preview(hostRef.current, content || '', {
      cdn: CDN,
      mode: isDark ? 'dark' : 'light',
      theme: { current: isDark ? 'dark' : 'light' },
      markdown: { mermaid: true, toc: true, footnotes: true, mark: true },
      hljs: { style: isDark ? 'github-dark' : 'native', lineNumber: false },
      anchor: 1,
    });
  }, [content, isDark]);
  return <div className={`vditor-reset md-article-body ${className}`} ref={hostRef} />;
}
