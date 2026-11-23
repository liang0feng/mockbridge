import Editor from '@monaco-editor/react';

export default function JsonEditor({
  value,
  onChange,
  height = 320,
  language = 'json',
  readOnly = false,
  options = {},
  filename,
}) {
  return (
    <div className="editor-frame">
      <div className="editor-bar">
        <span className="file">{filename || (language === 'json' ? 'payload.json' : `script.${language === 'javascript' ? 'js' : language}`)}</span>
        <span>{readOnly ? '只读' : '在线编辑'} · {language}</span>
      </div>
      <Editor
        height={height}
        language={language}
        theme="bridge-dark"
        value={value ?? ''}
        onChange={(v) => onChange?.(v ?? '')}
        loading={
          <div style={{ padding: 18, color: '#8FA0B8', fontSize: 12, fontFamily: 'Consolas, monospace' }}>
            编辑器准备中…
          </div>
        }
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 12.5,
          fontFamily: 'Consolas, "Cascadia Code", "JetBrains Mono", monospace',
          lineHeight: 20,
          scrollBeyondLastLine: false,
          automaticLayout: true,
          wordWrap: 'on',
          tabSize: 2,
          padding: { top: 12, bottom: 14 },
          renderLineHighlight: 'line',
          scrollbar: { verticalScrollbarSize: 8, horizontalScrollbarSize: 8 },
          fixedOverflowWidgets: true,
          ...options,
        }}
      />
    </div>
  );
}