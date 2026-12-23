import { all, find, insert, remove, runInTransaction } from '../../store.js';

const RESOURCE_TYPES = new Set(['folder', 'document']);
const SUBJECT_TYPES = new Set(['user', 'role']);
const ACCESS_LEVELS = new Set(['read', 'write', 'manage']);

function permissionError(message, status = 400, code = 'DOC_PERMISSION_ERROR') {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function actorOf(actor) {
  return actor?.id || actor?.sub || actor?.username || 'MockBridge';
}

function resourceExists(resourceType, resourceId) {
  if (resourceType === 'folder') return Boolean(find('docFolders', resourceId));
  if (resourceType === 'document') {
    const doc = find('docs', resourceId);
    return Boolean(doc && !doc.deletedAt);
  }
  return false;
}

function assertResource(resourceType, resourceId) {
  if (!RESOURCE_TYPES.has(resourceType)) {
    throw permissionError('权限资源类型仅支持 folder 或 document', 400, 'DOC_PERMISSION_RESOURCE_TYPE');
  }
  if (!resourceExists(resourceType, resourceId)) {
    throw permissionError('权限资源不存在', 404, 'DOC_PERMISSION_RESOURCE_NOT_FOUND');
  }
}

function activeRoles(user) {
  const roleIds = new Set(user?.roleIds || []);
  return all('roles').filter((role) => roleIds.has(role.id) && role.status !== 'disabled');
}

function hasPlatformPermission(user, code) {
  if (!user) return false;
  if (user.id === 'local-dev-user') return true;
  return activeRoles(user).some(
    (role) => (role.permissions || []).includes('*') || (role.permissions || []).includes(code)
  );
}

export function isSuperAdmin(user) {
  if (!user) return false;
  if (user.id === 'local-dev-user') return true;
  return activeRoles(user).some(
    (role) => role.key === 'super-admin' || (role.permissions || []).includes('*')
  );
}

function subjectMatches(user, rule) {
  if (!user) return false;
  if (rule.subjectType === 'user') {
    return [user.id, user.sub, user.subject].filter(Boolean).includes(rule.subjectId);
  }
  return rule.subjectType === 'role' && (user.roleIds || []).includes(rule.subjectId);
}

function accessAllows(granted, needed) {
  if (granted === 'manage') return true;
  if (granted === 'write') return needed === 'read' || needed === 'write';
  return needed === 'read';
}

function rulesAllow(rules, user, needed) {
  return rules.some(
    (rule) => ACCESS_LEVELS.has(rule.permission) && subjectMatches(user, rule) && accessAllows(rule.permission, needed)
  );
}

function rulesFor(resourceType, resourceId, includeDescendants = null) {
  return all('docPermissions').filter(
    (rule) =>
      rule.resourceType === resourceType &&
      rule.resourceId === resourceId &&
      (includeDescendants === null || Boolean(rule.includeDescendants) === includeDescendants)
  );
}

function folderChain(folderId) {
  const chain = [];
  const seen = new Set();
  let current = folderId ? find('docFolders', folderId) : null;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    chain.push(current);
    current = current.parentId ? find('docFolders', current.parentId) : null;
  }
  return chain;
}

function platformFallback(user, needed, options = {}) {
  if (options.internalAuth) return true;
  if (isSuperAdmin(user)) return true;
  return hasPlatformPermission(user, needed === 'read' ? 'doc:read' : 'doc:write');
}

function evaluateFolderRules(user, folderId, needed, options = {}) {
  const chain = folderChain(folderId);
  for (let index = 0; index < chain.length; index += 1) {
    const folder = chain[index];
    const rules = rulesFor('folder', folder.id);
    if (!rules.length) continue;
    const isDirect = index === 0;
    const includeDescendants = rules.some((rule) => rule.includeDescendants);
    if (!isDirect && !includeDescendants) continue;
    return rulesAllow(rules, user, needed);
  }
  return platformFallback(user, needed, options);
}

export function canReadDocument(user, doc, options = {}) {
  if (!doc) return false;
  if (options.internalAuth || isSuperAdmin(user)) return true;
  const direct = rulesFor('document', doc.id);
  if (direct.length) return rulesAllow(direct, user, 'read');
  if (doc.folderId) return evaluateFolderRules(user, doc.folderId, 'read', options);
  return platformFallback(user, 'read', options);
}

