import { loadScript, invoke } from './sandbox.js';

function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) out[k.toLowerCase()] = v;
  return out;
}

/**
 * 执行认证插件脚本。
 * 插件契约：authenticate(ctx) => { ok, identity } | { ok:false, status, message }
 */
export async function runAuth(plugin, input = {}) {
  if (!plugin) {
    return {
      ok: true,
      identity: { subject: 'anonymous', type: 'none', scopes: [] },
      logs: [],
      ms: 0,
    };
  }
  if (plugin.enabled === false) {
    return {
      ok: false,
      status: 503,
      message: `认证插件「${plugin.name}」已停用`,
      identity: null,
      logs: [],
      ms: 0,
    };
  }

  const loaded = loadScript(plugin.code, { filename: `auth-${plugin.id}.js` });
  const ctx = {
    headers: normalizeHeaders(input.headers),
    query: input.query || {},
    body: input.body,
    method: input.method || 'GET',
    path: input.path || '/',
    api: input.api
      ? {
          id: input.api.id,
          name: input.api.name,
          path: input.api.path,
          method: input.api.method,
        }
      : undefined,
    server: input.server
      ? {
          id: input.server.id,
          name: input.server.name,
          slug: input.server.slug,
        }
      : undefined,
    config: { ...(plugin.defaultConfig || {}), ...(input.config || {}) },
    log: (...args) => loaded.logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' ')),
  };

  try {
    const { result, ms } = await invoke(loaded, 'authenticate', [ctx], { timeout: 6000 });
    if (result === true) {
      return {
        ok: true,
        identity: { subject: 'authenticated', type: plugin.name },
        logs: loaded.logs,
        ms,
      };
    }
    if (result && result.ok === true) {
      return {
        ok: true,
        identity: result.identity || { subject: 'authenticated', type: plugin.name },
        logs: loaded.logs,
        ms,
      };
    }
    return {
      ok: false,
      status: Number(result && result.status) || 401,
      message: (result && result.message) || '认证未通过',
      identity: null,
      logs: loaded.logs,
      ms,
    };
  } catch (err) {
    return {
      ok: false,
      status: 500,
      message: '认证脚本执行异常: ' + err.message,
      identity: null,
      logs: loaded.logs,
      ms: undefined,
    };
  }
}