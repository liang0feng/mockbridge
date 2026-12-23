import vm from 'node:vm';
import crypto from 'node:crypto';
import { recordScriptLog } from './platform/logging/index.js';

export class ScriptError extends Error {
  constructor(message, detail) {
    super(message);
    this.name = 'ScriptError';
    this.detail = detail;
  }
}

function formatArg(a) {
  if (typeof a === 'string') return a;
  if (a instanceof Error) return a.stack || a.message;
  try {
    return JSON.stringify(a);
  } catch {
    return String(a);
  }
}

function toPlain(value) {
  if (value === undefined) return undefined;
  try {
    return JSON.parse(JSON.stringify(value));
  } catch {
    return String(value);
  }
}

function dig(obj, path) {
  return path.split('.').reduce((acc, key) => (acc == null ? undefined : acc[key]), obj);
}

function buildUtils() {
  const enc = (buf, encoding) => {
    if (encoding === 'base64url') return buf.toString('base64url');
    return buf.toString(encoding || 'hex');
  };
  return {
    sha256(text, encoding = 'hex') {
      return enc(crypto.createHash('sha256').update(String(text)).digest(), encoding);
    },
    md5(text, encoding = 'hex') {
      return enc(crypto.createHash('md5').update(String(text)).digest(), encoding);
    },
    hmacSha256(text, secret, encoding = 'hex') {
      return enc(crypto.createHmac('sha256', String(secret)).update(String(text)).digest(), encoding);
    },
    base64Encode(text) {
      return Buffer.from(String(text), 'utf8').toString('base64');
    },
    base64Decode(text) {
      return Buffer.from(String(text), 'base64').toString('utf8');
    },
    base64UrlEncode(text) {
      return Buffer.from(String(text), 'utf8').toString('base64url');
    },
    base64UrlDecode(text) {
      return Buffer.from(String(text), 'base64url').toString('utf8');
    },
    uuid() {
      return crypto.randomUUID();
    },
    randomString(length = 16) {
      return crypto.randomBytes(Math.ceil(length / 2)).toString('hex').slice(0, length);
    },
    timestamp() {
      return Math.floor(Date.now() / 1000);
    },
    now() {
      return new Date().toISOString();
    },
    pick(obj, path, fallback) {
      const v = dig(obj, path);
      return v === undefined ? fallback : v;
    },
    parseJSON(text, fallback) {
      try {
        return JSON.parse(text);
      } catch {
        return fallback;
      }
    },
    stringify(obj) {
      return JSON.stringify(obj);
    },
  };
}

function buildCryptoHelper() {
  return {
    randomUUID: () => crypto.randomUUID(),
    randomBytes: (n = 16) => crypto.randomBytes(Math.min(Number(n) || 16, 128)).toString('hex'),
    hash: (alg, text) => crypto.createHash(alg).update(String(text)).digest('hex'),
    hmac: (alg, text, secret, encoding = 'hex') =>
      crypto.createHmac(alg, String(secret)).update(String(text)).digest(encoding),
  };
}

const PLATFORM_BASE = `http://127.0.0.1:${process.env.MOCKBRIDGE_PORT || 28790}`;

