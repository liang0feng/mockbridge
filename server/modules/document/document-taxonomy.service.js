import { all, find, insert, remove, runInTransaction, update } from '../../store.js';

const MAX_FOLDER_DEPTH = 8;
const MAX_TAGS_PER_DOCUMENT = 20;
const DEFAULT_TAG_COLOR = '#4f6b8a';
const TAG_COLORS = new Set([
  '#4f6b8a',
  '#1f7a5a',
  '#b26a00',
  '#a33b45',
  '#6952a8',
  '#2f6f9f',
  '#7a5b3c',
  '#4e6e5d',
]);

function taxonomyError(message, status = 400, code = 'DOC_TAXONOMY_ERROR') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function actorOf(actor) {
  return actor?.id || actor?.sub || actor?.username || 'MockBridge';
}

function normalizeName(value, label) {
  const name = String(value || '').trim();
  if (!name) throw taxonomyError(`${label}名称不能为空`, 400, 'DOC_TAXONOMY_NAME_REQUIRED');
  if (name.length > 60) throw taxonomyError(`${label}名称不能超过 60 个字符`, 400, 'DOC_TAXONOMY_NAME_TOO_LONG');
  return name;
}

function normalizeColor(value) {
  const color = String(value || '').trim().toLowerCase();
  return TAG_COLORS.has(color) ? color : DEFAULT_TAG_COLOR;
}

function parseArrayInput(value) {
  if (Array.isArray(value)) return value;
  if (value === undefined || value === null || value === '') return [];
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);
    }
  }
  return [];
}

function folderDepth(folder) {
  let depth = 0;
  let current = folder;
  const seen = new Set();
  while (current?.parentId) {
    if (seen.has(current.parentId)) {
      throw taxonomyError('文件夹层级存在循环引用', 409, 'DOC_FOLDER_CYCLE');
    }
    seen.add(current.parentId);
    current = find('docFolders', current.parentId);
    depth += 1;
    if (!current) break;
  }
  return depth + 1;
}

function folderSubtreeDepth(folderId) {
  const children = all('docFolders').filter((folder) => (folder.parentId || null) === folderId);
  if (!children.length) return 1;
  return 1 + Math.max(...children.map((child) => folderSubtreeDepth(child.id)));
}

function folderPath(folderId) {
  if (!folderId) return '';
  const parts = [];
  let current = find('docFolders', folderId);
  const seen = new Set();
  while (current) {
    if (seen.has(current.id)) break;
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parentId ? find('docFolders', current.parentId) : null;
  }
  return parts.join(' / ');
}

function assertFolderNameAvailable(name, parentId, excludeId = null) {
  const duplicate = all('docFolders').find(
    (folder) =>
      folder.id !== excludeId &&
      (folder.parentId || null) === (parentId || null) &&
      folder.name.trim().toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    throw taxonomyError(`同级已存在文件夹「${duplicate.name}」`, 409, 'DOC_FOLDER_NAME_CONFLICT');
  }
}

function nextFolderSort(parentId) {
  return all('docFolders')
    .filter((folder) => (folder.parentId || null) === (parentId || null))
    .reduce((max, folder) => Math.max(max, Number(folder.sortOrder) || 0), 0) + 10;
}

export function normalizeDocumentFolderId(value) {
  if (value === undefined || value === null || value === '' || value === 'root') return null;
  const id = String(value).trim();
  const folder = find('docFolders', id);
  if (!folder) throw taxonomyError('文件夹不存在', 400, 'DOC_FOLDER_NOT_FOUND');
  if (isDocumentFolderEffectivelyDisabled(folder)) {
    throw taxonomyError('目标文件夹已停用，不能接收文档或子文件夹', 409, 'DOC_FOLDER_DISABLED');
  }
  return folder.id;
}

export function isDocumentFolderEffectivelyDisabled(folderOrId) {
  const first =
    typeof folderOrId === 'string' ? find('docFolders', folderOrId) : folderOrId;
  let current = first;
  const seen = new Set();
  while (current && !seen.has(current.id)) {
    if (current.disabled || current.status === 'disabled') return true;
    seen.add(current.id);
    current = current.parentId ? find('docFolders', current.parentId) : null;
  }
  return false;
}

export function normalizeDocumentTagIds(value) {
  const ids = [...new Set(parseArrayInput(value).map((item) => String(item).trim()).filter(Boolean))];
  if (ids.length > MAX_TAGS_PER_DOCUMENT) {
    throw taxonomyError(`单篇文档最多绑定 ${MAX_TAGS_PER_DOCUMENT} 个标签`, 400, 'DOC_TAG_LIMIT');
  }
  for (const id of ids) {
    if (!find('docTags', id)) throw taxonomyError(`标签不存在: ${id}`, 400, 'DOC_TAG_NOT_FOUND');
  }
  return ids;
}

