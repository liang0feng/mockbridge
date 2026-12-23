import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Spin } from 'antd';
import { api } from '../../api.js';
import { MarkdownPreview } from '../../components/Markdown.jsx';

const TEXT_FORMATS = new Set([
  'md',
  'markdown',
  'txt',
  'json',
  'yaml',
  'yml',
  'xml',
  'ini',
  'conf',
  'config',
  'properties',
  'csv',
  'log',
]);

const DOCX_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
let pdfModulePromise;
let pdfWorkerPromise;
let docxModulePromise;
let pptxModulePromise;

function loadPdfModule() {
  pdfModulePromise ||= import('pdfjs-dist');
  return pdfModulePromise;
}

function loadPdfWorker() {
  pdfWorkerPromise ||= import('pdfjs-dist/build/pdf.worker.min.mjs?url').then((module) => module.default);
  return pdfWorkerPromise;
}

function loadDocxModule() {
  docxModulePromise ||= import('docx-preview');
  return docxModulePromise;
}

function loadPptxModule() {
  pptxModulePromise ||= import('pptx-preview');
  return pptxModulePromise;
}

const HTML_PREVIEW_STYLE = `
<style id="mockbridge-html-preview-style">
  html, body {
    width: 100% !important;
    max-width: 100% !important;
    min-width: 0 !important;
    margin: 0 !important;
    overflow-x: hidden !important;
  }
  *, *::before, *::after {
    box-sizing: border-box !important;
    max-width: 100% !important;
  }
  img, svg, video, canvas, iframe {
    height: auto !important;
  }
  table {
    width: 100% !important;
    table-layout: fixed !important;
    border-collapse: collapse;
  }
  td, th {
    width: auto !important;
    min-width: 0 !important;
    overflow-wrap: anywhere;
    word-break: break-word;
  }
  pre {
    max-width: 100% !important;
    white-space: pre-wrap !important;
    overflow-wrap: anywhere;
  }
</style>`;

function buildHtmlPreviewDocument(content) {
  const html = String(content || '');
  if (/<head(?:\s[^>]*)?>/i.test(html)) {
    return html.replace(/<head(?:\s[^>]*)?>/i, (head) => `${head}${HTML_PREVIEW_STYLE}`);
  }
  if (/<html(?:\s[^>]*)?>/i.test(html)) {
    return html.replace(/<html(?:\s[^>]*)?>/i, (root) => `${root}<head>${HTML_PREVIEW_STYLE}</head>`);
  }
  return `<!doctype html><html><head>${HTML_PREVIEW_STYLE}</head><body>${html}</body></html>`;
}

function contentPath(doc, versionId) {
  if (doc?.allowPublicPreview && doc?.slug) return `/public/docs/${encodeURIComponent(doc.slug)}/content`;
  const id = doc?.id;
  const vid = versionId || doc?.currentVersion?.id || doc?.currentVersionId;
  if (!id || !vid) throw new Error('文档版本不存在');
  return `/platform/v1/docs/${encodeURIComponent(id)}/versions/${encodeURIComponent(vid)}/content`;
}

