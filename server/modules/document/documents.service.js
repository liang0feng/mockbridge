import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import JSZip from 'jszip';
import multer from 'multer';
import {
  DATA_DIR,
  all,
  find,
  insert,
  update,
  remove,
  uid,
} from '../../store.js';
import { getPhase2Config } from '../../base/config/phase2-config.js';
import {
  createDocumentFolder,
  normalizeDocumentFolderId,
  normalizeDocumentTagIds,
} from './document-taxonomy.service.js';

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

const PREVIEW_FORMATS = new Set(['pdf', 'docx', 'pptx', 'html']);
const ALLOWED_FORMATS = new Set([...TEXT_FORMATS, ...PREVIEW_FORMATS]);

const MIME_BY_FORMAT = {
  md: 'text/markdown; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  json: 'application/json; charset=utf-8',
  yaml: 'application/yaml; charset=utf-8',
  yml: 'application/yaml; charset=utf-8',
  xml: 'application/xml; charset=utf-8',
  ini: 'text/plain; charset=utf-8',
  conf: 'text/plain; charset=utf-8',
  config: 'text/plain; charset=utf-8',
  properties: 'text/plain; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
  log: 'text/plain; charset=utf-8',
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  html: 'text/html; charset=utf-8',
};

function error(message, status = 400, code = 'DOC_ERROR') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

export function formatOf(fileNameOrFormat) {
  const raw = String(fileNameOrFormat || '').trim().toLowerCase();
  if (!raw) return 'md';
  if (ALLOWED_FORMATS.has(raw)) return raw === 'markdown' ? 'md' : raw;
  const ext = path.extname(raw).replace(/^\./, '');
  if (ext === 'markdown') return 'md';
  if (ext === 'htm') return 'html';
  return ext;
}

export function formatInfo(fileNameOrFormat) {
  const format = formatOf(fileNameOrFormat);
  return {
    format,
    editable: TEXT_FORMATS.has(format),
    preview: TEXT_FORMATS.has(format) || PREVIEW_FORMATS.has(format),
    mimeType: MIME_BY_FORMAT[format] || 'application/octet-stream',
  };
}

function assertFormat(format) {
  if (!ALLOWED_FORMATS.has(format)) {
    throw error(
      `.${format || 'unknown'} 不在二期支持范围，支持文本、PDF、DOCX、PPTX、HTML；旧格式 .doc/.ppt 请先转换`,
      415,
      'UNSUPPORTED_DOC_FORMAT'
    );
  }
  return formatInfo(format);
}