export function canWriteDocument(user, doc, options = {}) {
  if (!doc) return false;
  if (options.internalAuth || isSuperAdmin(user)) return true;
  const direct = rulesFor('document', doc.id);
  if (direct.length) return rulesAllow(direct, user, 'write');
  if (doc.folderId) return evaluateFolderRules(user, doc.folderId, 'write', options);
  return platformFallback(user, 'write', options);
}

export function canReadFolder(user, folder, options = {}) {
  if (!folder) return false;
  if (options.internalAuth || isSuperAdmin(user)) return true;
  return evaluateFolderRules(user, folder.id, 'read', options);
}

export function canWriteFolder(user, folder, options = {}) {
  if (!folder) return false;
  if (options.internalAuth || isSuperAdmin(user)) return true;
  return evaluateFolderRules(user, folder.id, 'write', options);
}

export function canWriteTargetFolder(user, folderId, options = {}) {
  if (!folderId) return platformFallback(user, 'write', options);
  const folder = find('docFolders', folderId);
  return folder ? canWriteFolder(user, folder, options) : false;
}

export function listDocumentPermissionSubjects() {
  return {
    users: all('users')
      .filter((user) => user.status !== 'disabled')
      .map((user) => ({
        id: user.id,
        subject: user.subject,
        displayName: user.displayName || user.username || user.subject || user.id,
        username: user.username || '',
        phone: user.phone || '',
        roleIds: user.roleIds || [],
      })),
    roles: all('roles')
      .filter((role) => role.status !== 'disabled')
      .map((role) => ({ id: role.id, key: role.key, name: role.name })),
  };
}

export function getDocumentPermissionConfig(resourceType, resourceId) {
  assertResource(resourceType, resourceId);
  const rules = rulesFor(resourceType, resourceId).map((rule) => {
    const subject =
      rule.subjectType === 'user'
        ? find('users', rule.subjectId)
        : find('roles', rule.subjectId);
    return {
      ...rule,
      subjectName:
        rule.subjectType === 'user'
          ? subject?.displayName || subject?.username || subject?.subject || rule.subjectId
          : subject?.name || rule.subjectId,
    };
  });
  return {
    resourceType,
    resourceId,
    includeDescendants: rules.some((rule) => Boolean(rule.includeDescendants)),
    rules,
  };
}

function normalizeRules(input, includeDescendants, actor) {
  const seen = new Set();
  return (Array.isArray(input) ? input : [])
    .map((rule) => {
      const subjectType = String(rule.subjectType || '').trim();
      const subjectId = String(rule.subjectId || '').trim();
      const permission = String(rule.permission || '').trim();
      if (!SUBJECT_TYPES.has(subjectType)) {
        throw permissionError('授权对象类型仅支持 user 或 role', 400, 'DOC_PERMISSION_SUBJECT_TYPE');
      }
      if (!subjectId) throw permissionError('授权对象不能为空', 400, 'DOC_PERMISSION_SUBJECT_REQUIRED');
      const table = subjectType === 'user' ? 'users' : 'roles';
      if (!find(table, subjectId)) {
        throw permissionError(`授权对象不存在: ${subjectId}`, 400, 'DOC_PERMISSION_SUBJECT_NOT_FOUND');
      }
      if (!ACCESS_LEVELS.has(permission)) {
        throw permissionError('权限级别仅支持 read、write、manage', 400, 'DOC_PERMISSION_LEVEL');
      }
      const key = `${subjectType}:${subjectId}`;
      if (seen.has(key)) return null;
      seen.add(key);
      return {
        subjectType,
        subjectId,
        permission,
        includeDescendants: Boolean(includeDescendants),
        createdBy: actorOf(actor),
      };
    })
    .filter(Boolean);
}

export function replaceDocumentPermissions(resourceType, resourceId, input = {}, actor = null) {
  assertResource(resourceType, resourceId);
  const includeDescendants = resourceType === 'folder' && Boolean(input.includeDescendants);
  const rules = normalizeRules(input.rules, includeDescendants, actor);
  return runInTransaction(() => {
    rulesFor(resourceType, resourceId).forEach((rule) => remove('docPermissions', rule.id));
    rules.forEach((rule) =>
      insert('docPermissions', {
        ...rule,
        resourceType,
        resourceId,
      })
    );
    return getDocumentPermissionConfig(resourceType, resourceId);
  });
}

export function deleteDocumentPermissions(resourceType, resourceId) {
  rulesFor(resourceType, resourceId).forEach((rule) => remove('docPermissions', rule.id));
  return { ok: true };
}

export function documentPermissionReferenceCount(resourceType, resourceId) {
  return rulesFor(resourceType, resourceId).length;
}
