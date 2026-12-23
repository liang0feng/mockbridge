import { loader } from '@monaco-editor/react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import jsonWorker from 'monaco-editor/esm/vs/language/json/json.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';

self.MonacoEnvironment = {
  getWorker(_, label) {
    if (label === 'json') return new jsonWorker();
    if (label === 'typescript' || label === 'javascript') return new tsWorker();
    return new editorWorker();
  },
};

monaco.editor.defineTheme('bridge-dark', {
  base: 'vs-dark',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '7F8DA2', fontStyle: 'italic' },
    { token: 'keyword', foreground: '8EB2FF' },
    { token: 'string', foreground: '5FD39B' },
    { token: 'number', foreground: 'E2B85D' },
    { token: 'type', foreground: 'AAB7C9' },
    { token: 'function', foreground: '9FBFFF' },
    { token: 'variable', foreground: 'F1F5FB' },
    { token: 'delimiter', foreground: 'AAB7C9' },
  ],
  colors: {
    'editor.background': '#111A2B',
    'editor.foreground': '#F1F5FB',
    'editorLineNumber.foreground': '#7F8DA2',
    'editorLineNumber.activeForeground': '#6F9DFF',
    'editor.lineHighlightBackground': '#162238',
    'editor.selectionBackground': '#172A48',
    'editorCursor.foreground': '#6F9DFF',
    'editorIndentGuide.background1': '#1B2A3E',
    'editorWidget.background': '#111A2B',
    'editorWidget.border': '#2A3A52',
    'editorSuggestWidget.background': '#111A2B',
    'editorSuggestWidget.selectedBackground': '#172A48',
  },
});

monaco.editor.defineTheme('bridge-paper', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '8593A8', fontStyle: 'italic' },
    { token: 'keyword', foreground: '2970FF' },
    { token: 'string', foreground: '1F9254' },
    { token: 'number', foreground: '8A5A00' },
    { token: 'type', foreground: '33415C' },
    { token: 'function', foreground: '1F61E0' },
    { token: 'variable', foreground: '0D172E' },
    { token: 'delimiter', foreground: '5B6B85' },
  ],
  colors: {
    'editor.background': '#FFFFFF',
    'editor.foreground': '#0D172E',
    'editorLineNumber.foreground': '#8593A8',
    'editorLineNumber.activeForeground': '#2970FF',
    'editor.lineHighlightBackground': '#F7F9FC',
    'editor.selectionBackground': '#EEF5FF',
    'editorCursor.foreground': '#2970FF',
    'editorIndentGuide.background1': '#E7EDF5',
    'editorWidget.background': '#FFFFFF',
    'editorWidget.border': '#D8E0EC',
    'editorSuggestWidget.background': '#FFFFFF',
    'editorSuggestWidget.selectedBackground': '#EEF5FF',
  },
});

loader.config({ monaco });