function documentsRoot() {
  const configured = getPhase2Config().docs.filesDir;
  return configured ? path.resolve(configured) : path.join(DATA_DIR, 'files', 'docs');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function safeJoin(root, ...parts) {
  const target = path.resolve(root, ...parts);
  const base = path.resolve(root);
  if (target !== base && !target.startsWith(base + path.sep)) {
    throw error('非法文档存储路径', 400, 'INVALID_DOC_PATH');
  }
  return target;
}

function docDir(docId) {
  const root = documentsRoot();
  ensureDir(root);
  const dir = safeJoin(root, docId);
  ensureDir(dir);
  return dir;
}

function checksumBuffer(buffer) {
  return 'sha256:' + crypto.createHash('sha256').update(buffer).digest('hex');
}

function tempPath() {
  const dir = path.join(DATA_DIR, 'tmp');
  ensureDir(dir);
  return dir;
}

function slugify(input, fallback) {
  const value = String(input || '')
    .toLowerCase()
    .replace(/[\s./]+/g, '-')
    .replace(/[^a-z0-9-_]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return (value || fallback).slice(0, 60);
}

function uniqueSlug(input, fallback, docId = null) {
  let slug = slugify(input, fallback);
  if (!all('docs').some((doc) => doc.id !== docId && doc.slug === slug)) return slug;
  slug = `${slug}-${Math.random().toString(36).slice(2, 6)}`;
  while (all('docs').some((doc) => doc.id !== docId && doc.slug === slug)) {
    slug = `${slug}-${Math.random().toString(36).slice(2, 4)}`;
  }
  return slug;
}

function versionFileName(versionId, format) {
  return `${versionId}.${format}`;
}

function storageKeyFor(docId, versionId, format) {
  return ['docs', docId, versionFileName(versionId, format)].join('/');
}

function storagePathFor(version) {
  if (!version?.storageKey) return null;
  const parts = String(version.storageKey).split('/');
  if (parts[0] !== 'docs' || parts.length < 3) {
    throw error('文档存储记录损坏', 500, 'INVALID_DOC_STORAGE_KEY');
  }
  return safeJoin(documentsRoot(), ...parts.slice(1));
}

function writeBufferAtomic(doc, versionId, format, buffer) {
  const dir = docDir(doc.id);
  const target = path.join(dir, versionFileName(versionId, format));
  const tmp = `${target}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, buffer);
  fs.renameSync(tmp, target);
  return {
    storageKey: storageKeyFor(doc.id, versionId, format),
    size: buffer.length,
    checksum: checksumBuffer(buffer),
  };
}

function moveUploadedFileAtomic(doc, versionId, format, filePath) {
  const dir = docDir(doc.id);
  const target = path.join(dir, versionFileName(versionId, format));
  const buffer = fs.readFileSync(filePath);
  fs.writeFileSync(target, buffer);
  fs.rmSync(filePath, { force: true });
  return {
    storageKey: storageKeyFor(doc.id, versionId, format),
    size: buffer.length,
    checksum: checksumBuffer(buffer),
  };
}

function versionNo(doc) {
  return Math.max(Number(doc.latestVersionNo) || 0, ...all('docVersions')
    .filter((version) => version.docId === doc.id)
    .map((version) => Number(version.versionNo) || 0)) + 1;
}

function maxVersions() {
  return getPhase2Config().docs.maxVersions;
}

function assertVersionCapacity(doc) {
  const count = all('docVersions').filter((version) => version.docId === doc.id).length;
  if (count >= maxVersions()) {
    throw error(`文档版本已达到上限 ${maxVersions()}，请先清理历史版本`, 409, 'DOC_VERSION_LIMIT');
  }
}

function actorOf(actor) {
  return actor?.id || actor?.sub || actor?.username || 'MockBridge';
}

export function currentVersion(doc) {
  if (!doc) return null;
  return (doc.currentVersionId && find('docVersions', doc.currentVersionId)) ||
    all('docVersions')
      .filter((version) => version.docId === doc.id && version.action !== 'delete')
      .sort((a, b) => Number(b.versionNo) - Number(a.versionNo))[0] ||
    null;
}

export function readVersionBuffer(version) {
  const file = storagePathFor(version);
  if (!file || !fs.existsSync(file)) {
    throw error('文档版本文件不存在', 404, 'DOC_VERSION_FILE_NOT_FOUND');
  }
  return fs.readFileSync(file);
}

export function readVersionText(version) {
  return readVersionBuffer(version).toString('utf8');
}

export function docPreviewContent(doc) {
  const version = currentVersion(doc);
  if (!version) return doc.content || '';
  if (!TEXT_FORMATS.has(doc.format)) return null;
  return readVersionText(version);
}

export function docPublicShape(doc, { includeContent = false } = {}) {
  if (!doc) return null;
  const version = currentVersion(doc);
  const content = includeContent ? docPreviewContent(doc) : undefined;
  return {
    ...doc,
    folderId: doc.folderId || null,
    tagIds: Array.isArray(doc.tagIds) ? doc.tagIds : [],
    content,
    currentVersion: version
      ? {
          id: version.id,
          versionNo: version.versionNo,
          action: version.action,
          fileName: version.fileName,
          mimeType: version.mimeType,
          size: version.size,
          checksum: version.checksum,
          createdAt: version.createdAt,
          createdBy: version.createdBy,
        }
      : null,
    excerpt: String(content ?? doc.content ?? '')
      .replace(/[#>*`~\-]/g, '')
      .replace(/\s+/g, ' ')
      .slice(0, 120),
  };
}

