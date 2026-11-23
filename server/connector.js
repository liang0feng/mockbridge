import { loadScript, invoke } from './sandbox.js';

const tokenCache = new Map();

function normalizeHeaders(headers = {}) {
  const out = {};
  for (const [k, v] of Object.entries(headers || {})) out[k.toLowerCase()] = v;
  return out;
}

function describeError(err) {
  return err && err.message ? err.message : String(err);
}

/**
 * 执行连接器：fetchToken（可选）→ buildRequest（必需）→ http.request → parseResponse（可选）
 */
export async function executeConnector(connector, api, request = {}, opts = {}) {
  const started = Date.now();
  const logs = [];

  if (!connector) {
    return {
      status: 503,
      body: { code: 503, message: '连接器不存在或未配置' },
      logs,
      ms: 0,
      ok: false,
    };
  }
  if (connector.enabled === false) {
    return {
      status: 503,
      body: { code: 503, message: `连接器「${connector.name}」已停用` },
      logs,
      ms: 0,
      ok: false,
    };
  }

  let loaded;
  try {
    loaded = loadScript(connector.code, { filename: `connector-${connector.id}.js` });
    logs.push(...loaded.logs.splice(0));
  } catch (err) {
    return {
      status: 500,
      body: { code: 500, message: '连接器脚本加载失败: ' + describeError(err) },
      logs,
      ms: Date.now() - started,
      ok: false,
    };
  }

  const push = (...args) =>
    logs.push(args.map((a) => (typeof a === 'string' ? a : JSON.stringify(a))).join(' '));

  const ctx = {
    request: {
      method: request.method || 'GET',
      path: request.path || '/',
      query: request.query || {},
      body: request.body,
      headers: normalizeHeaders(request.headers || request.inboundHeaders || {}),
      params: request.params || {},
    },
    config: {
      ...(connector.config || {}),
      ...(api && api.connectorConfig ? api.connectorConfig : {}),
      ...(opts.config || {}),
    },
    auth: opts.auth ? opts.auth.identity || null : null,
    token: null,
    log: push,
  };

  try {
    if (typeof loaded.context.fetchToken === 'function') {
      const cached = tokenCache.get(connector.id);
      if (cached && cached.expiresAt > Date.now()) {
        ctx.token = cached.token;
        push('[platform] 复用缓存的 token（' + Math.max(0, Math.round((cached.expiresAt - Date.now()) / 1000)) + 's 后过期）');
      } else {
        const fetched = await invoke(loaded, 'fetchToken', [ctx], { timeout: 10000 });
        logs.push(...loaded.logs.splice(0));
        if (fetched.result && fetched.result.token !== undefined) {
          ctx.token = fetched.result.token;
          const ttl = Math.max(1, Number(fetched.result.ttl) || 300);
          tokenCache.set(connector.id, {
            token: fetched.result.token,
            expiresAt: Date.now() + ttl * 1000,
          });
          push('[platform] 获取 token 成功，缓存 ' + ttl + 's');
        }
      }
    }

    const built = await invoke(loaded, 'buildRequest', [ctx], { timeout: 12000 });
    logs.push(...loaded.logs.splice(0));
    const reqDef = built.result;
    if (!reqDef || !reqDef.url) {
      throw new Error('buildRequest 必须返回包含 url 的对象');
    }

    const upstream = await loaded.context.http.request({
      method: reqDef.method || 'GET',
      url: reqDef.url,
      headers: reqDef.headers || {},
      query: reqDef.query || {},
      body: reqDef.body,
      timeout: reqDef.timeout || 10000,
    });
    logs.push(...loaded.logs.splice(0));

    let body = upstream.data !== null && upstream.data !== undefined ? upstream.data : upstream.text;
    if (typeof loaded.context.parseResponse === 'function') {
      const parsed = await invoke(loaded, 'parseResponse', [ctx, upstream], { timeout: 10000 });
      logs.push(...loaded.logs.splice(0));
      body = parsed.result;
    }

    const upstreamOk = upstream.status < 400;
    return {
      status: upstreamOk ? 200 : 502,
      body: upstreamOk ? body : { code: 502, message: '上游返回 HTTP ' + upstream.status, upstream: body },
      upstreamStatus: upstream.status,
      logs,
      ms: Date.now() - started,
      ok: upstreamOk,
    };
  } catch (err) {
    logs.push(...(loaded.logs || []));
    return {
      status: 502,
      body: { code: 502, message: '连接器执行失败: ' + describeError(err) },
      logs,
      ms: Date.now() - started,
      ok: false,
    };
  }
}

export function clearConnectorTokenCache(connectorId) {
  if (connectorId) tokenCache.delete(connectorId);
  else tokenCache.clear();
}