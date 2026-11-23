import { useEffect, useRef } from 'react';
import Vditor from 'vditor';

const CDN = '/vditor';

const MERMAID_SNIPPET = '\n```mermaid\nflowchart LR\n  A[请求] --> B{认证}\n  B -->|通过| C[业务处理]\n  B -->|拒绝| D[401]\n```\n';

export function MarkdownEditor({ value, onChange, height = 'calc(100vh - 360px)', placeholder }) {
  const hostRef = useRef(null);
  const vditorRef = useRef(null);
  const changeRef = useRef(onChange);
  changeRef.current = onChange;

  useEffect(() => {
    if (!hostRef.current) return undefined;
    const vditor = new Vditor(hostRef.current, {
      cdn: CDN,
      height,
      value: value || '',
      mode: 'sv',
      theme: 'classic',
      icon: 'ant',
      cache: { enable: false },
      placeholder: placeholder || '用 Markdown 写文档，支持表格与 Mermaid 流程图…',
      preview: {
        markdown: { mermaid: true, toc: true },
        hljs: { style: 'native', lineNumber: false },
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
    };
    // 仅在挂载时初始化；文档切换由父级 key 控制重建
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div className="vditor-host" ref={hostRef} />;
}

export function MarkdownPreview({ content, className = '' }) {
  const hostRef = useRef(null);
  useEffect(() => {
    if (!hostRef.current) return;
    hostRef.current.innerHTML = '';
    Vditor.preview(hostRef.current, content || '', {
      cdn: CDN,
      mode: 'light',
      theme: { current: 'light' },
      markdown: { mermaid: true, toc: true, footnotes: true, mark: true },
      hljs: { style: 'native', lineNumber: false },
      anchor: 1,
    });
  }, [content]);
  return <div className={`vditor-reset md-article-body ${className}`} ref={hostRef} />;
}