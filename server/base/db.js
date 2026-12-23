import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import Database from 'better-sqlite3';
import { createId } from './id.js';
import { nowIso } from './time.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const DATA_DIR = process.env.MOCKBRIDGE_DATA_DIR
  ? path.resolve(process.env.MOCKBRIDGE_DATA_DIR)
  : path.resolve(__dirname, '..', 'data');
export const DB_FILE = path.join(DATA_DIR, 'mockbridge.db');

export const COLLECTION_TABLES = {
  apis: 'apis',
  connectors: 'connectors',
  authPlugins: 'auth_plugins',
  mcpServers: 'mcp_servers',
  docs: 'docs',
  docVersions: 'doc_versions',
  docFolders: 'doc_folders',
  docTags: 'doc_tags',
  docPermissions: 'doc_permissions',
  users: 'users',
  roles: 'roles',
  skills: 'skills',
  sessions: 'sessions',
  apiExamples: 'api_examples',
  logs: 'logs',
};

let connection = null;

function tableOf(collection) {
  const table = COLLECTION_TABLES[collection];
  if (!table) throw new Error(`未知数据集合: ${collection}`);
  return table;
}

function ensureSchema(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA synchronous = NORMAL;
  `);
  for (const table of Object.values(COLLECTION_TABLES)) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS ${table} (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_${table}_created_at ON ${table}(created_at DESC);
    `);
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
}

export function getConnection() {
  if (connection) return connection;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  connection = new Database(DB_FILE);
  ensureSchema(connection);
  return connection;
}

function decode(row) {
  if (!row) return null;
  try {
    return JSON.parse(row.payload);
  } catch {
    return null;
  }
}

export function all(collection) {
  const table = tableOf(collection);
  return getConnection()
    .prepare(`SELECT payload FROM ${table} ORDER BY created_at DESC, rowid DESC`)
    .all()
    .map(decode)
    .filter(Boolean);
}

export function find(collection, id) {
  const table = tableOf(collection);
  return decode(
    getConnection()
      .prepare(`SELECT payload FROM ${table} WHERE id = ?`)
      .get(String(id || ''))
  );
}

export function insert(collection, doc = {}) {
  const table = tableOf(collection);
  const now = nowIso();
  const item = {
    ...doc,
    id: doc.id || createId(collection.slice(0, 3)),
    createdAt: doc.createdAt || now,
    updatedAt: now,
  };
  getConnection()
    .prepare(`
      INSERT INTO ${table}(id, payload, created_at, updated_at)
      VALUES (?, ?, ?, ?)
    `)
    .run(item.id, JSON.stringify(item), item.createdAt, item.updatedAt);
  return item;
}

export function update(collection, id, patch = {}) {
  const table = tableOf(collection);
  const current = find(collection, id);
  if (!current) return null;
  const clean = Object.fromEntries(
    Object.entries(patch || {}).filter(([, value]) => value !== undefined)
  );
  const now = nowIso();
  const next = { ...current, ...clean, id: current.id, updatedAt: now };
  getConnection()
    .prepare(`
      UPDATE ${table}
      SET payload = ?, updated_at = ?
      WHERE id = ?
    `)
    .run(JSON.stringify(next), now, current.id);
  return next;
}

export function remove(collection, id) {
  const table = tableOf(collection);
  return getConnection()
    .prepare(`DELETE FROM ${table} WHERE id = ?`)
    .run(String(id || '')).changes > 0;
}

export function count(collection) {
  const table = tableOf(collection);
  return getConnection().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
}

export function clearCollection(collection) {
  const table = tableOf(collection);
  getConnection().prepare(`DELETE FROM ${table}`).run();
}

export function trimCollection(collection, limit) {
  const table = tableOf(collection);
  const max = Math.max(0, Number(limit) || 0);
  getConnection()
    .prepare(`
      DELETE FROM ${table}
      WHERE rowid NOT IN (
        SELECT rowid FROM ${table}
        ORDER BY created_at DESC, rowid DESC
        LIMIT ?
      )
    `)
    .run(max);
}

export function transaction(fn) {
  return getConnection().transaction(fn)();
}

export function getSetting(key, fallback = null) {
  const row = getConnection()
    .prepare('SELECT value FROM settings WHERE key = ?')
    .get(String(key));
  if (!row) return fallback;
  try {
    return JSON.parse(row.value);
  } catch {
    return fallback;
  }
}

export function setSetting(key, value) {
  getConnection()
    .prepare(`
      INSERT INTO settings(key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `)
    .run(String(key), JSON.stringify(value), nowIso());
  return value;
}

export function clearSettings() {
  getConnection().prepare('DELETE FROM settings').run();
}

export function closeConnection() {
  if (!connection) return;
  connection.close();
  connection = null;
}
