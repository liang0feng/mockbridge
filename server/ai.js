import { getSettings } from './store.js';

const SURNAMES = ['陈', '林', '周', '苏', '许', '沈', '顾', '叶', '江', '温', '陆', '白', '王', '李', '张', '刘', '黄', '赵', '吴', '徐'];
const GIVEN = ['思远', '知夏', '砚舟', '晚晴', '墨白', '清和', '昭', '清欢', '叙白', '以宁', '时衍', '露', '子墨', '安然', '亦辰', '可欣', '嘉树', '云舒', '星河', '若溪'];
const DEPARTMENTS = ['产品研发中心', '数据平台部', '客户成功部', '设计体验部', '销售中心', '运维保障部', '财务共享中心', '人力资源部'];
const ROLES = ['前端工程师', '后端工程师', '架构师', '测试工程师', '产品经理', '数据分析师', '客户成功经理', '交互设计师', 'SRE 工程师'];
const CITIES = ['北京', '上海', '深圳', '杭州', '成都', '广州', '南京', '杭州', '武汉', '苏州'];
const DISTRICTS = ['西湖区', '朝阳区', '浦东新区', '南山区', '武侯区', '天河区', '江宁区', '滨江区', '工业园区'];
const BRANDS = ['云启', '星河', '智联', '数联', '海纳', '启明', '辰光', '远帆', '同辉', '恒卓'];
const INDUSTRIES = ['科技', '信息', '数据', '智能', '网络'];
const CHANNELS = ['直销', '渠道', '线上商城', '生态合作'];
const CATEGORIES = ['办公用品', '电子设备', '软件服务', '云资源', '咨询服务'];
const TITLES = ['季度经营分析', '产品发布说明', '客户成功案例', '接口联调须知', '数据治理白皮书', '团队协作规范'];
const TAGS = ['重点', '内部', '对外', '试点', '待评审', '高频'];

const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const randInt = (min, max) => Math.floor(Math.random() * (max - min + 1)) + min;

function pad(n, len = 2) {
  return String(n).padStart(len, '0');
}

