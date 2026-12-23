import express from 'express';
import { all, find, insert, update, remove } from '../../store.js';
import { asyncRoute } from '../../common/http.js';
import { notFound } from '../../common/errors.js';
import { runAuth } from '../../auth.js';
import { executeApi, extractPathParams } from '../../executor.js';
import { inferInputSchema } from '../../mcp.js';
import {
  clearApiReferences,
  duplicateApiRecord,
  validateApiInput,
} from '../../modules/api/index.js';

export function createApiRouter() {
  const r = express.Router();

  r.get('/apis', asyncRoute((req, res) => {
    res.json(all('apis').map((api) => {
      const mockMeta = api.type === 'mock' && api.mock
        ? {
            records: Array.isArray(api.mock.dataset) ? api.mock.dataset.length : 0,
            fields: api.mock.dataset?.[0] ? Object.keys(api.mock.dataset[0]) : [],
            wrapper: api.mock.wrapper,
          }
        : null;
      const scriptMeta = api.type === 'script' && api.script
        ? {
            lines: String(api.script.code || '').split('\n').length,
            bytes: Buffer.byteLength(String(api.script.code || ''), 'utf8'),
            wrapper: api.script.wrapper,
            timeoutMs: api.script.timeoutMs,
          }
        : null;
      return {
        ...api,
        mockMeta,
        scriptMeta,
        authPlugin: api.authPluginId ? find('authPlugins', api.authPluginId)?.name || null : null,
        connector: api.connectorId ? find('connectors', api.connectorId)?.name || null : null,
        usedInMcp: all('mcpServers')
          .filter((server) => server.apiIds?.includes(api.id))
          .map((server) => server.name),
      };
    }));
  }));

  r.post('/apis', asyncRoute((req, res) => {
    res.json(insert('apis', validateApiInput(req.body)));
  }));

  r.get('/apis/:id', asyncRoute((req, res) => {
    const api = find('apis', req.params.id);
    if (!api) throw notFound('API 不存在');
    res.json({
      ...api,
      inferredSchema: inferInputSchema(api),
      pathParams: extractPathParams(api.path),
    });
  }));

  r.put('/apis/:id', asyncRoute((req, res) => {
    if (!find('apis', req.params.id)) throw notFound('API 不存在');
    res.json(update('apis', req.params.id, validateApiInput(req.body, req.params.id)));
  }));

  r.delete('/apis/:id', asyncRoute((req, res) => {
    if (!remove('apis', req.params.id)) throw notFound('API 不存在');
    clearApiReferences(req.params.id);
    res.json({ ok: true });
  }));

  r.post('/apis/:id/duplicate', asyncRoute((req, res) => {
    res.json(duplicateApiRecord(req.params.id));
  }));

  r.post('/apis/:id/execute', asyncRoute(async (req, res) => {
    const api = find('apis', req.params.id);
    if (!api) throw notFound('API 不存在');
    const { query = {}, body, params = {}, headers = {}, withAuth = false } = req.body || {};
    const started = Date.now();
    let auth = { ok: true, identity: { subject: 'debugger', type: 'debug' }, logs: [] };
    if (withAuth && api.authPluginId) {
      auth = await runAuth(find('authPlugins', api.authPluginId), {
        headers,
        query,
        body,
        method: api.method,
        path: api.path,
        api,
        config: api.authConfig || {},
      });
    }
    if (!auth.ok) {
      return res.json({
        ok: false,
        stage: 'auth',
        auth,
        status: auth.status || 401,
        message: auth.message,
        logs: auth.logs,
        ms: Date.now() - started,
      });
    }
    const result = await executeApi(api, {
      query,
      params,
      body,
      headers,
      method: api.method,
      path: api.path,
    }, {
      traceId: req.traceId,
      entry: 'platform-debug',
      req,
    });
    res.json({
      ok: result.status < 400,
      stage: 'execute',
      auth,
      status: result.status,
      headers: result.headers || {},
      body: result.body,
      logs: result.logs || [],
      upstreamStatus: result.upstreamStatus,
      ms: result.ms,
    });
  }));

  return r;
}