export function listDocuments(filters = {}) {
  const format = String(filters.format || '').trim().toLowerCase();
  const status = String(filters.status || '').trim();
  const q = String(filters.q || '').trim().toLowerCase();
  const folderId = filters.folderId;
  const tagId = String(filters.tagId || '').trim();
  return all('docs')
    .filter((doc) => !doc.deletedAt)
    .filter((doc) => !format || doc.format === format)
    .filter((doc) => !status || doc.status === status)
    .filter((doc) => {
      if (folderId === undefined || folderId === null || folderId === '') return true;
      if (folderId === 'root' || folderId === 'unfiled') return !doc.folderId;
      return doc.folderId === folderId;
    })
    .filter((doc) => !tagId || (Array.isArray(doc.tagIds) && doc.tagIds.includes(tagId)))
    .filter((doc) => {
      if (!q) return true;
      return [doc.title, doc.slug, doc.summary, doc.format]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(q));
    });
}

function createVersionRecord(doc, payload) {
  assertVersionCapacity(doc);
  const info = formatInfo(payload.format || doc.format);
  const no = versionNo(doc);
  const versionId = uid('ver');
  const stored = payload.filePath
    ? moveUploadedFileAtomic(doc, versionId, info.format, payload.filePath)
    : writeBufferAtomic(
        doc,
        versionId,
        info.format,
        payload.buffer
          ? Buffer.from(payload.buffer)
          : Buffer.from(String(payload.content ?? ''), 'utf8')
      );
  const version = insert('docVersions', {
    id: versionId,
    docId: doc.id,
    versionNo: no,
    action: payload.action || 'save',
    fileName: payload.fileName || `${doc.slug || doc.id}.${info.format}`,
    mimeType: info.mimeType,
    size: stored.size,
    checksum: stored.checksum,
    storageKey: stored.storageKey,
    createdBy: actorOf(payload.actor),
    note: String(payload.note || ''),
    sourceVersionNo: payload.sourceVersionNo || null,
  });
  return update('docs', doc.id, {
    format: info.format,
    editMode: info.editable ? 'editable' : 'preview-only',
    currentVersionId: version.id,
    latestVersionNo: no,
    mimeType: info.mimeType,
    size: stored.size,
    checksum: stored.checksum,
    updatedBy: actorOf(payload.actor),
  });
}

export function createDocument(input = {}, actor = null) {
  const fileName = input.fileName || input.originalName || '';
  const format = assertFormat(formatOf(input.format || fileName || (input.content !== undefined ? 'md' : 'txt'))).format;
  const now = new Date().toISOString();
  const docId = uid('doc');
  const title = String(input.title || input.originalName || '').trim();
  if (!title) throw error('文档标题不能为空', 400, 'DOC_TITLE_REQUIRED');
  const folderId = normalizeDocumentFolderId(input.folderId);
  const tagIds = normalizeDocumentTagIds(input.tagIds);
  const doc = insert('docs', {
    id: docId,
    title,
    slug: uniqueSlug(input.slug || title, 'doc-' + Math.random().toString(36).slice(2, 8)),
    summary: String(input.summary || ''),
    format,
    editMode: formatInfo(format).editable ? 'editable' : 'preview-only',
    status: 'draft',
    allowPublicPreview: Boolean(input.allowPublicPreview),
    folderId,
    tagIds,
    currentVersionId: null,
    latestVersionNo: 0,
    mimeType: formatInfo(format).mimeType,
    size: 0,
    checksum: '',
    createdBy: actorOf(actor),
    updatedBy: actorOf(actor),
    publishedAt: null,
    deletedAt: null,
    createdAt: now,
  });

  try {
    if (input.filePath) {
      return createVersionRecord(doc, {
        format,
        filePath: input.filePath,
        fileName: fileName || `${doc.slug}.${format}`,
        action: 'upload',
        note: input.note,
        actor,
      });
    }
    if (input.buffer) {
      return createVersionRecord(doc, {
        format,
        buffer: input.buffer,
        fileName: fileName || `${doc.slug}.${format}`,
        action: 'upload',
        note: input.note,
        actor,
      });
    }
    return createVersionRecord(doc, {
      format,
      content: input.content ?? `# ${title}\n`,
      fileName: fileName || `${doc.slug}.${format}`,
      action: 'create',
      note: input.note,
      actor,
    });
  } catch (err) {
    remove('docs', doc.id);
    throw err;
  }
}

