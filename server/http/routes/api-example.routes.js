import express from 'express';
import { find } from '../../store.js';
import { asyncRoute } from '../../common/http.js';
import { notFound } from '../../common/errors.js';
import { executeApi } from '../../executor.js';
import {
  deleteApiExample,
  getApiExample,
  listApiExamples,
  saveApiExample,
  updateApiExample,
} from '../../modules/api/index.js';

export function createApiExampleRouter() {
  const r = express.Router();

  r.get('/apis/:id/examples', asyncRoute((req, res) => {
    if (!find('apis', req.params.id)) throw notFound('API 不存在');
    res.json(listApiExamples(req.params.id));
  }));

  r.post('/apis/:id/examples', asyncRoute((req, res) => {
    res.status(201).json(saveApiExample(
      req.params.id,
      req.body || {},
      { id: req.authSubject }
    ));
  }));

  r.get('/apis/:id/examples/:exampleId', asyncRoute((req, res) => {
    res.json(getApiExample(req.params.id, req.params.exampleId));
  }));

  r.put('/apis/:id/examples/:exampleId', asyncRoute((req, res) => {
    res.json(updateApiExample(req.params.id, req.params.exampleId, req.body || {}));
  }));

  r.delete('/apis/:id/examples/:exampleId', asyncRoute((req, res) => {
    deleteApiExample(req.params.id, req.params.exampleId);
    res.json({ ok: true });
  }));

  r.post('/apis/:id/examples/:exampleId/run', asyncRoute(async (req, res) => {
    const api = find('apis', req.params.id);
    if (!api) throw notFound('API 不存在');
    const example = getApiExample(req.params.id, req.params.exampleId);
    const result = await executeApi(api, {
      query: example.request?.query || {},
      params: example.request?.pathParams || {},
      headers: example.request?.headers || {},
      body: example.request?.body,
      method: api.method,
      path: api.path,
    }, { traceId: req.traceId, entry: 'example', req });
    const updated = updateApiExample(req.params.id, example.id, {
      response: {
        status: result.status,
        headers: result.headers || {},
        body: result.body,
        duration: result.ms,
        traceId: req.traceId,
      },
    });
    res.json({ ok: result.status < 400, result, example: updated });
  }));

  return r;
}
