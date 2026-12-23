import { all, find, insert, update, addLog, uid } from '../../store.js';
import { ALL_PERMISSIONS, PERMISSION_CATALOG } from './permissions.js';
import { getPhase2Config, normalizePhone } from '../../base/config/phase2-config.js';

function findRole(roleIdOrKey) {
  return all('roles').find((role) => role.id === roleIdOrKey || role.key === roleIdOrKey) || null;
}

function unique(values) {
  return [...new Set((Array.isArray(values) ? values : []).filter(Boolean))];
}

export function resolveRoleIds(roleIds = []) {
  return unique(roleIds)
    .map((idOrKey) => findRole(idOrKey))
    .filter((role) => role && role.status !== 'disabled')
    .map((role) => role.id);
}

export function accessForUser(user) {
  const roles = resolveRoleIds(user?.roleIds || [])
    .map((id) => findRole(id))
    .filter(Boolean);
  const permissions = new Set();
  for (const role of roles) {
    if ((role.permissions || []).includes('*')) {
      ALL_PERMISSIONS.forEach((permission) => permissions.add(permission));
      permissions.add('*');
      continue;
    }
    for (const permission of role.permissions || []) {
      if (PERMISSION_CATALOG.some((item) => item.key === permission)) permissions.add(permission);
    }
  }
  return {
    roles: roles.map((role) => ({ id: role.id, key: role.key, name: role.name })),
    permissions: [...permissions],
  };
}

export function decorateUser(user) {
  if (!user) return null;
  const access = accessForUser(user);
  return {
    ...user,
    roles: access.roles,
    permissions: access.permissions,
  };
}

function profileValue(userInfo, ...keys) {
  for (const key of keys) {
    const value = userInfo?.[key];
    if (value !== undefined && value !== null && String(value).trim()) return String(value).trim();
  }
  return '';
}

export function provisionUserFromUserInfo(userInfo = {}, tokenData = {}) {
  const subject = String(userInfo.sub || '').trim();
  if (!subject) throw new Error('OAuth userinfo 缺少 sub');

  const provider = 'lingee';
  const now = new Date().toISOString();
  const existing = all('users').find(
    (user) => user.provider === provider && user.subject === subject
  );
  const phone = normalizePhone(
    profileValue(userInfo, 'phone') ||
      profileValue(userInfo, 'phone_number') ||
      profileValue(userInfo, 'mobile') ||
      profileValue(userInfo, 'mobile_phone') ||
      profileValue(tokenData, 'phone')
  );
  const username = profileValue(userInfo, 'username');
  const displayName = profileValue(userInfo, 'display_name', 'displayName');
  const tenantId = profileValue(userInfo, 'tenant_id', 'tenantId') || profileValue(tokenData, 'tenant_id');
  const email = profileValue(userInfo, 'email');
  const avatar = profileValue(userInfo, 'avatar', 'avatar_url');
  const config = getPhase2Config();
  const defaultRole =
    findRole(config.defaultUserRole) ||
    findRole('viewer') ||
    null;

  let roleIds = existing
    ? resolveRoleIds(existing.roleIds || [])
    : defaultRole
      ? [defaultRole.id]
      : [];

  const matchedSuperAdmin = phone && config.superAdminPhones.includes(phone);
  const superAdminRole = findRole('super-admin') || findRole('role_super_admin');
  if (matchedSuperAdmin && superAdminRole && !roleIds.includes(superAdminRole.id)) {
    roleIds = [...roleIds, superAdminRole.id];
  }
  if (!roleIds.length) {
    const fallback = findRole('viewer') || defaultRole;
    if (fallback) roleIds = [fallback.id];
  }

  const patch = {
    provider,
    subject,
    username: username || existing?.username || '',
    displayName: displayName || existing?.displayName || '',
    phone: phone || existing?.phone || '',
    phoneSource: 'oauth',
    email: email || existing?.email || '',
    avatar: avatar || existing?.avatar || '',
    tenantId: tenantId || existing?.tenantId || '',
    status: existing?.status || 'active',
    roleIds,
    lastLoginAt: now,
    profileSyncedAt: now,
  };

  let user;
  if (existing) {
    user = update('users', existing.id, patch);
  } else {
    user = insert('users', {
      id: uid('usr'),
      ...patch,
      createdAt: now,
    });
  }

  if (!phone && config.superAdminPhones.length) {
    addLog({
      kind: 'audit',
      level: 'warn',
      source: 'oauth',
      subject,
      status: 200,
      message: 'OAuth userinfo 未返回手机号，无法参与超级管理员匹配',
      note: 'USER_PHONE_MISSING',
    });
  }

  return { ...user, sub: subject };
}

