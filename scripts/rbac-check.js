/**
 * RBAC 自检：默认角色、OAuth userinfo 字段同步、超级管理员手机号匹配。
 *   node scripts/rbac-check.js
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockbridge-rbac-'));
process.env.MOCKBRIDGE_ENV = 'test';
process.env.NODE_ENV = 'test';
process.env.MOCKBRIDGE_DATA_DIR = tempDir;
process.env.MOCKBRIDGE_SUPER_ADMIN_PHONE = '13800000000,13900000000';
process.env.MOCKBRIDGE_DEFAULT_USER_ROLE = 'viewer';

try {
  await import('../server/env-bootstrap.js');
  const { provisionUserFromUserInfo, currentUserAccess } = await import('../server/rbac.js');

  const admin = provisionUserFromUserInfo(
    {
      sub: 'rbac-admin',
      phone: '138-0000-0000',
      username: 'admin',
      display_name: '超级管理员',
      tenant_id: 'tenant-a',
    },
    {}
  );
  const adminAccess = currentUserAccess(admin);
  console.log('✓ 超级管理员:', admin.username, admin.phone, adminAccess.permissions.includes('*'));
  if (!adminAccess.permissions.includes('*')) throw new Error('手机号匹配用户未获得超级管理员权限');
  if (admin.phone !== '13800000000' || admin.displayName !== '超级管理员') {
    throw new Error('userinfo 字段同步不正确');
  }

  const viewer = provisionUserFromUserInfo(
    {
      sub: 'rbac-viewer',
      phone: '13700000000',
      username: 'viewer',
      display_name: '只读用户',
    },
    {}
  );
  const viewerAccess = currentUserAccess(viewer);
  console.log('✓ 默认用户:', viewer.username, viewerAccess.roles.map((role) => role.key).join(','));
  if (viewerAccess.permissions.includes('*')) throw new Error('普通用户不应获得超级管理员权限');
  if (!viewerAccess.permissions.includes('api:read')) throw new Error('默认角色缺少只读权限');
  if (viewerAccess.permissions.includes('api:write')) throw new Error('默认角色不应拥有写权限');

  console.log('✓ RBAC 自检通过');
} catch (err) {
  console.error('✗ RBAC 自检失败:', err.message);
  process.exitCode = 1;
} finally {
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