function buildHttp(logs) {
  return {
    async request(opts = {}) {
      const url = new URL(String(opts.url || ''), PLATFORM_BASE);
      if (!/^https?:$/.test(url.protocol)) throw new Error('仅支持 http/https 请求');
      if (opts.query) {
        for (const [k, v] of Object.entries(opts.query)) {
          if (v !== undefined && v !== null) url.searchParams.set(k, String(v));
        }
      }
      const method = String(opts.method || 'GET').toUpperCase();
      const headers = { ...(opts.headers || {}) };
      let body;
      if (opts.body !== undefined && opts.body !== null) {
        if (typeof opts.body === 'string') {
          body = opts.body;
        } else {
          body = JSON.stringify(opts.body);
          if (!Object.keys(headers).some((k) => k.toLowerCase() === 'content-type')) {
            headers['content-type'] = 'application/json';
          }
        }
      }
      const timeout = Math.min(Math.max(Number(opts.timeout) || 10000, 500), 30000);
      logs.push(`[http] ${method} ${url.href}`);
      const started = Date.now();
      const res = await fetch(url, {
        method,
        headers,
        body: method === 'GET' || method === 'HEAD' ? undefined : body,
        signal: AbortSignal.timeout(timeout),
      });
      const text = await res.text();
      let data = null;
      try {
        data = JSON.parse(text);
      } catch {
        data = null;
      }
      logs.push(`[http] ← ${res.status} ${Date.now() - started}ms (${text.length} bytes)`);
      return {
        status: res.status,
        headers: Object.fromEntries(res.headers.entries()),
        data,
        text,
      };
    },
  };
}

/**
 * 在 Node VM 沙箱中加载脚本，返回上下文与日志收集器。
 */
export function loadScript(code, { filename = 'plugin.js', timeout = 3000 } = {}) {
  if (!code || !String(code).trim()) throw new ScriptError('脚本内容为空');

  const logs = [];
  const pushAt = (level, args) => {
    const line = args.map(formatArg).join(' ');
    logs.push(line);
    recordScriptLog(level, line, args.length > 1 ? args : undefined);
  };
  const pushLog = (...args) => pushAt('info', args);
  pushLog.debug = (...args) => pushAt('debug', args);
  pushLog.info = (...args) => pushAt('info', args);
  pushLog.warn = (...args) => pushAt('warn', args);
  pushLog.error = (...args) => pushAt('error', args);
  const sandbox = {
    log: pushLog,
    console: {
      log: pushLog,
      info: (...args) => pushAt('info', args),
      warn: (...args) => pushAt('warn', args),
      error: (...args) => pushAt('error', args),
      debug: (...args) => pushAt('debug', args),
    },
    http: buildHttp(logs),
    utils: buildUtils(),
    crypto: buildCryptoHelper(),
    JSON,
    Math,
    Date,
    Array,
    Object,
    String,
    Number,
    Boolean,
    RegExp,
    Promise,
    Map,
    Set,
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    parseInt,
    parseFloat,
    isNaN,
    isFinite,
    encodeURIComponent,
    decodeURIComponent,
  };
  const context = vm.createContext(sandbox);

  try {
    vm.runInContext(String(code), context, { timeout, filename });
  } catch (err) {
    throw new ScriptError(`脚本加载失败: ${err.message}`, err.stack);
  }

  return { context, logs };
}

/**
 * 调用脚本中定义的入口函数（支持 async）。
 */
export async function invoke(loaded, name, args = [], { timeout = 8000 } = {}) {
  const { context } = loaded;
  if (typeof context[name] !== 'function') {
    throw new ScriptError(`脚本中未定义函数 ${name}()`);
  }

  const started = Date.now();
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ScriptError(`脚本执行超时（> ${timeout}ms）`)), timeout);
  });

  try {
    context.__target = name;
    context.__args = args;
    const returned = vm.runInContext(
      'globalThis[globalThis.__target](...globalThis.__args)',
      context,
      { timeout }
    );
    const result = await Promise.race([Promise.resolve(returned), timeoutPromise]);
    return { result: toPlain(result), ms: Date.now() - started };
  } finally {
    clearTimeout(timer);
    delete context.__target;
    delete context.__args;
  }
}

/**
 * 一次性执行：加载 + 调用指定函数，返回结果与日志。
 */
export async function runOnce(code, entry, args = [], opts = {}) {
  const loaded = loadScript(code, opts);
  try {
    const { result, ms } = await invoke(loaded, entry, args, opts);
    return { ok: true, result, logs: loaded.logs, ms };
  } catch (err) {
    return {
      ok: false,
      error: err.message,
      detail: err.detail,
      logs: loaded.logs,
      ms: undefined,
    };
  }
}
