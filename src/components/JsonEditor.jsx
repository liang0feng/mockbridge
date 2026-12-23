import Editor from '@monaco-editor/react';
import { useThemeMode } from '../theme-context.jsx';

export default function JsonEditor({
  value,
  onChange,
  height = 320,
  language = 'json',
  readOnly = false,
  options = {},
  filename,
}) {
  const { isDark } = useThemeMode();
  return (
    <div className="editor-frame">
      <div className="editor-bar">
        <span className="file">{filename || (language === 'json' ? 'payload.json' : `script.${language === 'javascript' ? 'js' : language}`)}</span>
        <span>{readOnly ? '只读' : '在线编辑'} · {language}</span>
      </div>
      <Editor
        height={height}
        language={language}
        theme={isDark ? 'bridge-dark' : 'bridge-paper'}
        value={value ?? ''}
        onChange={(v) => onChange?.(v ?? '')}
        loading={
          <div style={{ padding: 16, color: 'var(--ink-400)', fontSize: 12, fontFamily: 'var(--mono)' }}>
            编辑器准备中…
          </div>
        }
        options={{
          readOnly,
          minimap: { enabled: false },
          fontSize: 12,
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
