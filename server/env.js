import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let loadedInfo = null;

function parseEnv(content) {
  const values = {};
  for (const rawLine of String(content || '').split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice(7).trim();

    const separator = line.indexOf('=');
    if (separator <= 0) continue;
    const key = line.slice(0, separator).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;

    let value = line.slice(separator + 1).trim();
    if (value.startsWith('"') && value.endsWith('"')) {
      value = value
        .slice(1, -1)
        .replace(/\\n/g, '\n')
        .replace(/\\r/g, '\r')
        .replace(/\\t/g, '\t')
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, '\\');
    } else if (value.startsWith("'") && value.endsWith("'")) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '').trim();
    }
    values[key] = value;
  }
  return values;
}

function normalizeMode(mode) {
  return String(mode || process.env.MOCKBRIDGE_ENV || process.env.NODE_ENV || 'development')
    .trim()
    .toLowerCase();
}

export function loadProjectEnv(options = {}) {
  if (loadedInfo && !options.force) return loadedInfo;

  const root = path.resolve(options.root || PROJECT_ROOT);
  const mode = normalizeMode(options.mode);
  const existingKeys = new Set(Object.keys(process.env));
  const fileNames = ['.env', '.env.local', `.env.${mode}`, `.env.${mode}.local`];
  const files = [];
  const merged = {};

  for (const fileName of fileNames) {
    const filePath = path.join(root, fileName);
    if (!fs.existsSync(filePath)) continue;
    try {
      const values = parseEnv(fs.readFileSync(filePath, 'utf8'));
      Object.assign(merged, values);
      files.push(filePath);
    } catch (err) {
      console.warn(`[env] 无法读取 ${fileName}: ${err.message}`);
    }
  }

  const applied = [];
  for (const [key, value] of Object.entries(merged)) {
    if (existingKeys.has(key)) continue;
    process.env[key] = value;
    applied.push(key);
  }

  loadedInfo = {
    mode,
    root,
    files,
    applied,
  };
  return loadedInfo;
}

export function getProjectEnvInfo() {
  return loadedInfo || loadProjectEnv();
}
