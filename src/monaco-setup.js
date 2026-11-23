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
    { token: 'comment', foreground: '6C7A90', fontStyle: 'italic' },
    { token: 'keyword', foreground: 'FFC53D' },
    { token: 'string', foreground: '8FD8C9' },
    { token: 'number', foreground: 'FFB27A' },
    { token: 'type', foreground: '8FB8FF' },
    { token: 'function', foreground: 'A8D4FF' },
    { token: 'variable', foreground: 'E6EAF2' },
    { token: 'delimiter', foreground: '9AA8BC' },
  ],
  colors: {
    'editor.background': '#0E1A2B',
    'editor.foreground': '#E6EAF2',
    'editorLineNumber.foreground': '#4C5C72',
    'editorLineNumber.activeForeground': '#FFC53D',
    'editor.lineHighlightBackground': '#14243A',
    'editor.selectionBackground': '#26456B',
    'editorCursor.foreground': '#FFC53D',
    'editorIndentGuide.background1': '#1C2E46',
    'editorWidget.background': '#14243A',
    'editorWidget.border': '#26405E',
    'editorSuggestWidget.background': '#14243A',
    'editorSuggestWidget.selectedBackground': '#26456B',
  },
});

monaco.editor.defineTheme('bridge-paper', {
  base: 'vs',
  inherit: true,
  rules: [
    { token: 'comment', foreground: '8A94A6', fontStyle: 'italic' },
    { token: 'keyword', foreground: '1F3FCC' },
    { token: 'string', foreground: '0F8A6E' },
    { token: 'number', foreground: 'B25E00' },
  ],
  colors: {
    'editor.background': '#FFFFFF',
    'editorLineNumber.foreground': '#A6AEBB',
    'editor.lineHighlightBackground': '#FAFAF7',
  },
});

loader.config({ monaco });