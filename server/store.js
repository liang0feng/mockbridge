/**
 * 兼容门面：业务代码继续使用 all/find/insert/update/remove，
 * 底层已切换为 SQLite。新模块优先使用 repository，不再直接依赖该门面。
 */
import {
  DATA_DIR,
  DB_FILE,
  all as sqliteAll,
  find as sqliteFind,
  insert as sqliteInsert,
  update as sqliteUpdate,
  remove as sqliteRemove,
  count,
  clearCollection,
  trimCollection,
  transaction,
  getSetting,
  setSetting,
  clearSettings,
} from './base/db.js';
import { createId } from './base/id.js';
import { nowIso } from './base/time.js';
import { seedData } from './seed.js';
import { createDefaultSkills } from './skill-defaults.js';
import { createDefaultRoles } from './platform/security/permissions.js';
import { PLATFORM_MODULE_PRESETS } from './platform-spec.js';

export { DATA_DIR, DB_FILE };

const COLLECTIONS = [
  'apis',
  'connectors',
  'authPlugins',
  'mcpServers',
  'docs',
  'docVersions',
  'docFolders',
  'docTags',
  'docPermissions',
  'users',
  'roles',
  'skills',
  'sessions',
  'apiExamples',
  'logs',
];

let initialized = false;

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
      maxTokens: clampNumber(llm.maxTokens, 64, 1000000, 2048),
      temperature: Number.isFinite(Number(llm.temperature)) ? Number(llm.temperature) : 0.4,
      apiVersion: llm.apiVersion || '2023-06-01',
    },
    agent: {
      maxSteps: clampNumber(agent.maxSteps, 1, 100, 10),
      maxToolCallsPerStep: clampNumber(agent.maxToolCallsPerStep, 1, 50, 5),
      historyLimit: clampNumber(agent.historyLimit, 4, 100, 12),
      timeoutMs: clampNumber(agent.timeoutMs, 30000, 1800000, 120000),
    },
    logs: {
      retention: clampNumber(logs.retention, 100, 5000, 1000),
    },
  };
}

function insertSeed(seed) {
  for (const collection of COLLECTIONS) {
    for (const item of seed[collection] || []) sqliteInsert(collection, item);
  }
  setSetting('settings', normalizeSettings(seed.settings));
}

function repairDefaults() {
  if (!count('roles')) {
    createDefaultRoles().forEach((role) => sqliteInsert('roles', role));
  }
  if (!count('skills')) {
    createDefaultSkills().forEach((skill) => sqliteInsert('skills', skill));
  }
}

function repairPlatformMcpServers() {
  const now = nowIso();
  const existing = sqliteAll('mcpServers');
  for (const preset of PLATFORM_MODULE_PRESETS) {
    if (existing.some((server) => server.id === preset.id || server.slug === preset.slug)) continue;
    sqliteInsert('mcpServers', {
      ...preset,
      createdAt: now,
      updatedAt: now,
    });
  }
}

function migrateBuiltinSkills() {
  const defaults = createDefaultSkills();
  const now = nowIso();
  for (const def of defaults) {
    const existing = sqliteAll('skills').find((skill) => skill.key === def.key);
    if (!existing) {
      sqliteInsert('skills', def);
      continue;
    }
    if (!existing.builtin || !Array.isArray(existing.versions) || !existing.versions.length) continue;
    const nextContent = def.versions[0].content;
    if (existing.versions.some((version) => version.content === nextContent)) continue;
    const active =
      existing.versions.find((version) => version.version === existing.activeVersion) ||
      existing.versions[existing.versions.length - 1];
    if (!active?.builtin) continue;
    const latest =
      Math.max(existing.latestVersion || 0, ...existing.versions.map((version) => Number(version.version) || 0)) + 1;
    sqliteUpdate('skills', existing.id, {
      versions: [
        ...existing.versions,
        {
          version: latest,
          content: nextContent,
          note: '内置技能更新为最新版本',
          builtin: true,
          preset: true,
          createdBy: 'MockBridge',
          createdAt: now,
        },
      ],
      latestVersion: latest,
      activeVersion: latest,
    });
  }
}

export function initializeStore() {
  if (initialized) return;
  const empty = COLLECTIONS.every((collection) => count(collection) === 0);
  if (empty) insertSeed(seedData());
  repairDefaults();
  repairPlatformMcpServers();
  if (!getSetting('settings')) setSetting('settings', normalizeSettings(seedData().settings));
  migrateBuiltinSkills();
  initialized = true;
}

export function persist() {
  initializeStore();
}

export function getDb() {
  initializeStore();
  const snapshot = {};
  for (const collection of COLLECTIONS) snapshot[collection] = sqliteAll(collection);
  snapshot.settings = getSettings();
  return snapshot;
}

export function all(name) {
  initializeStore();
  return sqliteAll(name);
}

export function find(name, id) {
  initializeStore();
  return sqliteFind(name, id);
}

export function insert(name, doc) {
  initializeStore();
  return sqliteInsert(name, doc);
}

export function update(name, id, patch) {
  initializeStore();
  return sqliteUpdate(name, id, patch);
}

export function remove(name, id) {
  initializeStore();
  return sqliteRemove(name, id);
}

export function uid(prefix = 'id') {
  return createId(prefix);
}

export function getSettings() {
  initializeStore();
  return normalizeSettings(getSetting('settings', seedData().settings));
}

export function setSettings(patch) {
  initializeStore();
  const next = normalizeSettings({ ...getSettings(), ...patch });
  setSetting('settings', next);
  return next;
}

export function addLog(entry) {
  initializeStore();
  const settings = getSettings();
  const retention = clampNumber(settings.logs?.retention, 100, 5000, 1000);
  const log = sqliteInsert('logs', {
    id: entry.id || createId('log'),
    at: entry.at || nowIso(),
    ...entry,
  });
  if (count('logs') > retention) trimCollection('logs', retention);
  return log;
}

export function clearLogs() {
  initializeStore();
  clearCollection('logs');
}

export function trimLogs(limit) {
  initializeStore();
  trimCollection('logs', limit);
}

export function resetDb() {
  for (const collection of COLLECTIONS) clearCollection(collection);
  clearSettings();
  initialized = false;
  initializeStore();
}

export function runInTransaction(fn) {
  initializeStore();
  return transaction(fn);
}