export function updateDocument(doc, input = {}, actor = null) {
  if (!doc || doc.deletedAt) throw error('文档不存在', 404, 'DOC_NOT_FOUND');
  const patch = {};
  if (input.title !== undefined) {
    const title = String(input.title).trim();
    if (!title) throw error('文档标题不能为空', 400, 'DOC_TITLE_REQUIRED');
    patch.title = title;
  }
  if (input.slug !== undefined) {
    patch.slug = uniqueSlug(input.slug || patch.title || doc.title, doc.slug, doc.id);
  }
  if (input.summary !== undefined) patch.summary = String(input.summary);
  if (input.allowPublicPreview !== undefined) patch.allowPublicPreview = Boolean(input.allowPublicPreview);
  if (Object.prototype.hasOwnProperty.call(input, 'folderId')) {
    patch.folderId = normalizeDocumentFolderId(input.folderId);
  }
  if (Object.prototype.hasOwnProperty.call(input, 'tagIds')) {
    patch.tagIds = normalizeDocumentTagIds(input.tagIds);
  }
  if (Object.keys(patch).length) {
    patch.updatedBy = actorOf(actor);
    doc = update('docs', doc.id, patch);
  }
  if (input.content !== undefined && formatInfo(doc.format).editable) {
    doc = createVersionRecord(doc, {
      format: doc.format,
      content: String(input.content),
      fileName: `${doc.slug}.${doc.format}`,
      action: 'save',
      note: input.note || '编辑保存',
      actor,
    });
  }
  return doc;
}

export function addDocumentFileVersion(doc, file, input = {}, actor = null) {
  if (!doc || doc.deletedAt) throw error('文档不存在', 404, 'DOC_NOT_FOUND');
  if (!file) throw error('请选择要上传的文件', 400, 'DOC_FILE_REQUIRED');
  const format = assertFormat(formatOf(input.format || file.originalname)).format;
  return createVersionRecord(doc, {
    format,
    filePath: file.path,
    fileName: file.originalname,
    action: 'upload',
    note: input.note || '上传新版本',
    actor,
  });
}

export function saveDocumentTextVersion(doc, content, input = {}, actor = null) {
  if (!formatInfo(doc.format).editable) {
    throw error('该文档格式只支持预览，不支持文本编辑', 409, 'DOC_NOT_EDITABLE');
  }
  return createVersionRecord(doc, {
    format: doc.format,
    content: String(content ?? ''),
    fileName: `${doc.slug}.${doc.format}`,
    action: input.action || 'save',
    note: input.note || '保存新版本',
    actor,
  });
}

export function restoreDocumentVersion(doc, version, actor = null) {
  if (!doc || doc.deletedAt) throw error('文档不存在', 404, 'DOC_NOT_FOUND');
  if (!version || version.docId !== doc.id) throw error('文档版本不存在', 404, 'DOC_VERSION_NOT_FOUND');
  const info = formatInfo(doc.format);
  const buffer = readVersionBuffer(version);
  const restored = createVersionRecord(doc, {
    format: doc.format,
    content: info.editable ? buffer.toString('utf8') : '',
    action: 'restore',
    note: `恢复 v${version.versionNo}`,
    sourceVersionNo: version.versionNo,
    actor,
    fileName: version.fileName,
  });
  if (!info.editable) {
    const latest = currentVersion(restored);
    if (latest) {
      const previousFile = storagePathFor(latest);
      const target = path.join(docDir(doc.id), versionFileName(latest.id, doc.format));
      if (previousFile !== target) fs.writeFileSync(target, buffer);
      update('docVersions', latest.id, {
        storageKey: storageKeyFor(doc.id, latest.id, doc.format),
        size: buffer.length,
        checksum: checksumBuffer(buffer),
      });
      update('docs', doc.id, {
        size: buffer.length,
        checksum: checksumBuffer(buffer),
        mimeType: info.mimeType,
      });
    }
  }
  return find('docs', doc.id);
}