function formatDate(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function recentDate(days = 45) {
  const d = new Date(Date.now() - randInt(0, days) * 86400000 - randInt(0, 86400000));
  return formatDate(d);
}

function genName() {
  return pick(SURNAMES) + pick(GIVEN);
}

function genEmail(i) {
  return `user${1000 + i}@example.com`;
}

function genPhone() {
  return '1' + pick(['3', '5', '7', '8', '9']) + String(randInt(100000000, 999999999));
}

function genAddress() {
  return `${pick(CITIES)}市${pick(DISTRICTS)}${pick(BRANDS)}路${randInt(1, 999)}号`;
}

function genCompany() {
  return `${pick(CITIES)}${pick(BRANDS)}${pick(INDUSTRIES)}有限公司`;
}

function genOrderNo(i) {
  const d = new Date();
  return `SO${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(100 + i, 3)}`;
}

function genInvoiceNo(i) {
  const d = new Date();
  return `INV${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}${pad(1000 + i, 4)}`;
}

function genTitle(i) {
  return `${pick(TITLES)}（第 ${i + 1} 期）`;
}

function genDescription() {
  return '这是由 MockBridge 内置生成器生成的示例描述，用于快速验证接口与页面展示效果。';
}

const FIELD_GENERATORS = {
  id: (i) => i + 1,
  name: () => genName(),
  username: (i) => 'user_' + (1000 + i),
  email: (i) => genEmail(i),
  phone: () => genPhone(),
  mobile: () => genPhone(),
  age: () => randInt(22, 48),
  department: () => pick(DEPARTMENTS),
  dept: () => pick(DEPARTMENTS),
  role: () => pick(ROLES),
  job: () => pick(ROLES),
  status: () => pick(['active', 'active', 'active', 'pending', 'disabled']),
  enabled: () => Math.random() > 0.2,
  city: () => pick(CITIES),
  address: () => genAddress(),
  company: () => genCompany(),
  customer: () => genCompany(),
  amount: () => Number((randInt(1000, 200000) + Math.random()).toFixed(2)),
  price: () => Number((randInt(10, 9999) + Math.random()).toFixed(2)),
  quantity: () => randInt(1, 50),
  count: () => randInt(1, 500),
  total: () => randInt(100, 100000),
  stock: () => randInt(0, 2000),
  score: () => Number((Math.random() * 5).toFixed(1)),
  rating: () => randInt(1, 5),
  orderNo: (i) => genOrderNo(i),
  order_no: (i) => genOrderNo(i),
  invoiceNo: (i) => genInvoiceNo(i),
  invoice_no: (i) => genInvoiceNo(i),
  issuedAt: () => recentDate(),
  paidAt: () => recentDate(),
  expiresAt: () => recentDate(90),
  title: (i) => genTitle(i),
  subject: (i) => genTitle(i),
  content: () => genDescription(),
  description: () => genDescription(),
  remark: () => genDescription(),
  channel: () => pick(CHANNELS),
  category: () => pick(CATEGORIES),
  type: () => pick(['A', 'B', 'C']),
  tags: () => Array.from({ length: randInt(1, 3) }, () => pick(TAGS)),
  views: () => randInt(10, 50000),
  author: () => genName(),
  createdAt: () => recentDate(),
  created_at: () => recentDate(),
  updatedAt: () => recentDate(20),
  updated_at: () => recentDate(20),
  date: () => recentDate(90).slice(0, 10),
  birthday: () => `19${randInt(80, 99)}-${pad(randInt(1, 12))}-${pad(randInt(1, 28))}`,
  avatar: (i) => `https://api.dicebear.com/7.x/notionists/svg?seed=${i}`,
  url: (i) => `https://example.com/item/${i + 1}`,
  link: (i) => `https://example.com/item/${i + 1}`,
  percent: () => randInt(1, 100),
  progress: () => Number((Math.random() * 100).toFixed(1)),
  isActive: () => Math.random() > 0.2,
  is_active: () => Math.random() > 0.2,
  deleted: () => false,
};

function generateByField(field, i) {
  const key = String(field);
  if (FIELD_GENERATORS[key]) return FIELD_GENERATORS[key](i);
  const lower = key.toLowerCase();
  if (FIELD_GENERATORS[lower]) return FIELD_GENERATORS[lower](i);
  if (/(amount|price|fee|cost|money|balance|salary)/.test(lower)) return Number((randInt(100, 50000) + Math.random()).toFixed(2));
  if (/(count|qty|quantity|num|total|stock)/.test(lower)) return randInt(1, 1000);
  if (/(time|date|_at)/.test(lower) || /At$/.test(key)) return recentDate();
  if (
    /^(is|has|can|should|enable)[A-Z_]/.test(key) ||
    /^(is|has|can|should|enable)$/i.test(key) ||
    /(boolean|flag)/.test(lower)
  ) {
    return Math.random() > 0.3;
  }
  if (/(email|mail)/.test(lower)) return genEmail(i);
  if (/(phone|mobile|tel)/.test(lower)) return genPhone();
  if (/(name|title|subject)/.test(lower)) return genName();
  if (/(desc|content|remark|memo|note)/.test(lower)) return genDescription();
  if (/(url|link|href)/.test(lower)) return `https://example.com/item/${i + 1}`;
  if (/(tag|labels)/.test(lower)) return Array.from({ length: randInt(1, 3) }, () => pick(TAGS));
  if (/(status|state)/.test(lower)) return pick(['active', 'pending', 'disabled']);
  if (/(city|region)/.test(lower)) return pick(CITIES);
  if (/(company|org)/.test(lower)) return genCompany();
  if (/(id$|^id|_id|code)/.test(lower)) return i + 1;
  return `${pick(TAGS)}-${i + 1}`;
}

const ENTITY_PRESETS = [
  { test: /(用户|员工|成员|user|staff|employee)/i, fields: ['id', 'name', 'email', 'phone', 'department', 'role', 'status', 'createdAt'] },
  { test: /(订单|order|交易|trade)/i, fields: ['orderNo', 'customer', 'amount', 'channel', 'status', 'createdAt'] },
  { test: /(商品|产品|product|goods|sku)/i, fields: ['id', 'name', 'category', 'price', 'stock', 'status', 'createdAt'] },
  { test: /(文章|帖子|资讯|article|post|blog)/i, fields: ['id', 'title', 'author', 'views', 'tags', 'createdAt'] },
  { test: /(工单|任务|task|ticket)/i, fields: ['id', 'title', 'assignee', 'priority', 'status', 'createdAt'] },
  { test: /(客户|customer|clients?)/i, fields: ['id', 'company', 'contact', 'phone', 'city', 'status', 'createdAt'] },
];

function detectFields(prompt) {
  const explicit = prompt.match(/(?:字段|包含|columns?|fields?|属性)[:：\s]*([A-Za-z_][A-Za-z0-9_]*(?:\s*[,，、\s]\s*[A-Za-z_][A-Za-z0-9_]*)+)/i);
  if (explicit) {
    return explicit[1].split(/[,，、\s]+/).filter(Boolean).slice(0, 30);
  }
  const list = prompt.match(/([A-Za-z_][A-Za-z0-9_]*(?:\s*[,，、]\s*[A-Za-z_][A-Za-z0-9_]*)+)/);
  if (list) {
    const fields = list[1].split(/[,，、\s]+/).filter((t) => /^[A-Za-z_][A-Za-z0-9_]*$/.test(t));
    if (fields.length >= 2) return fields.slice(0, 30);
  }
  for (const preset of ENTITY_PRESETS) {
    if (preset.test.test(prompt)) return preset.fields.slice();
  }
  return ['id', 'name', 'description', 'status', 'createdAt'];
}

function detectCount(prompt) {
  const m = prompt.match(/(\d+)\s*(条|个|行|位|款|项|records?|rows?|items?)/i);
  if (m) return Math.min(Math.max(Number(m[1]), 1), 100);
  return 10;
}

export function generateMockData(prompt = '', count) {
  const n = Math.min(Math.max(Number(count) || detectCount(prompt), 1), 100);
  const fields = detectFields(prompt);
  const records = [];
  for (let i = 0; i < n; i++) {
    const row = {};
    for (const f of fields) row[f] = generateByField(f, i);
    records.push(row);
  }
  return { records, fields, source: 'builtin' };
}

function stripFence(text) {
  let t = String(text).trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) t = fence[1].trim();
  const start = Math.min(
    ...[t.indexOf('['), t.indexOf('{')].filter((x) => x >= 0)
  );
  if (Number.isFinite(start) && start > 0) t = t.slice(start);
  return t;
}