function cleanHeadingText(value) {
  return String(value || '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .replace(/\s+#+\s*$/, '')
    .trim();
}

function parseMarkdownOutline(content) {
  const lines = String(content || '').split(/\r?\n/);
  const outline = [];
  let inFence = false;
  let index = 0;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    if (/^\s*(```|~~~)/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const atx = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (atx) {
      const text = cleanHeadingText(atx[2]);
      if (text) {
        outline.push({ id: `md-outline-${index}`, level: atx[1].length, text, index });
        index += 1;
      }
      continue;
    }
    const underline = lines[lineIndex + 1]?.match(/^\s*(=+|-+)\s*$/);
    const setextText = cleanHeadingText(line);
    if (setextText && underline && underline[1].length >= 2) {
      outline.push({
        id: `md-outline-${index}`,
        level: underline[1][0] === '=' ? 1 : 2,
        text: setextText,
        index,
      });
      index += 1;
      lineIndex += 1;
    }
  }
  return outline;
}

function xmlAttr(node, name) {
  return node?.getAttribute?.(`w:${name}`) || node?.getAttribute?.(name) || node?.getAttributeNS?.(DOCX_NS, name) || '';
}

function directChild(node, localName) {
  return [...(node?.children || [])].find((child) => child.localName === localName) || null;
}

function parseHeadingLevelFromName(value) {
  const match = String(value || '').match(/(?:heading|标题)\s*([1-6])/i);
  return match ? Number(match[1]) : 0;
}

function parseDocxStyles(xml) {
  const styles = new Map();
  if (!xml) return styles;
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  for (const style of [...doc.getElementsByTagNameNS('*', 'style')]) {
    const id = xmlAttr(style, 'styleId');
    if (!id) continue;
    const name = xmlAttr(directChild(style, 'name'), 'val');
    const basedOn = xmlAttr(directChild(style, 'basedOn'), 'val');
    const pPr = directChild(style, 'pPr');
    const outline = xmlAttr(directChild(pPr, 'outlineLvl'), 'val');
    styles.set(id, {
      id,
      name,
      basedOn,
      outlineLevel: outline === '' ? null : Number(outline),
    });
  }
  return styles;
}

function resolveDocxStyleLevel(styleId, styles, seen = new Set()) {
  if (!styleId || seen.has(styleId)) return 0;
  seen.add(styleId);
  const style = styles.get(styleId);
  if (!style) {
    const direct = parseHeadingLevelFromName(styleId);
    if (direct) return direct;
    const numeric = String(styleId).match(/^([1-6])$/);
    return numeric ? Number(numeric[1]) : 0;
  }
  if (Number.isInteger(style.outlineLevel) && style.outlineLevel >= 0 && style.outlineLevel <= 5) {
    return style.outlineLevel + 1;
  }
  const fromName = parseHeadingLevelFromName(`${style.name} ${style.id}`);
  if (fromName) return fromName;
  return resolveDocxStyleLevel(style.basedOn, styles, seen);
}

async function parseDocxOutline(buffer) {
  const { default: JSZip } = await import('jszip');
  const zip = await JSZip.loadAsync(buffer);
  const documentXml = await zip.file('word/document.xml')?.async('string');
  if (!documentXml) return [];
  const stylesXml = await zip.file('word/styles.xml')?.async('string');
  const styles = parseDocxStyles(stylesXml);
  const doc = new DOMParser().parseFromString(documentXml, 'application/xml');
  const outline = [];
  const occurrences = new Map();
  const fallbackCandidates = [];
  const pushOutline = (level, text) => {
    const key = text.toLowerCase();
    const occurrence = occurrences.get(key) || 0;
    occurrences.set(key, occurrence + 1);
    outline.push({
      id: `docx-outline-${outline.length}`,
      level,
      text,
      occurrence,
    });
  };
  for (const paragraph of [...doc.getElementsByTagNameNS('*', 'p')]) {
    const pPr = directChild(paragraph, 'pPr');
    const directOutline = xmlAttr(directChild(pPr, 'outlineLvl'), 'val');
    const styleId = xmlAttr(directChild(pPr, 'pStyle'), 'val');
    const text = [...paragraph.getElementsByTagNameNS('*', 't')]
      .map((node) => node.textContent || '')
      .join('')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) continue;
    let insideTable = false;
    let parent = paragraph.parentNode;
    while (parent) {
      if (parent.localName === 'tbl') {
        insideTable = true;
        break;
      }
      parent = parent.parentNode;
    }
    const level = directOutline !== '' ? Number(directOutline) + 1 : resolveDocxStyleLevel(styleId, styles);
    if (Number.isInteger(level) && level >= 1 && level <= 6) {
      pushOutline(level, text);
      continue;
    }
    if (insideTable || text.length > 120) continue;
    const sizes = [...paragraph.getElementsByTagNameNS('*', 'sz')]
      .map((node) => Number(xmlAttr(node, 'val')) / 2)
      .filter((value) => Number.isFinite(value) && value > 0);
    const boldNodes = [...paragraph.getElementsByTagNameNS('*', 'b')];
    const bold = boldNodes.some((node) => {
      const value = xmlAttr(node, 'val');
      return value === '' || !['0', 'false', 'off'].includes(value.toLowerCase());
    });
    const fontSize = Math.max(0, ...sizes);
    if (bold || /^(第[一二三四五六七八九十百\d]+[章节篇]|[一二三四五六七八九十]+、|问题\s*\d+\s*[｜|]|\d+\.\s+)/.test(text)) {
      fallbackCandidates.push({ text, fontSize, bold });
    }
  }
  if (!outline.length && fallbackCandidates.length) {
    const maxFont = Math.max(0, ...fallbackCandidates.map((item) => item.fontSize));
    for (const item of fallbackCandidates) {
      let level = 0;
      if (maxFont >= 14 && item.fontSize === maxFont) level = 1;
      else if (/^(第[一二三四五六七八九十百\d]+[章节篇]|[一二三四五六七八九十]+、|问题\s*\d+\s*[｜|])/.test(item.text)) level = 2;
      else if (/^\d+\.\s+/.test(item.text)) level = 3;
      else if (maxFont >= 14 && item.bold && item.fontSize >= maxFont * 0.5 && item.text.length <= 40) level = 2;
      if (level) pushOutline(level, item.text);
    }
  }
  return outline;
}

export default function DocPreview({ doc, versionId, height = 620 }) {
  const hostRef = useRef(null);
  const markdownRef = useRef(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [text, setText] = useState('');
  const [htmlText, setHtmlText] = useState('');
  const [docxOutline, setDocxOutline] = useState([]);
  const [activeOutline, setActiveOutline] = useState('');
  const format = String(doc?.format || 'md').toLowerCase();
  const markdownOutline = useMemo(
    () => (format === 'md' || format === 'markdown' ? parseMarkdownOutline(text) : []),
    [format, text]
  );
  const outline = format === 'docx' ? docxOutline : markdownOutline;
  const htmlPreviewDocument = useMemo(() => buildHtmlPreviewDocument(htmlText), [htmlText]);
  const showOutline = !error && (format === 'md' || format === 'markdown' || format === 'docx');

  useEffect(() => {
    let cancelled = false;
    const host = hostRef.current;
    if (!host || !doc) return undefined;
    host.innerHTML = '';
    setText('');
    setHtmlText('');
    setDocxOutline([]);
    setActiveOutline('');
    setError('');
    setLoading(true);

    const load = async () => {
      if (TEXT_FORMATS.has(format)) {
        const blob = await api.blob(contentPath(doc, versionId));
        const value = await blob.text();
        if (!cancelled) {
          setText(value);
          setLoading(false);
        }
        return;
      }
      if (format === 'html') {
        const blob = await api.blob(contentPath(doc, versionId));
        const value = await blob.text();
        if (!cancelled) {
          setHtmlText(value);
          setLoading(false);
        }
        return;
      }
      const blob = await api.blob(contentPath(doc, versionId));
      if (format === 'pdf') {
        const [{ getDocument, GlobalWorkerOptions }, workerSrc] = await Promise.all([
          loadPdfModule(),
          loadPdfWorker(),
        ]);
        GlobalWorkerOptions.workerSrc = workerSrc;
        const data = new Uint8Array(await blob.arrayBuffer());
        const pdf = await getDocument({ data }).promise;
        if (cancelled) return;
        host.innerHTML = '';
        for (let pageNo = 1; pageNo <= pdf.numPages; pageNo += 1) {
          const page = await pdf.getPage(pageNo);
          const viewport = page.getViewport({ scale: 1.25 });
          const canvas = document.createElement('canvas');
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          canvas.style.maxWidth = '100%';
          canvas.style.height = 'auto';
          canvas.style.display = 'block';
          canvas.style.margin = '0 auto 16px';
          canvas.style.background = '#fff';
          canvas.style.boxShadow = '0 1px 3px rgba(0,0,0,.12)';
          const context = canvas.getContext('2d');
          host.appendChild(canvas);
          await page.render({ canvasContext: context, viewport }).promise;
        }
      } else if (format === 'docx') {
        const { renderAsync } = await loadDocxModule();
        const buffer = await blob.arrayBuffer();
        let nextOutline = [];
        try {
          nextOutline = await parseDocxOutline(buffer);
        } catch {
          nextOutline = [];
        }
        if (cancelled) return;
        setDocxOutline(nextOutline);
        host.innerHTML = '';
        await renderAsync(new Blob([buffer], { type: doc?.mimeType || 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }), host, host, {
          className: 'docx-preview',
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: false,
          experimental: true,
        });
      } else if (format === 'pptx') {
        const { init } = await loadPptxModule();
        host.innerHTML = '';
        await new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(resolve))
        );
        const hostRect = host.getBoundingClientRect();
        const width = Math.max(320, Math.min(Math.floor(hostRect.width || 960), 1200));
        const previewHeight = Math.max(Math.round(width * 0.5625), Math.floor(hostRect.height || 0));
        const previewer = init(host, {
          width,
          height: previewHeight,
        });
        await previewer.preview(await blob.arrayBuffer());
      } else {
        throw new Error(`暂不支持预览 .${format} 格式`);
      }
      if (!cancelled) setLoading(false);
    };

    load().catch((err) => {
      if (!cancelled) {
        setError(err.message || '文档预览失败');
        setLoading(false);
      }
    });

    return () => {
      cancelled = true;
      if (host) host.innerHTML = '';
    };
  }, [doc?.id, doc?.format, doc?.currentVersion?.id, doc?.currentVersionId, versionId, height]);

  const resolvedHeight = typeof height === 'number' ? `${height}px` : height;

  const scrollToOutline = (item) => {
    setActiveOutline(item.id);
    const root = format === 'docx' ? hostRef.current : markdownRef.current;
    if (!root) return;
    let target = null;
    if (format === 'docx') {
      const matches = [...root.querySelectorAll('p')].filter(
        (node) => node.textContent.replace(/\s+/g, ' ').trim() === item.text
      );
      target = matches[item.occurrence] || matches[0] || null;
    } else {
      const headings = [...root.querySelectorAll('h1,h2,h3,h4,h5,h6')];
      target =
        headings[item.index] ||
        headings.find((node) => node.textContent.replace(/\s+/g, ' ').trim() === item.text) ||
        null;
    }
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div
      className={`doc-preview-frame ${showOutline ? 'has-outline' : ''}`}
      style={{ '--doc-preview-height': resolvedHeight }}
    >
      <div className="doc-preview-layout">
        <div className="doc-preview-content">
          {loading && (
            <div className="doc-preview-loading">
              <Spin tip="正在加载文档预览…" />
            </div>
          )}
          {error && <Alert type="error" showIcon message="无法预览文档" description={error} />}
          {!loading && !error && text !== '' && (
            <div className="doc-preview-text">
              {format === 'md' || format === 'markdown' ? (
                <div ref={markdownRef}>
                  <MarkdownPreview content={text} />
                </div>
              ) : (
                <pre className="json-preview" style={{ margin: 0, whiteSpace: 'pre-wrap' }}>
                  {text}
                </pre>
              )}
            </div>
          )}
          {!loading && !error && htmlText && (
            <iframe
              className="doc-preview-html"
              title={`${doc?.title || 'HTML 文档'}预览`}
              srcDoc={htmlPreviewDocument}
              sandbox="allow-forms allow-modals allow-scripts"
            />
          )}
          <div
            ref={hostRef}
            className={`doc-preview-host format-${format}`}
            style={{
              display: text || htmlText || error ? 'none' : 'flex',
            }}
          />
        </div>
        {showOutline && (
          <aside className="doc-preview-outline" aria-label="文档大纲">
            <div className="doc-preview-outline-title">大纲</div>
            {outline.length ? (
              <nav>
                {outline.map((item) => (
                  <button
                    type="button"
                    key={item.id}
                    className={`doc-preview-outline-item level-${item.level} ${activeOutline === item.id ? 'active' : ''}`}
                    title={item.text}
                    onClick={() => scrollToOutline(item)}
                  >
                    {item.text}
                  </button>
                ))}
              </nav>
            ) : (
              <div className="doc-preview-outline-empty">未检测到标题层级</div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