export function deleteDocument(doc, actor = null) {
  if (!doc || doc.deletedAt) throw error('文档不存在', 404, 'DOC_NOT_FOUND');
  const now = new Date().toISOString();
  insert('docVersions', {
    id: uid('ver'),
    docId: doc.id,
    versionNo: versionNo(doc),
    action: 'delete',
    fileName: '',
    mimeType: '',
    size: 0,
    checksum: '',
    storageKey: '',
    createdBy: actorOf(actor),
    note: '删除文档',
    sourceVersionNo: null,
    createdAt: now,
    updatedAt: now,
  });
  return update('docs', doc.id, {
    status: 'draft',
    publishedAt: null,
    deletedAt: now,
    updatedBy: actorOf(actor),
  });
}

export function deleteDocumentVersion(doc, version) {
  if (!doc || !version || version.docId !== doc.id) {
    throw error('文档版本不存在', 404, 'DOC_VERSION_NOT_FOUND');
  }
  if (doc.currentVersionId === version.id) {
    throw error('当前版本不可清除', 409, 'CURRENT_VERSION_DELETE_FORBIDDEN');
  }
  const file = storagePathFor(version);
  if (file && fs.existsSync(file)) fs.rmSync(file, { force: true });
  return remove('docVersions', version.id);
}

export function listDocumentVersions(docId) {
  return all('docVersions')
    .filter((version) => version.docId === docId)
    .sort((a, b) => Number(b.versionNo) - Number(a.versionNo));
}

function parseImportBoolean(value, fallback = true) {
  if (value === undefined || value === null || value === '') return fallback;
  return !['false', '0', 'no', 'off'].includes(String(value).trim().toLowerCase());
}

function decodeZipFileName(bytes) {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('gbk').decode(bytes);
    } catch {
      return Buffer.from(bytes).toString('utf8');
    }
  }
}

