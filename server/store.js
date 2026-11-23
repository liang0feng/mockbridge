import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { nanoid } from 'nanoid';
import { seedData } from './seed.js';
import { createDefaultSkills } from './skill-defaults.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.MOCKBRIDGE_DATA_DIR
  ? path.resolve(process.env.MOCKBRIDGE_DATA_DIR)
  : path.join(__dirname, 'data');
const DB_FILE = path.join(DATA_DIR, 'db.json');

const COLLECTIONS = ['apis', 'connectors', 'authPlugins', 'mcpServers', 'docs', 'skills', 'sessions', 'logs'];

let db = null;

function clampNumber(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizeSettings(settings = {}) {
  const s = settings || {};
  const llm = s.llm || {};
  const agent = s.agent || {};
  const logs = s.logs || {};
  return {
    ...s,
    siteName: s.siteName || 'MockBridge',
    llm: {
      protocol:
        llm.protocol === 'anthropic'
          ? 'anthropic'
          : llm.protocol === 'openai'
            ? 'openai'
            : /anthropic/i.test(llm.baseUrl || '')
              ? 'anthropic'
              : 'openai',
      baseUrl: llm.baseUrl || '',
      model: llm.model || '',
      apiKey: llm.apiKey || '',
      maxTokens: Number(llm.maxTokens) || 2048,
      temperature: Number.isFinite(Number(llm.temperature)) ? Number(llm.temperature) : 0.4,
      apiVersion: llm.apiVersion || '2023-06-01',
    },
    agent: {
      maxSteps: clampNumber(agent.maxSteps, 1, 20, 10),
      maxToolCallsPerStep: clampNumber(agent.maxToolCallsPerStep, 1, 10, 5),
      historyLimit: clampNumber(agent.historyLimit, 4, 30, 12),
      timeoutMs: clampNumber(agent.timeoutMs, 30000, 300000, 120000),
    },
    logs: {
      retention: clampNumber(logs.retention, 100, 5000, 1000),
    },
  };
}

function migrateBuiltinSkills(database) {
  const defaults = createDefaultSkills();
  const now = new Date().toISOString();
  let changed = false;

  for (const def of defaults) {
    if (!database.skills.some((s) => s.key === def.key)) {
      database.skills.push(JSON.parse(JSON.stringify(def)));
      changed = true;
    }
  }

  for (const def of defaults) {
    const skill = database.skills.find((s) => s.key === def.key && s.builtin);
    if (!skill || !Array.isArray(skill.versions) || !skill.versions.length) continue;
    const nextContent = def.versions[0].content;
    if (skill.versions.some((v) => v.content === nextContent)) continue;

    const active =
      skill.versions.find((v) => v.version === skill.activeVersion) ||
      skill.versions[skill.versions.length - 1];
    if (!active || active.builtin !== true) continue;

    const latest =
      Math.max(skill.latestVersion || 0, ...skill.versions.map((v) => Number(v.version) || 0)) + 1;
    skill.versions.push({
      version: latest,
      content: nextContent,
      note: '内置技能更新为最新版本',
      builtin: true,
      preset: true,
      createdBy: 'MockBridge',
      createdAt: now,
    });
    skill.latestVersion = latest;
    skill.activeVersion = latest;
    skill.updatedAt = now;
    changed = true;
  }

  if (changed) persist();
}

function load() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(DB_FILE)) {
    try {
      db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      for (const c of COLLECTIONS) if (!Array.isArray(db[c])) db[c] = [];
      db.settings = normalizeSettings(db.settings);
      if (!db.skills.length) {
        db.skills = createDefaultSkills();
        persist();
      }
      migrateBuiltinSkills(db);
      return;
    } catch (err) {
      console.error('[store] db.json 解析失败，使用种子数据:', err.message);
    }
  }
  db = seedData();
  db.settings = normalizeSettings(db.settings);
  migrateBuiltinSkills(db);
  persist();
}

export function persist() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

export function getDb() {
  if (!db) load();
  return db;
}

export function all(name) {
  return getDb()[name] || [];
}

export function find(name, id) {
  return all(name).find((x) => x.id === id) || null;
}

export function insert(name, doc) {
  const now = new Date().toISOString();
  const item = { id: doc.id || uid(name.slice(0, 3)), createdAt: now, updatedAt: now, ...doc };
  getDb()[name].unshift(item);
  persist();
  return item;
}

export function update(name, id, patch) {
  const list = all(name);
  const idx = list.findIndex((x) => x.id === id);
  if (idx < 0) return null;
  const clean = Object.fromEntries(Object.entries(patch || {}).filter(([, v]) => v !== undefined));
  list[idx] = { ...list[idx], ...clean, id, updatedAt: new Date().toISOString() };
  persist();
  return list[idx];
}

export function remove(name, id) {
  const list = all(name);
  const idx = list.findIndex((x) => x.id === id);
  if (idx < 0) return false;
  list.splice(idx, 1);
  persist();
  return true;
}

export function uid(prefix = 'id') {
  return prefix + '_' + nanoid(8);
}

export function getSettings() {
  return getDb().settings;
}

export function setSettings(patch) {
  db.settings = { ...db.settings, ...patch };
  persist();
  return db.settings;
}

export function addLog(entry) {
  const database = getDb();
  const logs = database.logs;
  const retention = clampNumber(database.settings?.logs?.retention, 100, 5000, 1000);
  logs.unshift({ id: uid('log'), at: new Date().toISOString(), ...entry });
  if (logs.length > retention) logs.length = retention;
  persist();
}

export function resetDb() {
  db = seedData();
  db.settings = normalizeSettings(db.settings);
  persist();
}