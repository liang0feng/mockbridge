const RESERVED = new Set(['__page', '__size', '__delay', '__status', '__wrap', '__pretty', 'keyword']);

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * 执行 Mock API：过滤、详情查询、分页、包裹、错误/延迟注入。
 */
export async function executeMock(api, { query = {}, params = {}, body } = {}, opts = {}) {
  const cfg = api.mock || {};
  const dataset = Array.isArray(cfg.dataset) ? cfg.dataset : [];
  const idField = cfg.idField || 'id';
  const started = Date.now();

  let status = 200;
  const forcedStatus = Number(query.__status);
  if (Number.isFinite(forcedStatus) && forcedStatus >= 100 && forcedStatus <= 599) status = forcedStatus;

  let payload;
  let total;
  let page;
  let size;

  const paramKeys = Object.keys(params || {});
  if (paramKeys.length) {
    const key = paramKeys.includes(idField) ? idField : paramKeys[0];
    const val = params[key];
    const record = dataset.find(
      (row) =>
        String(row[key]) === String(val) ||
        (key !== idField && String(row[idField]) === String(val))
    );
    if (!record) {
      return {
        status: 404,
        body: cfg.wrapper === 'standard' ? { code: 404, message: '资源不存在', data: null } : { message: '资源不存在' },
        ms: Date.now() - started,
      };
    }
    payload = record;
  } else {
    let rows = dataset.slice();

    for (const [k, v] of Object.entries(query || {})) {
      if (RESERVED.has(k) || k.startsWith('__') || v === undefined || v === '') continue;
      const exists = rows.some((row) => row && Object.prototype.hasOwnProperty.call(row, k));
      if (!exists) continue;
      rows = rows.filter((row) => String(row[k]).toLowerCase() === String(v).toLowerCase());
    }

    if (query.keyword) {
      const kw = String(query.keyword).toLowerCase();
      rows = rows.filter((row) =>
        Object.values(row || {}).some((v) => String(v).toLowerCase().includes(kw))
      );
    }

    total = rows.length;
    const wantPage = query.__page !== undefined || query.__size !== undefined;
    if (wantPage && cfg.pagination !== false) {
      page = Math.max(1, Number(query.__page) || 1);
      size = Math.max(1, Math.min(Number(query.__size) || 10, 200));
      rows = rows.slice((page - 1) * size, page * size);
    }
    payload = rows;
  }

  if (cfg.errorRate && Math.random() * 100 < Number(cfg.errorRate)) {
    status = 500;
    payload = null;
    return {
      status,
      body:
        cfg.wrapper === 'standard'
          ? { code: 500, message: '模拟服务异常（按错误率注入）', data: null }
          : { message: '模拟服务异常（按错误率注入）' },
      ms: Date.now() - started,
    };
  }

  let delay = Number(cfg.delay) || 0;
  const extraDelay = Number(query.__delay);
  if (Number.isFinite(extraDelay) && extraDelay > 0) delay = Math.max(delay, extraDelay);
  delay = Math.min(delay, opts.internal ? 2000 : 15000);
  if (delay > 0) await sleep(delay);

  let bodyOut;
  if (status >= 400) {
    bodyOut =
      cfg.wrapper === 'standard'
        ? { code: status, message: '模拟错误响应 HTTP ' + status, data: null }
        : { message: '模拟错误响应 HTTP ' + status };
  } else if (cfg.wrapper === 'standard') {
    bodyOut = { code: 0, message: 'success', data: payload };
    if (page !== undefined) {
      bodyOut.pagination = { page, size, total, totalPages: Math.ceil(total / size) || 0 };
    } else if (Array.isArray(payload) && total !== undefined && total !== payload.length) {
      bodyOut.total = total;
    }
  } else {
    bodyOut = payload;
  }

  return { status, body: bodyOut, ms: Date.now() - started };
}

export function describeMock(api) {
  const cfg = api.mock || {};
  return {
    records: Array.isArray(cfg.dataset) ? cfg.dataset.length : 0,
    fields: Array.isArray(cfg.dataset) && cfg.dataset[0] ? Object.keys(cfg.dataset[0]) : [],
    wrapper: cfg.wrapper || 'raw',
  };
}