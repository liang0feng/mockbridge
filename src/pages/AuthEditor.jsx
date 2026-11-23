import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  App as AntApp,
  Button,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Modal,
  Radio,
  Select,
  Switch,
} from 'antd';
import {
  DeleteOutlined,
  KeyOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { api, pretty } from '../api.js';
import { useApi } from '../hooks.js';
import {
  CopyButton,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
  ResultConsole,
} from '../components/index.jsx';
import JsonEditor from '../components/JsonEditor.jsx';

const FALLBACK_AUTH = `async function authenticate(ctx) {
  const token = ctx.headers['x-demo-token'] || ctx.query.token;
  if (token !== (ctx.config.token || 'demo-token')) {
    return { ok: false, status: 401, message: 'token 无效' };
  }
  return { ok: true, identity: { subject: 'demo-client' } };
}`;

function parseJsonText(text, label) {
  if (text === undefined || text === null || String(text).trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} 不是合法的 JSON`);
  }
}

export default function AuthEditor() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();

  const state = useApi(() => (isNew ? Promise.resolve(null) : api.get(`/platform/v1/auth-plugins/${id}`)), [id]);
  const templates = useApi(() => api.get('/platform/v1/scripts/templates'), []);
  const servers = useApi(() => api.get('/platform/v1/mcp-servers'), []);
  const apis = useApi(() => api.get('/platform/v1/apis'), []);

  const initialType = searchParams.get('type') === 'mcp' ? 'mcp' : 'api';
  const [code, setCode] = useState('');
  const [configText, setConfigText] = useState('{}');
  const [headersText, setHeadersText] = useState('{}');
  const [queryText, setQueryText] = useState('{}');
  const [testPath, setTestPath] = useState('/users');
  const [testMethod, setTestMethod] = useState('GET');
  const [testApiId, setTestApiId] = useState(undefined);
  const [testServerId, setTestServerId] = useState(undefined);
  const [result, setResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const [jwtOpen, setJwtOpen] = useState(false);
  const [jwtSubject, setJwtSubject] = useState('demo-user');
  const [jwtSecret, setJwtSecret] = useState('mockbridge-secret');
  const [jwtExpires, setJwtExpires] = useState(3600);
  const [jwtLoading, setJwtLoading] = useState(false);
  const [jwtToken, setJwtToken] = useState('');

  const initializedRef = useRef(false);
  const loadedRef = useRef(null);

  const type = Form.useWatch('type', form) || initialType;
  const name = Form.useWatch('name', form);
  const isSystem = Boolean(state.data?.system);

  useEffect(() => {
    if (!isNew || initializedRef.current || !templates.data) return;
    initializedRef.current = true;
    form.setFieldsValue({ name: '', description: '', enabled: true, type: initialType });
    setCode(initialType === 'mcp' ? templates.data.mcpAuth : templates.data.auth);
    setTestPath(initialType === 'mcp' ? '/mcp/demo' : '/users');
  }, [isNew, templates.data, form, initialType]);

  useEffect(() => {
    const data = state.data;
    if (!data || loadedRef.current === data.id) return;
    loadedRef.current = data.id;
    const cfg = data.defaultConfig || {};
    form.setFieldsValue({
      name: data.name,
      description: data.description,
      type: data.type || 'api',
      enabled: data.enabled !== false,
    });
    setCode(data.code || '');
    setConfigText(pretty(cfg));
    if (cfg.token) setHeadersText(pretty({ authorization: 'Bearer ' + cfg.token }));
    else if (cfg.keys) setHeadersText(pretty({ 'x-api-key': String(cfg.keys).split(',')[0].trim() }));
    else setHeadersText('{}');
    setTestPath(data.type === 'mcp' ? '/mcp/demo' : '/users');
    setResult(null);
    setTestError(null);
  }, [state.data, form]);

  const save = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      if (!/function\s+authenticate/.test(code)) throw new Error('脚本必须实现 authenticate(ctx) 函数');
      const payload = {
        name: values.name,
        description: values.description || '',
        type: values.type,
        enabled: values.enabled !== false,
        code,
        defaultConfig: parseJsonText(configText, '默认配置'),
      };
      if (isNew) {
        const created = await api.post('/platform/v1/auth-plugins', payload);
        message.success('认证插件已创建');
        navigate(`/auth/${created.id}`, { replace: true });
      } else {
        await api.put(`/platform/v1/auth-plugins/${id}`, payload);
        message.success('已保存');
        state.reload(true).catch(() => {});
      }
    } catch (err) {
      if (err?.errorFields) {
        message.warning('请先补全必填项');
        return;
      }
      message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = () => {
    modal.confirm({
      title: '删除这个认证插件？',
      content: '仍被接口或 MCP Server 引用的插件需要先解绑。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api.del(`/platform/v1/auth-plugins/${id}`);
          message.success('已删除');
          navigate('/auth');
        } catch (err) {
          message.error(err.message);
          throw err;
        }
      },
    });
  };

  const runTest = async () => {
    setTesting(true);
    setTestError(null);
    setResult(null);
    try {
      const payload = {
        code,
        name: name || '预览认证',
        type,
        headers: parseJsonText(headersText, '请求头'),
        query: parseJsonText(queryText, '查询参数'),
        method: testMethod,
        path: testPath,
        config: parseJsonText(configText, '默认配置'),
        apiId: testApiId,
        serverId: testServerId,
      };
      const res = await api.post('/platform/v1/scripts/test-auth', payload);
      setResult(res);
    } catch (err) {
      setTestError(err.message);
    } finally {
      setTesting(false);
    }
  };

  const generateJwt = async () => {
    setJwtLoading(true);
    try {
      const res = await api.post('/platform/v1/utils/jwt', {
        subject: jwtSubject,
        secret: jwtSecret,
        expiresIn: jwtExpires,
      });
      setJwtToken(res.token);
      setHeadersText(pretty({ authorization: 'Bearer ' + res.token }));
      message.success('Token 已生成并填入请求头');
    } catch (err) {
      message.error(err.message);
    } finally {
      setJwtLoading(false);
    }
  };

  if (!isNew && state.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在加载认证插件…" />
      </div>
    );
  }

  if (!isNew && state.error) {
    return (
      <div className="page">
        <PageHeader backTo="/auth" backLabel="返回认证 SPI" title="插件不存在" />
        <EmptyState title="无法加载插件" desc={state.error} action={<Button onClick={() => navigate('/auth')}>返回列表</Button>} />
      </div>
    );
  }

  return (
    <div className="page">
      <PageHeader
        backTo="/auth"
        backLabel="返回认证 SPI"
        title={isNew ? '新建认证插件' : name || '认证插件'}
        description="脚本在 Node VM 沙箱中执行；改动即时用于测试，保存后引用它的接口或 MCP Server 立即使用新逻辑。"
        actions={
          <>
            <span className={`chip ${type === 'mcp' ? 'signal' : ''}`}>
              {type === 'mcp' ? 'MCP 认证' : 'API 认证'}
            </span>
            {isSystem && <span className="chip signal">平台内置</span>}
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
              保存
            </Button>
            {!isNew && !isSystem && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [{ key: 'delete', label: '删除插件', icon: <DeleteOutlined />, danger: true }],
                  onClick: ({ key }) => key === 'delete' && remove(),
                }}
              >
                <Button icon={<MoreOutlined />} />
              </Dropdown>
            )}
          </>
        }
      />

      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ type: initialType, enabled: true }}>
        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-body">
            <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 200px 120px', gap: 16 }}>
              <Form.Item name="name" label="插件名称" rules={[{ required: true, message: '请输入名称' }]} style={{ marginBottom: 8 }}>
                <Input placeholder="例如：API Key 白名单" maxLength={60} />
              </Form.Item>
              <Form.Item
                name="type"
                label="适用场景"
                style={{ marginBottom: 8 }}
                extra={!isNew && <span className="hint">已创建的插件不建议切换场景</span>}
              >
                <Radio.Group optionType="button" buttonStyle="solid" disabled={!isNew}>
                  <Radio.Button value="api">API</Radio.Button>
                  <Radio.Button value="mcp">MCP</Radio.Button>
                </Radio.Group>
              </Form.Item>
              <Form.Item name="enabled" label="状态" valuePropName="checked" style={{ marginBottom: 8 }}>
                <Switch checkedChildren="启用" unCheckedChildren="停用" />
              </Form.Item>
            </div>
            <Form.Item name="description" label="描述" style={{ marginBottom: 0 }}>
              <Input placeholder="校验什么凭据？适用于哪些接口？" maxLength={200} />
            </Form.Item>
          </div>
        </div>
      </Form>

      <div className="split">
        <Panel
          title="认证脚本"
          sub="JavaScript · authenticate(ctx)"
          extra={
            <Button
              size="small"
              onClick={() => setCode(type === 'mcp' ? templates.data?.mcpAuth || '' : templates.data?.auth || FALLBACK_AUTH)}
            >
              载入模板
            </Button>
          }
        >
          <JsonEditor
            value={code}
            onChange={setCode}
            language="javascript"
            height={520}
            filename={`auth-${id || 'new'}.js`}
            options={{ lineNumbers: true }}
          />
          <div className="hint" style={{ marginTop: 10 }}>
            <code>ctx</code> 提供 headers / query / body / method / path / config
            {type === 'mcp' ? ' / server' : ' / api'}。返回 <code>{'{ ok: true, identity }'}</code> 放行；
            返回 <code>{'{ ok: false, status, message }'}</code> 拒绝。
          </div>
        </Panel>

        <div className="stack">
          <Panel
            title="认证测试"
            sub="使用当前脚本"
            extra={
              <Button size="small" icon={<KeyOutlined />} onClick={() => setJwtOpen(true)}>
                生成 JWT
              </Button>
            }
          >
            <div className="section-label">请求头（JSON）</div>
            <JsonEditor value={headersText} onChange={setHeadersText} height={104} filename="headers.json" />
            <div style={{ display: 'grid', gridTemplateColumns: '110px minmax(0,1fr)', gap: 10, marginTop: 12 }}>
              <div>
                <div className="section-label">方法</div>
                <Select value={testMethod} onChange={setTestMethod} options={['GET', 'POST', 'PUT', 'DELETE'].map((m) => ({ value: m, label: m }))} style={{ width: '100%' }} />
              </div>
              <div>
                <div className="section-label">路径</div>
                <Input value={testPath} onChange={(e) => setTestPath(e.target.value)} className="mono" />
              </div>
            </div>
            <div className="section-label" style={{ marginTop: 12 }}>查询参数（JSON）</div>
            <JsonEditor value={queryText} onChange={setQueryText} height={80} filename="query.json" />
            <div className="section-label" style={{ marginTop: 12 }}>默认配置（JSON）</div>
            <JsonEditor value={configText} onChange={setConfigText} height={110} filename="plugin-config.json" />
            <div className="section-label" style={{ marginTop: 12 }}>{type === 'mcp' ? '关联 MCP Server（可选）' : '关联 API（可选）'}</div>
            {type === 'mcp' ? (
              <Select
                allowClear
                placeholder="提供 ctx.server"
                value={testServerId}
                onChange={setTestServerId}
                options={(servers.data || []).map((s) => ({ value: s.id, label: s.name }))}
                style={{ width: '100%' }}
              />
            ) : (
              <Select
                allowClear
                placeholder="提供 ctx.api"
                value={testApiId}
                onChange={setTestApiId}
                options={(apis.data || []).map((a) => ({ value: a.id, label: `${a.method} ${a.path} · ${a.name}` }))}
                style={{ width: '100%' }}
              />
            )}
            <div className="row-between" style={{ marginTop: 14 }}>
              <span className="hint">返回 identity 表示通过</span>
              <Button type="primary" icon={<PlayCircleOutlined />} onClick={runTest} loading={testing}>
                运行测试
              </Button>
            </div>
          </Panel>

          <ResultConsole result={result} error={testError} loading={testing} title="认证结果" />
        </div>
      </div>

      <Panel title="上下文与工具" sub="沙箱注入" style={{ marginTop: 20 }}>
        <div className="card-grid">
          <div className="tool-card">
            <div className="mono" style={{ fontSize: 12.5, marginBottom: 6 }}>ctx.headers / ctx.query</div>
            <div className="hint">请求头与查询参数已统一转为小写键名，值保持原样。</div>
          </div>
          <div className="tool-card">
            <div className="mono" style={{ fontSize: 12.5, marginBottom: 6 }}>ctx.config</div>
            <div className="hint">插件默认配置与被引用处配置合并后的结果。</div>
          </div>
          <div className="tool-card">
            <div className="mono" style={{ fontSize: 12.5, marginBottom: 6 }}>utils / crypto</div>
            <div className="hint">
              提供 hmacSha256、sha256、base64UrlEncode/Decode、uuid、timestamp 等，方便实现签名与 JWT 校验。
            </div>
          </div>
        </div>
      </Panel>

      <Modal
        title="生成 HS256 测试 Token"
        open={jwtOpen}
        onCancel={() => setJwtOpen(false)}
        onOk={generateJwt}
        okText="生成并填入请求头"
        confirmLoading={jwtLoading}
        width={560}
      >
        <div className="hint" style={{ marginBottom: 14 }}>
          与内置 JWT 插件使用同一密钥即可验证签名流程。生成后会写入上方请求头。
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <div className="section-label">subject</div>
            <Input value={jwtSubject} onChange={(e) => setJwtSubject(e.target.value)} />
          </div>
          <div>
            <div className="section-label">secret</div>
            <Input value={jwtSecret} onChange={(e) => setJwtSecret(e.target.value)} />
          </div>
        </div>
        <div style={{ marginTop: 12 }}>
          <div className="section-label">有效期（秒）</div>
          <InputNumber min={60} value={jwtExpires} onChange={setJwtExpires} style={{ width: 160 }} />
        </div>
        {jwtToken && (
          <div style={{ marginTop: 14 }}>
            <div className="section-label">Token</div>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <Input.TextArea value={jwtToken} readOnly rows={3} className="mono" style={{ fontSize: 11 }} />
              <CopyButton text={jwtToken} label="复制" />
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}