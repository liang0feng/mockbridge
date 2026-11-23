import express from 'express';
import crypto from 'node:crypto';

/**
 * 内置「模拟外部系统」，用于稳定演示连接器的 fetchToken / Bearer 认证 / 接口调用。
 * 真实项目中被连接器连通的是客户自己的系统。
 */
export const upstreamRouter = express.Router();

const ISSUED = new Map(); // token -> { expiresAt, appKey }

const CITY_DATA = {
  北京: { temp: 6, humidity: 38, wind: 14, weather: '晴' },
  上海: { temp: 12, humidity: 62, wind: 11, weather: '多云' },
  深圳: { temp: 22, humidity: 71, wind: 9, weather: '多云' },
  杭州: { temp: 14, humidity: 68, wind: 7, weather: '小雨' },
  成都: { temp: 11, humidity: 74, wind: 6, weather: '阴' },
};

upstreamRouter.post('/oauth/token', (req, res) => {
  const { appKey, appSecret } = req.body || {};
  if (appKey !== 'demo-app' || appSecret !== 'demo-secret') {
    return res.status(401).json({ error: 'invalid_client', error_description: 'appKey 或 appSecret 不正确' });
  }
  const token = 'up_' + crypto.randomBytes(18).toString('hex');
  const expiresIn = 7200;
  ISSUED.set(token, { expiresAt: Date.now() + expiresIn * 1000, appKey });
  res.json({ access_token: token, token_type: 'Bearer', expires_in: expiresIn });
});

function requireToken(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const record = ISSUED.get(token);
  if (!record) return res.status(401).json({ error: 'invalid_token', error_description: '缺少或无效的 access_token' });
  if (record.expiresAt < Date.now()) {
    ISSUED.delete(token);
    return res.status(401).json({ error: 'token_expired', error_description: 'access_token 已过期' });
  }
  req.upstreamToken = record;
  next();
}

upstreamRouter.get('/weather', requireToken, (req, res) => {
  const city = String(req.query.city || '北京');
  const base = CITY_DATA[city];
  if (!base) {
    return res.status(404).json({ error: 'city_not_found', supported: Object.keys(CITY_DATA) });
  }
  const jitter = (n) => Math.round((Math.random() - 0.5) * n * 10) / 10;
  res.json({
    city,
    temperature: Math.round((base.temp + jitter(4)) * 10) / 10,
    humidity: Math.min(99, Math.max(1, Math.round(base.humidity + jitter(6)))),
    wind_speed: Math.max(0, Math.round((base.wind + jitter(3)) * 10) / 10),
    weather: base.weather,
    observed_at: new Date().toISOString(),
    provider: 'mockbridge-upstream',
  });
});

upstreamRouter.get('/profile', requireToken, (req, res) => {
  res.json({
    appKey: req.upstreamToken.appKey,
    appName: '演示上游系统',
    scopes: ['weather:read', 'profile:read'],
    serverTime: new Date().toISOString(),
  });
});