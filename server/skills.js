import { all, find, insert, update, remove, uid } from './store.js';

const now = () => new Date().toISOString();

function slugify(value, fallback = 'skill') {
  const s = String(value || '')
    .toLowerCase()
    .replace(/[\s./]+/g, '-')
    .replace(/[^a-z0-9-_]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '');
  return s || fallback;
}

export function activeVersionOf(skill) {
  if (!skill) return null;
  return (
    skill.versions.find((v) => v.version === skill.activeVersion) ||
    skill.versions[skill.versions.length - 1] ||
    null
  );
}

export function summarizeSkill(skill) {
  const active = activeVersionOf(skill);
  return {
    id: skill.id,
    key: skill.key,
    name: skill.name,
    description: skill.description,
    icon: skill.icon || 'star',
    tags: skill.tags || [],
    builtin: Boolean(skill.builtin),
    enabled: skill.enabled !== false,
    activeVersion: skill.activeVersion,
    latestVersion: skill.latestVersion,
    versionCount: skill.versions.length,
    activePreset: Boolean(active && active.preset),
    activeBuiltin: Boolean(active && active.builtin),
    activeContent: active ? active.content : '',
    updatedAt: skill.updatedAt,
    createdAt: skill.createdAt,
  };
}

export function listSkills({ includeDisabled = true } = {}) {
  return all('skills')
    .filter((s) => includeDisabled || s.enabled !== false)
    .map(summarizeSkill);
}

export function getSkillDetail(id) {
  const skill = find('skills', id);
  if (!skill) return null;
  const active = activeVersionOf(skill);
  return {
    ...skill,
    activeContent: active ? active.content : '',
    activeVersionInfo: active,
  };
}

export function resolveSkill({ skillId, skillKey }) {
  if (skillId) return find('skills', skillId);
  if (skillKey) return all('skills').find((s) => s.key === skillKey) || null;
  return null;
}

function uniqueKey(base) {
  let key = slugify(base, 'skill-' + Math.random().toString(36).slice(2, 6));
  if (all('skills').some((s) => s.key === key)) {
    key = `${key}-${Math.random().toString(36).slice(2, 5)}`;
  }
  return key;
}

export function createSkill(input = {}) {
  const name = String(input.name || '').trim();
  const content = String(input.content || '').trim();
  if (!name) throw new Error('技能名称不能为空');
  if (!content) throw new Error('技能内容不能为空');

  const doc = {
    id: uid('skill'),
    key: uniqueKey(input.key || name),
    name,
    description: String(input.description || '').trim(),
    icon: String(input.icon || 'star'),
    tags: Array.isArray(input.tags) ? input.tags.filter(Boolean).slice(0, 10) : [],
    builtin: false,
    enabled: input.enabled !== false,
    activeVersion: 1,
    latestVersion: 1,
    versions: [
      {
        version: 1,
        content,
        note: String(input.note || '初始版本'),
        builtin: false,
        preset: Boolean(input.preset),
        createdBy: 'MockBridge',
        createdAt: now(),
      },
    ],
  };
  return insert('skills', doc);
}

/**
 * 内容变化时创建新版本；仅元数据变化时直接更新。
 * 内置技能同样可编辑，历史版本保留并可在 UI 中重新启用。
 */
export function updateSkill(id, input = {}) {
  const skill = find('skills', id);
  if (!skill) throw new Error('技能不存在');

  const active = activeVersionOf(skill);
  const nextContent = input.content !== undefined ? String(input.content).trim() : active.content;
  if (!nextContent) throw new Error('技能内容不能为空');

  const versions = skill.versions.map((v) => ({ ...v }));
  let latestVersion = skill.latestVersion;
  let activeVersion = skill.activeVersion;

  if (nextContent !== active.content) {
    latestVersion += 1;
    versions.push({
      version: latestVersion,
      content: nextContent,
      note: String(input.note || '手动更新'),
      builtin: false,
      preset: Boolean(input.preset),
      createdBy: 'MockBridge',
      createdAt: now(),
    });
    activeVersion = latestVersion;
  } else if (input.preset !== undefined) {
    const target = versions.find((v) => v.version === activeVersion);
    if (target) target.preset = Boolean(input.preset);
  }

  return update('skills', id, {
    name: input.name !== undefined ? String(input.name).trim() : skill.name,
    description: input.description !== undefined ? String(input.description).trim() : skill.description,
    tags: input.tags !== undefined ? (Array.isArray(input.tags) ? input.tags.filter(Boolean) : []) : skill.tags,
    enabled: input.enabled !== undefined ? Boolean(input.enabled) : skill.enabled,
    versions,
    latestVersion,
    activeVersion,
  });
}

export function activateSkillVersion(id, version) {
  const skill = find('skills', id);
  if (!skill) throw new Error('技能不存在');
  const target = skill.versions.find((v) => v.version === Number(version));
  if (!target) throw new Error('版本不存在');
  return update('skills', id, { activeVersion: target.version });
}

export function setVersionPreset(id, version, preset) {
  const skill = find('skills', id);
  if (!skill) throw new Error('技能不存在');
  const versions = skill.versions.map((v) => ({ ...v }));
  const target = versions.find((v) => v.version === Number(version));
  if (!target) throw new Error('版本不存在');
  target.preset = Boolean(preset);
  return update('skills', id, { versions });
}

export function duplicateSkill(id) {
  const skill = find('skills', id);
  if (!skill) throw new Error('技能不存在');
  const active = activeVersionOf(skill);
  return insert('skills', {
    id: uid('skill'),
    key: uniqueKey(skill.key || skill.name),
    name: `${skill.name} 副本`,
    description: skill.description,
    icon: skill.icon || 'star',
    tags: skill.tags || [],
    builtin: false,
    enabled: true,
    activeVersion: 1,
    latestVersion: 1,
    versions: [
      {
        version: 1,
        content: active.content,
        note: `复制自 ${skill.name} v${active.version}`,
        builtin: false,
        preset: false,
        createdBy: 'MockBridge',
        createdAt: now(),
      },
    ],
  });
}

export function deleteSkill(id) {
  const skill = find('skills', id);
  if (!skill) throw new Error('技能不存在');
  if (skill.builtin) throw new Error('内置技能不可删除，可停用或编辑为新版本');
  const used = all('sessions').filter((s) => s.skillId === id);
  if (used.length) throw new Error(`该技能已被 ${used.length} 个生成会话引用，请先删除相关会话`);
  return remove('skills', id);
}
