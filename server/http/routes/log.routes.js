import express from 'express';
import { all, find, clearLogs } from '../../store.js';
import { asyncRoute } from '../../common/http.js';
import { notFound } from '../../common/errors.js';

export function createLogRouter() {
  const r = express.Router();

  r.get('/logs', asyncRoute((req, res) => {
    const { traceId, kind, status, path, method, apiId, sessionId, since, source, level, entry, q } = req.query;
    const limit = Math.min(Math.max(Number(req.query.limit) || 80, 1), 300);
    let list = all('logs');
    if (traceId) list = list.filter((log) => log.traceId === traceId);
    if (kind) list = list.filter((log) => log.kind === kind);
    if (method) list = list.filter((log) => log.method === String(method).toUpperCase());
    if (apiId) list = list.filter((log) => log.apiId === apiId);
    if (sessionId) list = list.filter((log) => log.sessionId === sessionId);
    if (source) list = list.filter((log) => log.source === source);
    if (level) list = list.filter((log) => log.level === level);
    if (entry) list = list.filter((log) => log.entry === entry);
    if (q) {
      const keyword = String(q).toLowerCase();
      list = list.filter((log) =>
        [log.message, log.path, log.toolName, log.apiName, log.note]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(keyword))
      );
    }
    if (path) {
      const keyword = String(path).toLowerCase();
      list = list.filter((log) => String(log.path || '').toLowerCase().includes(keyword));
    }
    if (status) {
      if (status === 'error') list = list.filter((log) => Number(log.status) >= 400);
      else if (status === 'ok') list = list.filter((log) => Number(log.status) < 400);
      else list = list.filter((log) => Number(log.status) === Number(status));
    }
    if (since) {
      const from = new Date(String(since)).getTime();
      if (Number.isFinite(from)) list = list.filter((log) => new Date(log.at).getTime() >= from);
    }
    const items = list.slice(0, limit).map(({ request, response, upstreamLogs, scriptLogs, data, ...rest }) => ({
      ...rest,
      hasDetail: Boolean(request || response || upstreamLogs || scriptLogs || data),
    }));
    res.json(items);
  }));

  r.get('/logs/stats', asyncRoute((req, res) => {
    const list = all('logs');
    const since24 = Date.now() - 24 * 3600 * 1000;
    const recent = list.filter((log) => new Date(log.at).getTime() >= since24);
    const byKind = recent.reduce((acc, log) => {
      acc[log.kind || 'unknown'] = (acc[log.kind || 'unknown'] || 0) + 1;
      return acc;
    }, {});
    const topPaths = Object.entries(
      recent.reduce((acc, log) => {
        const key = `${log.method || 'GET'} ${log.path || ''}`;
        acc[key] = (acc[key] || 0) + 1;
        return acc;
      }, {})
    )
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([path, count]) => ({ path, count }));
    res.json({
      total: list.length,
      last24h: recent.length,
      errors: list.filter((log) => Number(log.status) >= 400).length,
      errors24h: recent.filter((log) => Number(log.status) >= 400).length,
      byKind,
      topPaths,
      traceCount: new Set(list.map((log) => log.traceId).filter(Boolean)).size,
      recentErrors: list
        .filter((log) => Number(log.status) >= 400)
        .slice(0, 10)
        .map(({ request, response, ...rest }) => ({ ...rest, hasDetail: Boolean(request || response) })),
    });
  }));

  r.get('/logs/:id', asyncRoute((req, res) => {
    const log = find('logs', req.params.id);
    if (!log) throw notFound('调用日志不存在');
    res.json(log);
  }));

  r.get('/traces/:traceId', asyncRoute((req, res) => {
    const logs = all('logs')
      .filter((log) => log.traceId === req.params.traceId)
      .sort((a, b) => new Date(a.at) - new Date(b.at));
    if (!logs.length) throw notFound('traceId 不存在');
    res.json({
      traceId: req.params.traceId,
      count: logs.length,
      startedAt: logs[0].at,
      endedAt: logs[logs.length - 1].at,
      logs,
    });
  }));

  r.delete('/logs', asyncRoute((req, res) => {
    clearLogs();
    res.json({ ok: true });
  }));

  return r;
}
