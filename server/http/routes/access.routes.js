import express from 'express';
import { all, find, insert, update, remove, addLog } from '../../store.js';
import { asyncRoute } from '../../common/http.js';
import { badRequest, conflict, notFound } from '../../common/errors.js';
import { ALL_PERMISSIONS, PERMISSION_CATALOG } from '../../platform/security/permissions.js';
import { decorateUser } from '../../platform/user/index.js';
import { resolveRoleIds } from '../../platform/role/index.js';

function resolvePermissionsInput(input) {
  if (!Array.isArray(input)) return [];
  const valid = new Set(ALL_PERMISSIONS);
  return [...new Set(input.map(String).filter((item) => valid.has(item)))];
}

export function createAccessRouter() {
  const r = express.Router();

  r.get('/me', asyncRoute((req, res) => {
    if (req.internalAuth) return res.json({ subject: 'internal:platform', internal: true });
    res.json(decorateUser(req.authSession?.user) || { subject: null, roles: [], permissions: [] });
  }));

  r.get('/permissions', asyncRoute((req, res) => {
    res.json(PERMISSION_CATALOG);
  }));

  r.get('/users', asyncRoute((req, res) => {
    const keyword = String(req.query.q || '').trim().toLowerCase();
    const status = String(req.query.status || '').trim();
    res.json(all('users')
      .filter((user) => {
        if (status && user.status !== status) return false;
        if (!keyword) return true;
        return [user.displayName, user.username, user.phone, user.email]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(keyword));
      })
      .map(decorateUser));
  }));

  r.get('/users/:id', asyncRoute((req, res) => {
    const user = find('users', req.params.id);
    if (!user) throw notFound('用户不存在');
    res.json(decorateUser(user));
  }));

  r.patch('/users/:id', asyncRoute((req, res) => {
    const user = find('users', req.params.id);
    if (!user) throw notFound('用户不存在');
    const nextStatus = req.body.status !== undefined
      ? (req.body.status === 'disabled' ? 'disabled' : 'active')
      : user.status;
    const roleIds = req.body.roleIds !== undefined
      ? resolveRoleIds(req.body.roleIds)
      : user.roleIds || [];
    if (!roleIds.length) throw badRequest('用户至少需要一个有效角色');

    const superRole = all('roles').find((role) => role.key === 'super-admin');
    const removingLastSuper =
      superRole &&
      (user.roleIds || []).includes(superRole.id) &&
      (!roleIds.includes(superRole.id) || nextStatus === 'disabled');
    if (removingLastSuper) {
      const otherSuperAdmins = all('users').filter(
        (item) => item.id !== user.id &&
          item.status !== 'disabled' &&
          (item.roleIds || []).includes(superRole.id)
      );
      if (!otherSuperAdmins.length) throw conflict('不能停用或移除最后一个超级管理员');
    }

    const updated = update('users', user.id, { status: nextStatus, roleIds });
    addLog({
      kind: 'audit',
      traceId: req.traceId,
      subject: req.authSubject || null,
      status: 200,
      message: `更新用户 ${user.displayName || user.username || user.id}`,
      request: { userId: user.id, status: nextStatus, roleIds },
    });
    res.json(decorateUser(updated));
  }));

  r.get('/roles', asyncRoute((req, res) => {
    res.json(all('roles').map((role) => ({
      ...role,
      userCount: all('users').filter((user) => (user.roleIds || []).includes(role.id)).length,
      permissionCount: role.permissions?.includes('*')
        ? ALL_PERMISSIONS.length
        : (role.permissions || []).length,
    })));
  }));

  r.post('/roles', asyncRoute((req, res) => {
    const name = String(req.body.name || '').trim();
    const key = String(req.body.key || '').trim().toLowerCase();
    if (!name) throw badRequest('角色名称不能为空');
    if (!/^[a-z0-9][a-z0-9-_]{1,40}$/.test(key)) {
      throw badRequest('角色标识仅支持小写字母、数字、- 和 _');
    }
    if (all('roles').some((role) => role.key === key)) throw conflict('角色标识已存在');
    res.json(insert('roles', {
      key,
      name,
      description: String(req.body.description || ''),
      permissions: resolvePermissionsInput(req.body.permissions),
      system: false,
      status: 'active',
    }));
  }));

  r.put('/roles/:id', asyncRoute((req, res) => {
    const role = find('roles', req.params.id);
    if (!role) throw notFound('角色不存在');
    if (role.key === 'super-admin') throw conflict('超级管理员角色不可修改');
    const name = req.body.name !== undefined ? String(req.body.name).trim() : role.name;
    if (!name) throw badRequest('角色名称不能为空');
    const updated = update('roles', role.id, {
      name,
      description: req.body.description !== undefined ? String(req.body.description) : role.description,
      permissions: req.body.permissions !== undefined
        ? resolvePermissionsInput(req.body.permissions)
        : role.permissions,
      status: req.body.status === 'disabled' ? 'disabled' : 'active',
    });
    addLog({
      kind: 'audit',
      traceId: req.traceId,
      subject: req.authSubject || null,
      status: 200,
      message: `更新角色 ${role.name}`,
      request: { roleId: role.id, permissions: updated.permissions },
    });
    res.json(updated);
  }));

  r.delete('/roles/:id', asyncRoute((req, res) => {
    const role = find('roles', req.params.id);
    if (!role) throw notFound('角色不存在');
    if (role.system || role.key === 'super-admin') throw conflict('系统角色不可删除');
    const used = all('users').filter((user) => (user.roleIds || []).includes(role.id));
    if (used.length) throw conflict(`角色仍被 ${used.length} 个用户使用`);
    remove('roles', role.id);
    res.json({ ok: true });
  }));

  return r;
}
