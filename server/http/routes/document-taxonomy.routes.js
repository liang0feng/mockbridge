import express from 'express';
import { find } from '../../store.js';
import { asyncRoute } from '../../common/http.js';
import { forbidden, notFound } from '../../common/errors.js';
import {
  canReadDocument,
  canReadFolder,
  canWriteDocument,
  canWriteFolder,
  canWriteTargetFolder,
  createDocumentFolder,
  createDocumentTag,
  deleteDocumentFolder,
  deleteDocumentTag,
  getDocumentPermissionConfig,
  listDocumentFolders,
  listDocumentPermissionSubjects,
  listDocumentTags,
  replaceDocumentPermissions,
  updateDocumentFolder,
  updateDocumentTag,
} from '../../modules/document/index.js';

function requestAccess(req) {
  return {
    user: req.authSession?.user || null,
    options: { internalAuth: Boolean(req.internalAuth) },
  };
}

export function createDocumentTaxonomyRouter() {
  const r = express.Router();

  r.get('/doc-folders', asyncRoute((req, res) => {
    const { user, options } = requestAccess(req);
    res.json(listDocumentFolders().filter((folder) => canReadFolder(user, folder, options)));
  }));

  r.post('/doc-folders', asyncRoute((req, res) => {
    const { user, options } = requestAccess(req);
    const parentId = req.body?.parentId || null;
    if (!canWriteTargetFolder(user, parentId, options)) throw forbidden('没有该文件夹的写入权限');
    res.status(201).json(createDocumentFolder(req.body || {}, { id: req.authSubject }));
  }));

  r.put('/doc-folders/:id', asyncRoute((req, res) => {
    const folder = find('docFolders', req.params.id);
    if (!folder) throw notFound('文件夹不存在');
    const { user, options } = requestAccess(req);
    if (!canWriteFolder(user, folder, options)) throw forbidden('没有该文件夹的写入权限');
    res.json(updateDocumentFolder(folder, req.body || {}, { id: req.authSubject }));
  }));

  r.delete('/doc-folders/:id', asyncRoute((req, res) => {
    const folder = find('docFolders', req.params.id);
    if (!folder) throw notFound('文件夹不存在');
    const { user, options } = requestAccess(req);
    if (!canWriteFolder(user, folder, options)) throw forbidden('没有该文件夹的写入权限');
    res.json(deleteDocumentFolder(folder));
  }));

  r.get('/doc-permissions/subjects', asyncRoute((req, res) => {
    res.json(listDocumentPermissionSubjects());
  }));

  r.get('/doc-permissions/:resourceType/:resourceId', asyncRoute((req, res) => {
    const { resourceType, resourceId } = req.params;
    const { user, options } = requestAccess(req);
    if (resourceType === 'folder') {
      const folder = find('docFolders', resourceId);
      if (!folder) throw notFound('文件夹不存在');
      if (!canReadFolder(user, folder, options)) throw forbidden('没有该文件夹的查看权限');
    } else if (resourceType === 'document') {
      const doc = find('docs', resourceId);
      if (!doc || doc.deletedAt) throw notFound('文档不存在');
      if (!canReadDocument(user, doc, options)) throw forbidden('没有该文档的查看权限');
    }
    res.json(getDocumentPermissionConfig(resourceType, resourceId));
  }));

  r.put('/doc-permissions/:resourceType/:resourceId', asyncRoute((req, res) => {
    const { resourceType, resourceId } = req.params;
    const { user, options } = requestAccess(req);
    if (resourceType === 'folder') {
      const folder = find('docFolders', resourceId);
      if (!folder) throw notFound('文件夹不存在');
      if (!canWriteFolder(user, folder, options)) throw forbidden('没有该文件夹的权限配置权限');
    } else if (resourceType === 'document') {
      const doc = find('docs', resourceId);
      if (!doc || doc.deletedAt) throw notFound('文档不存在');
      if (!canWriteDocument(user, doc, options)) throw forbidden('没有该文档的权限配置权限');
    }
    res.json(replaceDocumentPermissions(resourceType, resourceId, req.body || {}, { id: req.authSubject }));
  }));

  r.get('/doc-tags', asyncRoute((req, res) => {
    res.json(listDocumentTags());
  }));

  r.post('/doc-tags', asyncRoute((req, res) => {
    res.status(201).json(createDocumentTag(req.body || {}, { id: req.authSubject }));
  }));

  r.put('/doc-tags/:id', asyncRoute((req, res) => {
    const tag = find('docTags', req.params.id);
    if (!tag) throw notFound('标签不存在');
    res.json(updateDocumentTag(tag, req.body || {}, { id: req.authSubject }));
  }));

  r.delete('/doc-tags/:id', asyncRoute((req, res) => {
    const tag = find('docTags', req.params.id);
    if (!tag) throw notFound('标签不存在');
    res.json(deleteDocumentTag(tag));
  }));

  return r;
}