export function listDocumentFolders() {
  const docs = all('docs').filter((doc) => !doc.deletedAt);
  const folders = all('docFolders');
  return all('docFolders')
    .map((folder) => ({
      ...folder,
      disabled: Boolean(folder.disabled || folder.status === 'disabled'),
      effectiveDisabled: isDocumentFolderEffectivelyDisabled(folder),
      path: folderPath(folder.id),
      docCount: docs.filter((doc) => (doc.folderId || null) === folder.id).length,
      childCount: folders.filter((item) => item.parentId === folder.id).length,
      permissionCount: all('docPermissions').filter(
        (rule) => rule.resourceType === 'folder' && rule.resourceId === folder.id
      ).length,
    }))
    .sort((a, b) => {
      const order = (Number(a.sortOrder) || 0) - (Number(b.sortOrder) || 0);
      return order || a.name.localeCompare(b.name, 'zh-CN');
    });
}

export function createDocumentFolder(input = {}, actor = null) {
  const name = normalizeName(input.name, '文件夹');
  const parentId = input.parentId ? normalizeDocumentFolderId(input.parentId) : null;
  const parent = parentId ? find('docFolders', parentId) : null;
  if (parent && folderDepth(parent) >= MAX_FOLDER_DEPTH) {
    throw taxonomyError(`文件夹层级不能超过 ${MAX_FOLDER_DEPTH} 层`, 400, 'DOC_FOLDER_DEPTH_LIMIT');
  }
  assertFolderNameAvailable(name, parentId);
  return insert('docFolders', {
    name,
    parentId,
    description: String(input.description || '').trim(),
    disabled: false,
    sortOrder: Number.isFinite(Number(input.sortOrder))
      ? Number(input.sortOrder)
      : nextFolderSort(parentId),
    createdBy: actorOf(actor),
    updatedBy: actorOf(actor),
  });
}

export function updateDocumentFolder(folder, input = {}, actor = null) {
  if (!folder) throw taxonomyError('文件夹不存在', 404, 'DOC_FOLDER_NOT_FOUND');
  const patch = {};
  if (input.name !== undefined) patch.name = normalizeName(input.name, '文件夹');
  if (input.parentId !== undefined) {
    const parentId = input.parentId ? normalizeDocumentFolderId(input.parentId) : null;
    if (parentId === folder.id) {
      throw taxonomyError('文件夹不能移动到自身下面', 400, 'DOC_FOLDER_SELF_PARENT');
    }
    let current = parentId ? find('docFolders', parentId) : null;
    const parentFolder = current;
    const seen = new Set();
    while (current) {
      if (current.id === folder.id) {
        throw taxonomyError('文件夹不能移动到自己的子目录下面', 400, 'DOC_FOLDER_PARENT_CYCLE');
      }
      if (seen.has(current.id)) break;
      seen.add(current.id);
      current = current.parentId ? find('docFolders', current.parentId) : null;
    }
    const parentDepth = parentFolder ? folderDepth(parentFolder) : 0;
    if (parentDepth + folderSubtreeDepth(folder.id) > MAX_FOLDER_DEPTH) {
      throw taxonomyError(`文件夹层级不能超过 ${MAX_FOLDER_DEPTH} 层`, 400, 'DOC_FOLDER_DEPTH_LIMIT');
    }
    patch.parentId = parentId;
  }
  if (input.description !== undefined) patch.description = String(input.description || '').trim();
  if (input.disabled !== undefined) {
    patch.disabled = Boolean(input.disabled);
    patch.status = patch.disabled ? 'disabled' : 'active';
  }
  if (input.status !== undefined) {
    patch.status = input.status === 'disabled' ? 'disabled' : 'active';
    patch.disabled = patch.status === 'disabled';
  }
  if (input.sortOrder !== undefined && Number.isFinite(Number(input.sortOrder))) {
    patch.sortOrder = Number(input.sortOrder);
  }
  const nextName = patch.name ?? folder.name;
  const nextParent = Object.prototype.hasOwnProperty.call(patch, 'parentId')
    ? patch.parentId
    : folder.parentId || null;
  assertFolderNameAvailable(nextName, nextParent, folder.id);
  patch.updatedBy = actorOf(actor);
  return update('docFolders', folder.id, patch);
}