async function generateWithLLM(prompt, count, llm) {
  const base = String(llm.baseUrl).replace(/\/+$/, '');
  const url = base.endsWith('/chat/completions') ? base : base + '/chat/completions';
  const headers = { 'content-type': 'application/json' };
  if (llm.apiKey) headers.authorization = 'Bearer ' + llm.apiKey;

  const instructions = [
    '你是 Mock 数据生成器。',
    `根据用户描述生成 ${count} 条 JSON 对象数组。`,
    '要求：字段命名使用英文 camelCase；值要符合中文业务语境、真实自然；日期使用 "YYYY-MM-DD HH:mm:ss"。',
    '只输出 JSON 数组本身，不要任何解释、不要 Markdown 代码块。',
  ].join('\n');

  const res = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: llm.model,
      temperature: 0.8,
      messages: [
        { role: 'system', content: instructions },
        { role: 'user', content: prompt || '生成一批示例数据' },
      ],
    }),
    signal: AbortSignal.timeout(45000),
  });

  const text = await res.text();
  if (!res.ok) throw new Error(`大模型返回 HTTP ${res.status}: ${text.slice(0, 200)}`);
  const data = JSON.parse(text);
  const content = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  if (!content) throw new Error('大模型响应为空');

  let parsed;
  try {
    parsed = JSON.parse(stripFence(content));
  } catch {
    throw new Error('大模型输出不是合法 JSON');
  }
  if (!Array.isArray(parsed) && parsed && typeof parsed === 'object') {
    const arr = Object.values(parsed).find((v) => Array.isArray(v));
    if (arr) parsed = arr;
  }
  if (!Array.isArray(parsed)) throw new Error('大模型输出不是数组');
  return parsed.filter((x) => x && typeof x === 'object' && !Array.isArray(x));
}

/**
 * AI 生成 Mock 数据：配置了大模型则调用，否则使用内置生成器。
 */
export async function generateMock({ prompt = '', count } = {}) {
  const settings = getSettings();
  const llm = settings.llm || {};
  const n = Math.min(Math.max(Number(count) || detectCount(prompt), 1), 100);

  if (llm.baseUrl && llm.model) {
    try {
      const records = await generateWithLLM(prompt, n, llm);
      if (!records.length) throw new Error('大模型未返回有效记录');
      return { records, source: 'llm', fields: Object.keys(records[0]) };
    } catch (err) {
      const fallback = generateMockData(prompt, n);
      return {
        ...fallback,
        notice: `大模型调用失败（${err.message}），已回退到内置生成器。`,
      };
    }
  }

  return generateMockData(prompt, n);
}