function safeZipSegments(entryName) {
  const normalized = String(entryName || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const segments = normalized.split('/').filter(Boolean);
  if (!segments.length || segments.some((segment) => segment === '.' || segment === '..')) return [];
  return segments;
}

function shouldSkipZipEntry(name) {
  const normalized = String(name || '').replace(/\\/g, '/');
  if (normalized.startsWith('__MACOSX/')) return '系统元数据';
  const base = path.posix.basename(normalized);
  if (!base || base.startsWith('.')) return '隐藏文件';
  return '';
}

function importFolderIndex() {
  return new Map(
    all('docFolders').map((folder) => [
      `${folder.parentId || 'root'}\u0000${String(folder.name || '').trim().toLowerCase()}`,
      folder,
    ])
  );
}

function ensureImportFolder(parentId, segments, actor, folderIndex) {
  let currentParentId = parentId || null;
  for (const rawSegment of segments) {
    const name = rawSegment.slice(0, 60).trim();
    if (!name) continue;
    const key = `${currentParentId || 'root'}\u0000${name.toLowerCase()}`;
    let folder = folderIndex.get(key);
    if (!folder) {
      folder = createDocumentFolder({ name, parentId: currentParentId }, actor);
      folderIndex.set(key, folder);
    }
    currentParentId = folder.id;
  }
  return currentParentId;
}

export function documentUploadMiddleware() {
  const config = getPhase2Config().docs;
  const storage = multer.diskStorage({
    destination(req, file, cb) {
      cb(null, tempPath());
    },
    filename(req, file, cb) {
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}`);
    },
  });
  return multer({
    storage,
    limits: { fileSize: config.maxFileMb * 1024 * 1024 },
    fileFilter(req, file, cb) {
      try {
        assertFormat(formatOf(file.originalname));
        cb(null, true);
      } catch (err) {
        cb(err);
      }
    },
  }).single('file');
}

export function documentZipMiddleware() {
  const config = getPhase2Config().docs;
  const storage = multer.diskStorage({
    destination(req, file, cb) {
      cb(null, tempPath());
    },
    filename(req, file, cb) {
      cb(null, `${Date.now()}-${crypto.randomBytes(8).toString('hex')}.zip`);
    },
  });
  return multer({
    storage,
    limits: { fileSize: Math.min(500, Math.max(config.maxFileMb * 4, 50)) * 1024 * 1024 },
    fileFilter(req, file, cb) {
      if (!/\.zip$/i.test(file.originalname || '')) {
        cb(error('仅支持上传 .zip 压缩包', 415, 'DOC_ZIP_REQUIRED'));
        return;
      }
      cb(null, true);
    },
  }).single('file');
}

export async function importDocumentZip(file, input = {}, actor = null) {
  if (!file?.path) throw error('请选择要导入的 ZIP 文件', 400, 'DOC_ZIP_REQUIRED');
  const config = getPhase2Config().docs;
  const targetFolderId = normalizeDocumentFolderId(input.folderId);
  const preserveFolders = parseImportBoolean(input.preserveFolders, true);
  const tagIds = normalizeDocumentTagIds(input.tagIds);
  const maxEntries = 500;
  const maxExtractedBytes = Math.min(500, Math.max(config.maxFileMb * 10, 50)) * 1024 * 1024;
  const skipped = [];
  let skippedCount = 0;
  let imported = 0;
  let extractedBytes = 0;
  const folderIndex = importFolderIndex();
  const folderCountBefore = all('docFolders').length;
  const skip = (name, reason) => {
    skippedCount += 1;
    if (skipped.length < 100) skipped.push({ name, reason });
  };

  try {
    const zip = await JSZip.loadAsync(fs.readFileSync(file.path), {
      decodeFileName: decodeZipFileName,
    });
    const entries = Object.values(zip.files);
    if (entries.length > maxEntries) {
      throw error(`ZIP 内文件数量超过上限 ${maxEntries}`, 400, 'DOC_ZIP_ENTRY_LIMIT');
    }

    for (const entry of entries) {
      if (entry.dir) continue;
      const segments = safeZipSegments(entry.name);
      if (!segments.length) {
        skip(entry.name, '非法路径');
        continue;
      }
      const ignoredReason = shouldSkipZipEntry(entry.name);
      if (ignoredReason) {
        skip(entry.name, ignoredReason);
        continue;
      }

      const fileName = segments[segments.length - 1];
      let info;
      try {
        info = assertFormat(formatOf(fileName));
      } catch {
        skip(entry.name, `不支持 .${formatOf(fileName) || 'unknown'} 格式`);
        continue;
      }

      const data = Buffer.from(await entry.async('uint8array'));
      extractedBytes += data.length;
      if (extractedBytes > maxExtractedBytes) {
        skip(entry.name, 'ZIP 解压后总大小超过限制');
        break;
      }

      try {
        const parentFolderId = preserveFolders && segments.length > 1
          ? ensureImportFolder(targetFolderId, segments.slice(0, -1), actor, folderIndex)
          : targetFolderId;
        createDocument(
          {
            title: fileName.replace(/\.[^.]+$/, ''),
            fileName,
            format: info.format,
            buffer: data,
            folderId: parentFolderId || '',
            tagIds,
            note: 'ZIP 批量导入',
            originalName: entry.name,
          },
          actor
        );
        imported += 1;
      } catch (err) {
        skip(entry.name, err.message || '导入失败');
      }
    }
  } finally {
    fs.rmSync(file.path, { force: true });
  }

  return {
    ok: true,
    imported,
    skipped: skippedCount,
    skippedFiles: skipped,
    foldersCreated: all('docFolders').length - folderCountBefore,
  };
}

export function sendDocumentVersion(res, version, { download = false, fileName = '' } = {}) {
  const file = storagePathFor(version);
  if (!file || !fs.existsSync(file)) {
    throw error('文档版本文件不存在', 404, 'DOC_VERSION_FILE_NOT_FOUND');
  }
  const name = fileName || version.fileName || path.basename(file);
  res.setHeader('Content-Type', version.mimeType || 'application/octet-stream');
  if (download) {
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
  }
  res.sendFile(file, (err) => {
    if (err && !res.headersSent) {
      res.status(err.status || 500).json({ code: 'DOC_FILE_SEND_FAILED', message: err.message });
    }
  });
}

export function publicDocumentBySlug(slug) {
  return all('docs').find(
    (doc) => doc.slug === slug && doc.status === 'published' && !doc.deletedAt
  ) || null;
}
