import express from 'express';
import { all, find, update } from '../../store.js';
import { asyncRoute } from '../../common/http.js';
import { badRequest, forbidden, notFound } from '../../common/errors.js';
import {
  addDocumentFileVersion,
  batchUpdateDocuments,
  canReadDocument,
  canWriteDocument,
  canWriteTargetFolder,
  createDocument,
  deleteDocumentPermissions,
  deleteDocument,
  deleteDocumentVersion,
  docPublicShape,
  documentZipMiddleware,
  documentUploadMiddleware,
  formatInfo,
  listDocuments,
  listDocumentVersions,
  importDocumentZip,
  isSuperAdmin,
  restoreDocumentVersion,
  saveDocumentTextVersion,
  sendDocumentVersion,
  updateDocument,
} from '../../modules/document/index.js';

function accessOptions(req) {
  return {
    user: req.authSession?.user || null,
    options: { internalAuth: Boolean(req.internalAuth) },
  };
}

function assertDocumentRead(req, doc) {
  const { user, options } = accessOptions(req);
  if (!canReadDocument(user, doc, options)) throw forbidden('没有该文档的查看权限');
}

function assertDocumentWrite(req, doc) {
  const { user, options } = accessOptions(req);
  if (!canWriteDocument(user, doc, options)) throw forbidden('没有该文档的写入权限');
}