export function deleteDocumentFolder(folder) {
  if (!folder) throw taxonomyError('文件夹不存在', 404, 'DOC_FOLDER_NOT_FOUND');
  const childCount = all('docFolders').filter((item) => item.parentId === folder.id).length;
  const docCount = all('docs').filter((doc) => !doc.deletedAt && doc.folderId === folder.id).length;
  const permissionCount = all('docPermissions').filter(
    (rule) => rule.resourceType === 'folder' && rule.resourceId === folder.id
  ).length;
  const references = [
    childCount ? `${childCount} 个子文件夹` : '',
    docCount ? `${docCount} 篇文档` : '',
    permissionCount ? `${permissionCount} 条权限规则` : '',
  ].filter(Boolean);
  if (references.length) {
    throw taxonomyError(
      `文件夹仍被引用：${references.join('、')}。请先移动或清理后再删除`,
      409,
      'DOC_FOLDER_REFERENCED'
    );
  }
  remove('docFolders', folder.id);
  return { ok: true };
}

export function listDocumentTags() {
  const docs = all('docs').filter((doc) => !doc.deletedAt);
  return all('docTags')
    .map((tag) => ({
      ...tag,
      color: normalizeColor(tag.color),
      docCount: docs.filter((doc) => Array.isArray(doc.tagIds) && doc.tagIds.includes(tag.id)).length,
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

function assertTagNameAvailable(name, excludeId = null) {
  const duplicate = all('docTags').find(
    (tag) => tag.id !== excludeId && tag.name.trim().toLowerCase() === name.toLowerCase()
  );
  if (duplicate) {
    throw taxonomyError(`标签「${duplicate.name}」已存在`, 409, 'DOC_TAG_NAME_CONFLICT');
  }
}

export function createDocumentTag(input = {}, actor = null) {
  const name = normalizeName(input.name, '标签');
  assertTagNameAvailable(name);
  return insert('docTags', {
    name,
    color: normalizeColor(input.color),
    description: String(input.description || '').trim(),
    createdBy: actorOf(actor),
    updatedBy: actorOf(actor),
  });
}

export function updateDocumentTag(tag, input = {}, actor = null) {
  if (!tag) throw taxonomyError('标签不存在', 404, 'DOC_TAG_NOT_FOUND');
  const patch = { updatedBy: actorOf(actor) };
  if (input.name !== undefined) {
    patch.name = normalizeName(input.name, '标签');
    assertTagNameAvailable(patch.name, tag.id);
  }
  if (input.color !== undefined) patch.color = normalizeColor(input.color);
  if (input.description !== undefined) patch.description = String(input.description || '').trim();
  return update('docTags', tag.id, patch);
}

export function deleteDocumentTag(tag) {
  if (!tag) throw taxonomyError('标签不存在', 404, 'DOC_TAG_NOT_FOUND');
  return runInTransaction(() => {
    all('docs')
      .filter((doc) => Array.isArray(doc.tagIds) && doc.tagIds.includes(tag.id))
      .forEach((doc) => {
        update('docs', doc.id, { tagIds: doc.tagIds.filter((id) => id !== tag.id) });
      });
    remove('docTags', tag.id);
    return { ok: true };
  });
}

export function batchUpdateDocuments(input = {}, actor = null) {
  const docIds = [...new Set(parseArrayInput(input.docIds).map((id) => String(id).trim()).filter(Boolean))];
  if (!docIds.length) throw taxonomyError('请选择要修改的文档', 400, 'DOC_BATCH_EMPTY');

  const hasFolder = Object.prototype.hasOwnProperty.call(input, 'folderId');
  const hasTags = Object.prototype.hasOwnProperty.call(input, 'tagIds');
  if (!hasFolder && !hasTags) {
    throw taxonomyError('没有可更新的文档属性', 400, 'DOC_BATCH_NO_FIELDS');
  }
  const folderId = hasFolder ? normalizeDocumentFolderId(input.folderId) : undefined;
  const tagIds = hasTags ? normalizeDocumentTagIds(input.tagIds) : undefined;
  const tagMode = ['replace', 'add', 'remove'].includes(input.tagMode) ? input.tagMode : 'replace';

  const docs = docIds.map((id) => {
    const doc = find('docs', id);
    if (!doc || doc.deletedAt) throw taxonomyError(`文档不存在: ${id}`, 404, 'DOC_NOT_FOUND');
    return doc;
  });

  return runInTransaction(() =>
    docs.map((doc) => {
      const patch = { updatedBy: actorOf(actor) };
      if (hasFolder) patch.folderId = folderId;
      if (hasTags) {
        const current = Array.isArray(doc.tagIds) ? doc.tagIds : [];
        if (tagMode === 'add') patch.tagIds = [...new Set([...current, ...tagIds])].slice(0, MAX_TAGS_PER_DOCUMENT);
        else if (tagMode === 'remove') patch.tagIds = current.filter((id) => !tagIds.includes(id));
        else patch.tagIds = tagIds;
      }
      return update('docs', doc.id, patch);
    })
  );
}
