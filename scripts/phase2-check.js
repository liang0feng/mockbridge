/**
 * 二期核心能力自检：RBAC、文档版本、API 测试用例、脚本日志、AI 上下文。
 *   node scripts/phase2-check.js
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import JSZip from 'jszip';

const PORT = 8898;
const BASE = `http://127.0.0.1:${PORT}/mockbridge`;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mockbridge-phase2-'));
let child = null;
let serverLog = '';

function startServer() {
  child = spawn(process.execPath, ['server/index.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_ENV: 'test',
      MOCKBRIDGE_ENV: 'test',
      MOCKBRIDGE_PORT: String(PORT),
      MOCKBRIDGE_DATA_DIR: tempDir,
      MOCKBRIDGE_AUTH_DISABLED: '1',
      MOCKBRIDGE_BASE_PATH: '/mockbridge',
      MOCKBRIDGE_PUBLIC_BASE_URL: BASE,
      MOCKBRIDGE_SUPER_ADMIN_PHONE: '13800000000',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout.on('data', (data) => {
    serverLog += data.toString();
  });
  child.stderr.on('data', (data) => {
    serverLog += data.toString();
  });
}

async function waitHealth() {
  for (let i = 0; i < 60; i += 1) {
    try {
      const res = await fetch(`${BASE}/health`);
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('临时服务启动超时\n' + serverLog.slice(-2000));
}

async function stopServer() {
  if (!child) return;
  const proc = child;
  child = null;
  await new Promise((resolve) => {
    proc.once('exit', resolve);
    proc.kill();
    setTimeout(resolve, 3000);
  });
}

async function request(pathname, { method = 'GET', body, headers = {}, form = null } = {}) {
  const res = await fetch(BASE + pathname, {
    method,
    headers: form ? headers : { 'content-type': 'application/json', ...headers },
    body: form || (body === undefined ? undefined : JSON.stringify(body)),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  if (!res.ok) {
    const err = new Error(data?.message || `HTTP ${res.status}`);
    err.status = res.status;
    err.data = data;
    throw err;
  }
  return data;
}

try {
  startServer();
  await waitHealth();
  console.log('✓ 二期临时实例已启动');
  const sqliteFile = path.join(tempDir, 'mockbridge.db');
  const jsonFile = path.join(tempDir, 'db.json');
  console.log('✓ SQLite 数据库:', fs.existsSync(sqliteFile), '| 旧 JSON 文件:', fs.existsSync(jsonFile));
  if (!fs.existsSync(sqliteFile)) throw new Error('未创建 SQLite 数据库');
  if (fs.existsSync(jsonFile)) throw new Error('仍在创建 db.json');

  const me = await request('/platform/v1/me');
  console.log('✓ 当前开发身份:', me.id, '| 权限数:', me.permissions.length);
  if (!me.permissions.includes('*')) throw new Error('认证关闭模式应拥有超级管理员权限');

  const doc = await request('/platform/v1/docs', {
    method: 'POST',
    body: { title: '二期自检文档', slug: 'phase2-check', format: 'md', content: '# v1' },
  });
  const v2 = await request(`/platform/v1/docs/${doc.id}/versions`, {
    method: 'POST',
    body: { content: '# v2', note: 'second version' },
  });
  const versions = await request(`/platform/v1/docs/${doc.id}/versions`);
  const contentV1 = await fetch(`${BASE}/platform/v1/docs/${doc.id}/versions/${doc.currentVersion.id}/content`).then((res) => res.text());
  const restored = await request(`/platform/v1/docs/${doc.id}/versions/${doc.currentVersion.id}/restore`, {
    method: 'POST',
    body: {},
  });
  console.log('✓ 文档版本:', doc.currentVersion.versionNo, '->', v2.currentVersion.versionNo, '->', restored.currentVersion.versionNo, '| 版本数:', versions.length);
  if (contentV1 !== '# v1') throw new Error('文档版本内容读取不正确');
  if (versions.length !== 2) throw new Error('文档版本数量不正确');

  const form = new FormData();
  form.append('file', new Blob(['# uploaded'], { type: 'text/markdown' }), 'uploaded.md');
  form.append('title', '上传自检文档');
  const uploaded = await request('/platform/v1/docs/upload', { method: 'POST', form });
  console.log('✓ 文件上传:', uploaded.title, '|', uploaded.format, '| v' + uploaded.currentVersion.versionNo);
  if (uploaded.format !== 'md') throw new Error('文件上传格式识别失败');

  const htmlForm = new FormData();
  htmlForm.append(
    'file',
    new Blob(['<!doctype html><html><body><h1>HTML 自检</h1></body></html>'], { type: 'text/html' }),
    'phase2-check.html'
  );
  htmlForm.append('title', 'HTML 自检文档');
  const htmlDoc = await request('/platform/v1/docs/upload', { method: 'POST', form: htmlForm });
  console.log('✓ HTML 文件:', htmlDoc.title, '|', htmlDoc.format, '|', htmlDoc.editMode);
  if (htmlDoc.format !== 'html' || htmlDoc.editMode !== 'preview-only') {
    throw new Error('HTML 文件未按仅预览格式导入');
  }
  const htmlContent = await fetch(`${BASE}/platform/v1/docs/${htmlDoc.id}/versions/${htmlDoc.currentVersion.id}/content`).then((res) => res.text());
  if (!htmlContent.includes('HTML 自检')) throw new Error('HTML 文件内容读取失败');

  const folder = await request('/platform/v1/doc-folders', {
    method: 'POST',
    body: { name: '二期自检文件夹' },
  });
  const zipTargetFolder = await request('/platform/v1/doc-folders', {
    method: 'POST',
    body: { name: 'ZIP导入自检' },
  });
  const zip = new JSZip();
  zip.file('nested/guide.md', '# ZIP 指南\n\n## 子标题');
  zip.file('nested/pages/demo.html', '<html><body>ZIP HTML</body></html>');
  zip.file('nested/ignored.exe', 'not supported');
  const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
  const zipForm = new FormData();
  zipForm.append('file', new Blob([zipBuffer], { type: 'application/zip' }), 'phase2-docs.zip');
  zipForm.append('folderId', zipTargetFolder.id);
  zipForm.append('preserveFolders', 'true');
  const zipResult = await request('/platform/v1/docs/import-zip', { method: 'POST', form: zipForm });
  console.log('✓ ZIP 导入:', zipResult.imported, '篇 | 跳过:', zipResult.skipped, '| 新建文件夹:', zipResult.foldersCreated);
  if (zipResult.imported !== 2 || zipResult.skipped !== 1 || zipResult.foldersCreated < 2) {
    throw new Error('ZIP 多层目录导入结果不正确');
  }
  const tag = await request('/platform/v1/doc-tags', {
    method: 'POST',
    body: { name: '二期自检', color: '#a33b45' },
  });
  await request('/platform/v1/docs/batch', {
    method: 'PATCH',
    body: {
      docIds: [doc.id, uploaded.id],
      folderId: folder.id,
      tagIds: [tag.id],
      tagMode: 'add',
    },
  });
  const taxonomyDocs = await request('/platform/v1/docs');
  const organized = taxonomyDocs.filter((item) => [doc.id, uploaded.id].includes(item.id));
  console.log('✓ 文档分类:', folder.name, tag.name, '| 文档数:', organized.length);
  if (organized.some((item) => item.folderId !== folder.id || !item.tagIds.includes(tag.id))) {
    throw new Error('文档批量归档或打标签失败');
  }
  await request(`/platform/v1/doc-tags/${tag.id}`, { method: 'DELETE' });
  const afterTagDelete = await request(`/platform/v1/docs/${doc.id}`);
  if (afterTagDelete.tagIds.includes(tag.id)) throw new Error('删除标签后文档未同步解绑');

  const folderPermission = await request(`/platform/v1/doc-permissions/folder/${folder.id}`, {
    method: 'PUT',
    body: {
      includeDescendants: true,
      rules: [{ subjectType: 'role', subjectId: 'role_doc_manager', permission: 'write' }],
    },
  });
  console.log('✓ 文件夹权限:', folderPermission.rules.length, '| 包含下级:', folderPermission.includeDescendants);
  if (!folderPermission.includeDescendants || folderPermission.rules.length !== 1) {
    throw new Error('文件夹权限配置失败');
  }
  const documentPermission = await request(`/platform/v1/doc-permissions/document/${doc.id}`, {
    method: 'PUT',
    body: {
      rules: [{ subjectType: 'role', subjectId: 'role_developer', permission: 'read' }],
    },
  });
  console.log('✓ 单文档权限:', documentPermission.rules.length);
  if (documentPermission.rules.length !== 1) throw new Error('单文档权限配置失败');

  await request(`/platform/v1/doc-folders/${folder.id}`, {
    method: 'PUT',
    body: { name: folder.name, parentId: null, disabled: true },
  });
  let disabledBlocked = false;
  try {
    await request('/platform/v1/docs', {
      method: 'POST',
      body: { title: '停用目录自检', folderId: folder.id, content: '# blocked' },
    });
  } catch (err) {
    disabledBlocked = err.status === 409 && err.data?.code === 'DOC_FOLDER_DISABLED';
  }
  if (!disabledBlocked) throw new Error('停用文件夹仍允许新建文档');
  await request(`/platform/v1/doc-folders/${folder.id}`, {
    method: 'PUT',
    body: { name: folder.name, parentId: null, disabled: false },
  });

  let referencedBlocked = false;
  try {
    await request(`/platform/v1/doc-folders/${folder.id}`, { method: 'DELETE' });
  } catch (err) {
    referencedBlocked = err.status === 409 && err.data?.code === 'DOC_FOLDER_REFERENCED';
  }
  if (!referencedBlocked) throw new Error('被文档引用的文件夹未阻止删除');

  await request('/platform/v1/docs/batch', {
    method: 'PATCH',
    body: { docIds: [doc.id, uploaded.id], folderId: null },
  });
  let permissionBlocked = false;
  try {
    await request(`/platform/v1/doc-folders/${folder.id}`, { method: 'DELETE' });
  } catch (err) {
    permissionBlocked = err.status === 409 && err.data?.code === 'DOC_FOLDER_REFERENCED';
  }
  if (!permissionBlocked) throw new Error('存在权限规则的文件夹未阻止删除');
  await request(`/platform/v1/doc-permissions/folder/${folder.id}`, {
    method: 'PUT',
    body: { includeDescendants: false, rules: [] },
  });
  await request(`/platform/v1/doc-folders/${folder.id}`, { method: 'DELETE' });
  const afterFolderDelete = await request(`/platform/v1/docs/${doc.id}`);
  if (afterFolderDelete.folderId) throw new Error('删除文件夹后文档未回到未归档');

  const example = await request('/platform/v1/apis/api_users/examples', {
    method: 'POST',
    body: {
      name: '一期用户第一页',
      isDefault: true,
      request: {
        query: { __page: 1, __size: 2 },
        headers: { 'x-api-key': 'demo-key-123', Authorization: 'Bearer secret' },
      },
      response: { status: 200, body: { code: 0 } },
    },
  });
  const run = await request(`/platform/v1/apis/api_users/examples/${example.id}/run`, {
    method: 'POST',
    body: {},
  });
  console.log('✓ API 测试用例:', example.id, '| 执行状态:', run.result.status, '| 占位头:', example.request.headers['x-api-key']);
  if (!String(example.id).startsWith('exm_')) throw new Error('测试用例 ID 前缀不正确');
  if (example.request.headers['x-api-key'] !== '<YOUR_API_KEY>') throw new Error('敏感请求头未替换为占位符');
  if (run.result.status !== 200) throw new Error('测试用例执行失败');

  await request('/gw/device-health?deviceNo=DEV-PHASE2');
  await new Promise((resolve) => setTimeout(resolve, 250));
  const scriptLogs = await request('/platform/v1/logs?kind=script&limit=10');
  const gatewayLogs = await request('/platform/v1/logs?kind=api&entry=gateway&limit=10');
  console.log('✓ 脚本日志:', scriptLogs.length, '| 网关执行日志:', gatewayLogs.length);
  if (!scriptLogs.length) throw new Error('脚本 log() 未写入统一日志');
  if (!gatewayLogs.length) throw new Error('统一执行日志未记录 gateway 入口');

  const skills = await request('/platform/v1/skills');
  const skill = skills.find((item) => item.key === 'script-api');
  const mockSkill = skills.find((item) => item.key === 'mock-api');
  const mockSkillDetail = await request(`/platform/v1/skills/${mockSkill.id}`);
  if (!String(mockSkillDetail.activeContent || '').includes('接口生成统一规范')) {
    throw new Error('预置技能未包含统一接口生成规范');
  }
  const session = await request('/platform/v1/studio/sessions', {
    method: 'POST',
    body: { skillId: skill.id, title: 'AI 上下文自检' },
  });
  const updated = await request(`/platform/v1/studio/sessions/${session.id}/messages`, {
    method: 'POST',
    body: {
      content: '生成一个带参数校验和错误处理的脚本 API',
      contextDocIds: [doc.id],
    },
  });
  const assistant = [...updated.messages].reverse().find((item) => item.role === 'assistant');
  console.log('✓ AI 上下文文档:', assistant.context?.docs?.map((item) => item.title).join(', '));
  if (!assistant.context?.docs?.some((item) => item.id === doc.id)) {
    throw new Error('AI 会话未记录选中的文档上下文');
  }

  const deleteResult = await request('/platform/v1/docs/batch-delete', {
    method: 'POST',
    body: { docIds: [htmlDoc.id] },
  });
  const remainingDocs = await request('/platform/v1/docs');
  console.log('✓ 批量删除:', deleteResult.deleted, '篇 | 剩余文档:', remainingDocs.length);
  if (deleteResult.deleted !== 1 || remainingDocs.some((item) => item.id === htmlDoc.id)) {
    throw new Error('超级管理员批量删除文档失败');
  }

  console.log('✓ 二期核心能力自检通过');
} catch (err) {
  console.error('✗ 二期自检失败:', err.message);
  console.error(serverLog.slice(-3000));
  process.exitCode = 1;
} finally {
  await stopServer();
  try {
    fs.rmSync(tempDir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
