/**
 * 把 Vditor 的静态资源复制到 public/vditor/dist，
 * 使编辑器从本地路径 /vditor 加载 lute、mermaid、highlight 等资源（不依赖 CDN）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const src = path.join(root, 'node_modules', 'vditor', 'dist');
const dest = path.join(root, 'public', 'vditor', 'dist');

if (!fs.existsSync(src)) {
  console.warn('[vditor] node_modules/vditor 不存在，跳过分发资源复制');
  process.exit(0);
}

if (fs.existsSync(dest)) {
  console.log('[vditor] 本地资源已存在:', path.relative(root, dest));
  process.exit(0);
}

fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.cpSync(src, dest, { recursive: true });
console.log('[vditor] 已复制静态资源到', path.relative(root, dest));