export function currentUserAccess(user) {
  if (!user) return { roles: [], permissions: [] };
  if (user.id === 'local-dev-user') {
    return {
      roles: [{ id: 'role_super_admin', key: 'super-admin', name: '超级管理员' }],
      permissions: ['*', ...ALL_PERMISSIONS],
    };
  }
  const latest = find('users', user.id) || user;
  if (latest.status === 'disabled') return { roles: [], permissions: [] };
  return accessForUser(latest);
}

export function isUserDisabled(user) {
  if (!user || user.id === 'local-dev-user') return false;
  const latest = find('users', user.id);
  return latest?.status === 'disabled';
}

function pathPermission(req) {
  const method = String(req.method || 'GET').toUpperCase();
  const path = String(req.path || '/');
  const read = ['GET', 'HEAD', 'OPTIONS'].includes(method);

  if (path === '/me') return null;
  if (path === '/permissions') return 'role:read';
  if (path === '/' || path === '/meta' || path === '/spec' || path === '/stats') {
    return 'overview:read';
  }
  if (path.startsWith('/users')) return read ? 'user:read' : 'user:write';
  if (path.startsWith('/roles')) return read ? 'role:read' : 'role:write';
  if (path.startsWith('/apis')) {
    if (/\/execute$/.test(path)) return 'api:debug';
    if (/\/examples/.test(path)) return read ? 'api:read' : 'api:example:write';
    return read ? 'api:read' : 'api:write';
  }
  if (path.startsWith('/connectors')) return read ? 'connector:read' : 'connector:write';
  if (path.startsWith('/auth-plugins')) return read ? 'auth-plugin:read' : 'auth-plugin:write';
  if (path.startsWith('/mcp-servers')) return read ? 'mcp-server:read' : 'mcp-server:write';
  if (
    path.startsWith('/doc-folders') ||
    path.startsWith('/doc-tags') ||
    path.startsWith('/doc-permissions')
  ) {
    return read ? 'doc:read' : 'doc:write';
  }
  if (path.startsWith('/docs')) {
    if (/\/versions/.test(path) && method === 'DELETE') return 'doc:version:delete';
    if (/\/(publish|unpublish)$/.test(path)) return 'doc:publish';
    return read ? 'doc:read' : 'doc:write';
  }
  if (path.startsWith('/logs') || path.startsWith('/traces')) {
    if (method === 'DELETE') return 'log:delete';
    if (path.includes('/audit')) return 'audit:read';
    return 'log:read';
  }
  if (path.startsWith('/skills')) return read ? 'skill:read' : 'skill:write';
  if (path.startsWith('/studio')) return read ? 'session:read' : 'session:write';
  if (path.startsWith('/ai')) return 'ai:generate';
  if (path.startsWith('/scripts')) return 'api:write';
  if (path.startsWith('/utils')) return 'api:debug';
  if (path === '/reset-demo') return 'setting:write';
  if (path.startsWith('/settings')) return read ? 'setting:read' : 'setting:write';
  return read ? 'overview:read' : 'setting:write';
}

export function requirePermission(code) {
  return (req, res, next) => {
    if (req.internalAuth || req.authSession?.authDisabled) return next();
    const access = currentUserAccess(req.authSession?.user);
    if (access.permissions.includes('*') || access.permissions.includes(code)) return next();
    return res.status(403).json({
      code: 'FORBIDDEN',
      message: '当前用户没有执行该操作的权限',
      requiredPermission: code,
    });
  };
}

export function permissionMiddleware() {
  return (req, res, next) => {
    const code = pathPermission(req);
    if (!code) return next();
    return requirePermission(code)(req, res, next);
  };
}