export function createDocumentRouter() {
  const r = express.Router();

  r.get('/docs', asyncRoute((req, res) => {
    const { user, options } = accessOptions(req);
    res.json(
      listDocuments(req.query || {})
        .filter((doc) => canReadDocument(user, doc, options))
        .map((doc) => docPublicShape(doc))
    );
  }));

  r.post('/docs', asyncRoute((req, res) => {
    const { user, options } = accessOptions(req);
    if (!canWriteTargetFolder(user, req.body?.folderId || null, options)) {
      throw forbidden('没有目标文件夹的写入权限');
    }
    const created = createDocument(req.body || {}, { id: req.authSubject });
    res.status(201).json(docPublicShape(created, { includeContent: true }));
  }));

  r.post('/docs/upload', documentUploadMiddleware(), asyncRoute((req, res) => {
    const { user, options } = accessOptions(req);
    if (!canWriteTargetFolder(user, req.body?.folderId || null, options)) {
      throw forbidden('没有目标文件夹的写入权限');
    }
    const created = createDocument({
      ...(req.body || {}),
      fileName: req.file?.originalname,
      filePath: req.file?.path,
    }, { id: req.authSubject });
    res.status(201).json(docPublicShape(created, { includeContent: false }));
  }));

  r.post('/docs/import-zip', documentZipMiddleware(), asyncRoute(async (req, res) => {
    const { user, options } = accessOptions(req);
    if (!canWriteTargetFolder(user, req.body?.folderId || null, options)) {
      throw forbidden('没有目标文件夹的写入权限');
    }
    const result = await importDocumentZip(req.file, req.body || {}, { id: req.authSubject });
    res.status(201).json(result);
  }));

  r.patch('/docs/batch', asyncRoute((req, res) => {
    const { user, options } = accessOptions(req);
    const docs = (req.body?.docIds || []).map((id) => find('docs', id)).filter(Boolean);
    if (docs.some((doc) => !canWriteDocument(user, doc, options))) {
      throw forbidden('没有部分文档的写入权限');
    }
    if (
      Object.prototype.hasOwnProperty.call(req.body || {}, 'folderId') &&
      !canWriteTargetFolder(user, req.body.folderId || null, options)
    ) {
      throw forbidden('没有目标文件夹的写入权限');
    }
    const updated = batchUpdateDocuments(req.body || {}, { id: req.authSubject });
    res.json({ ok: true, docs: updated.map((doc) => docPublicShape(doc)) });
  }));

  r.post('/docs/batch-delete', asyncRoute((req, res) => {
    const { user } = accessOptions(req);
    if (!isSuperAdmin(user)) {
      throw forbidden('仅超级管理员可批量删除文档');
    }
    const docIds = [...new Set(
      (Array.isArray(req.body?.docIds) ? req.body.docIds : [])
        .map((id) => String(id || '').trim())
        .filter(Boolean)
    )];
    if (!docIds.length) throw badRequest('请选择要删除的文档');

    let deleted = 0;
    const skipped = [];
    for (const id of docIds) {
      const doc = find('docs', id);
      if (!doc || doc.deletedAt) {
        skipped.push({ id, reason: '文档不存在' });
        continue;
      }
      deleteDocument(doc, { id: req.authSubject });
      deleteDocumentPermissions('document', doc.id);
      deleted += 1;
    }
    res.json({ ok: true, deleted, skipped });
  }));

  r.get('/docs/:id', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentRead(req, doc);
    res.json({
      ...docPublicShape(doc, { includeContent: true }),
      formatInfo: formatInfo(doc.format),
      versions: listDocumentVersions(doc.id).slice(0, 20),
    });
  }));

  r.put('/docs/:id', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    const updated = updateDocument(doc, req.body || {}, { id: req.authSubject });
    res.json(docPublicShape(updated, { includeContent: true }));
  }));

  r.delete('/docs/:id', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    deleteDocument(doc, { id: req.authSubject });
    deleteDocumentPermissions('document', doc.id);
    res.json({ ok: true });
  }));

  r.post('/docs/:id/publish', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    res.json(update('docs', doc.id, { status: 'published', publishedAt: new Date().toISOString() }));
  }));

  r.post('/docs/:id/unpublish', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    res.json(update('docs', doc.id, { status: 'draft', publishedAt: null }));
  }));

  r.get('/docs/:id/versions', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentRead(req, doc);
    res.json(listDocumentVersions(doc.id));
  }));

  r.post('/docs/:id/versions', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    const updated = saveDocumentTextVersion(
      doc,
      req.body?.content ?? '',
      { note: req.body?.note },
      { id: req.authSubject }
    );
    res.status(201).json(docPublicShape(updated, { includeContent: true }));
  }));

  r.post('/docs/:id/versions/upload', documentUploadMiddleware(), asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    const updated = addDocumentFileVersion(doc, req.file, req.body || {}, { id: req.authSubject });
    res.status(201).json(docPublicShape(updated, { includeContent: false }));
  }));

  r.get('/docs/:id/versions/:versionId', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentRead(req, doc);
    const version = find('docVersions', req.params.versionId);
    if (!version || version.docId !== doc.id) throw notFound('文档版本不存在');
    res.json(version);
  }));

  r.get('/docs/:id/versions/:versionId/content', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentRead(req, doc);
    const version = find('docVersions', req.params.versionId);
    if (!version || version.docId !== doc.id) throw notFound('文档版本不存在');
    if (version.action === 'delete' || !version.storageKey) throw badRequest('该版本没有可读取文件');
    sendDocumentVersion(res, version, { download: false, fileName: version.fileName });
  }));

  r.get('/docs/:id/versions/:versionId/download', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentRead(req, doc);
    const version = find('docVersions', req.params.versionId);
    if (!version || version.docId !== doc.id) throw notFound('文档版本不存在');
    if (version.action === 'delete' || !version.storageKey) throw badRequest('该版本没有可下载文件');
    sendDocumentVersion(res, version, { download: true, fileName: version.fileName });
  }));

  r.post('/docs/:id/versions/:versionId/restore', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    const version = find('docVersions', req.params.versionId);
    if (!version || version.docId !== doc.id) throw notFound('文档版本不存在');
    const restored = restoreDocumentVersion(doc, version, { id: req.authSubject });
    res.json(docPublicShape(restored, { includeContent: true }));
  }));

  r.delete('/docs/:id/versions/:versionId', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    const version = find('docVersions', req.params.versionId);
    if (!version || version.docId !== doc.id) throw notFound('文档版本不存在');
    deleteDocumentVersion(doc, version);
    res.json({ ok: true });
  }));

  r.delete('/docs/:id/versions', asyncRoute((req, res) => {
    const doc = find('docs', req.params.id);
    if (!doc || doc.deletedAt) throw notFound('文档不存在');
    assertDocumentWrite(req, doc);
    const ids = Array.isArray(req.body?.versionIds) ? req.body.versionIds : [];
    if (!ids.length) throw badRequest('请选择要清除的历史版本');
    let deleted = 0;
    for (const id of ids) {
      const version = find('docVersions', id);
      if (!version || version.docId !== doc.id) continue;
      if (deleteDocumentVersion(doc, version)) deleted += 1;
    }
    res.json({ ok: true, deleted });
  }));

  return r;
}
