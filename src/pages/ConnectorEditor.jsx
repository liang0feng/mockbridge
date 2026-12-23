import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  App as AntApp,
  Button,
  Dropdown,
  Form,
  Input,
  Switch,
} from 'antd';
import { DeleteOutlined, MoreOutlined, PlayCircleOutlined, SaveOutlined } from '@ant-design/icons';
import { api, pretty } from '../api.js';
import { useApi } from '../hooks.js';
import {
  EmptyState,
  FormGrid,
  LoadingBlock,
  PageHeader,
  Panel,
  ResultConsole,
} from '../components/index.jsx';
import JsonEditor from '../components/JsonEditor.jsx';
import ScriptReferencePanel from '../modules/script/ScriptReferencePanel.jsx';

const FALLBACK_TEMPLATE = `// 连接器脚本：实现 buildRequest(ctx) 即可接入任意 HTTP 接口
// 可选：fetchToken(ctx) -> { token, ttl }；parseResponse(ctx, res) -> 任意结果
// 注入工具：http.request / utils.hmacSha256 / utils.base64Encode / log

async function buildRequest(ctx) {
  return {
    url: '/upstream/weather',
    method: 'GET',
    query: { city: ctx.request.query.city || '北京' },
    timeout: 8000
  };
}

async function parseResponse(ctx, res) {
  return { upstreamStatus: res.status, data: res.data };
}`;

function parseJsonText(text, label) {
  if (text === undefined || text === null || String(text).trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} 不是合法的 JSON`);
  }
}

function functionsIn(code = '') {
  const list = [];
  if (/function\s+buildRequest/.test(code)) list.push('buildRequest');
  if (/function\s+fetchToken/.test(code)) list.push('fetchToken');
  if (/function\s+parseResponse/.test(code)) list.push('parseResponse');
  return list;
}

export default function ConnectorEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();
  const headerName = Form.useWatch('name', form);

  const state = useApi(() => (isNew ? Promise.resolve(null) : api.get(`/platform/v1/connectors/${id}`)), [id]);
  const templates = useApi(() => api.get('/platform/v1/scripts/templates'), []);

  const [code, setCode] = useState('');
  const [configText, setConfigText] = useState('{}');
  const [requestText, setRequestText] = useState(
    pretty({ method: 'GET', path: '/demo', query: { keyword: 'mockbridge' } })
  );
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadedRef = useRef(null);
  const initializedRef = useRef(false);

  useEffect(() => {
    if (!isNew || initializedRef.current || !templates.data) return;
    initializedRef.current = true;
    form.setFieldsValue({ name: '', description: '', enabled: true });
    setCode(templates.data.connector || FALLBACK_TEMPLATE);
  }, [isNew, templates.data, form]);

  useEffect(() => {
    const data = state.data;
    if (!data || loadedRef.current === data.id) return;
    loadedRef.current = data.id;
    form.setFieldsValue({
      name: data.name,
      description: data.description,
      enabled: data.enabled !== false,
    });
    setCode(data.code || '');
    setConfigText(pretty(data.config || {}));
    setTestResult(null);
    setTestError(null);
  }, [state.data, form]);

  const save = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      if (!/function\s+buildRequest/.test(code)) {
        throw new Error('脚本必须实现 buildRequest(ctx) 函数');
      }
      const payload = {
        name: values.name,
        description: values.description || '',
        enabled: values.enabled !== false,
        code,
        config: parseJsonText(configText, '连接器配置'),
      };
      if (isNew) {
        const created = await api.post('/platform/v1/connectors', payload);
        message.success('连接器已创建');
        navigate(`/connectors/${created.id}`, { replace: true });
      } else {
        await api.put(`/platform/v1/connectors/${id}`, payload);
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
      title: '删除这个连接器？',
      content: '正在使用它的接口会阻止删除，需要先解绑。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api.del(`/platform/v1/connectors/${id}`);
          message.success('已删除');
          navigate('/connectors');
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
    setTestResult(null);
    try {
      const request = parseJsonText(requestText, '测试请求');
      const config = parseJsonText(configText, '连接器配置');
      const res = await api.post('/platform/v1/scripts/test-connector', {
        code,
        connectorId: id,
        request,
        config,
      });
      setTestResult(res);
    } catch (err) {
      setTestError(err.message);
    } finally {
      setTesting(false);
    }
  };

  const loadTemplate = () => {
    const apply = () => {
      setCode(templates.data?.connector || FALLBACK_TEMPLATE);
      message.success('已载入模板');
    };
    if (!code.trim()) return apply();
    modal.confirm({
      title: '用官方模板替换当前脚本？',
      content: '当前编辑器内容会被覆盖，未保存的修改会丢失。',
      okText: '替换',
      okButtonProps: { danger: true },
      onOk: apply,
    });
  };

  if (!isNew && state.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在加载连接器…" />
      </div>
    );
  }

  if (!isNew && state.error) {
    return (
      <div className="page">
        <PageHeader backTo="/connectors" backLabel="返回连接器" title="连接器不存在" />
        <EmptyState title="无法加载连接器" desc={state.error} action={<Button onClick={() => navigate('/connectors')}>返回列表</Button>} />
      </div>
    );
  }

  const fns = functionsIn(code);

  return (
    <div className="page">
      <PageHeader
        backTo="/connectors"
        backLabel="返回连接器"
        title={isNew ? '新建连接器' : headerName || '连接器脚本'}
        description="脚本运行在 Node VM 沙箱中。修改后即时用于调试，保存后接口才会使用新版本。"
        actions={
          <>
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
              保存
            </Button>
            {!isNew && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [{ key: 'delete', label: '删除连接器', icon: <DeleteOutlined />, danger: true }],
                  onClick: ({ key }) => key === 'delete' && remove(),
                }}
              >
                <Button icon={<MoreOutlined />} />
              </Dropdown>
            )}
          </>
        }
      />

      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ enabled: true }}>
        <div className="panel" style={{ marginBottom: 20 }}>
          <div className="panel-body">
            <FormGrid columns={3}>
              <Form.Item name="name" className="form-span-2" label="连接器名称" rules={[{ required: true, message: '请输入名称' }]}>
                <Input placeholder="例如：CRM 客户查询" maxLength={60} />
              </Form.Item>
              <Form.Item name="enabled" label="状态" valuePropName="checked">
                <Switch checkedChildren="启用" unCheckedChildren="停用" />
              </Form.Item>
            </FormGrid>
            <Form.Item name="description" label="描述" style={{ marginBottom: 0 }}>
              <Input placeholder="调用哪个系统？负责哪些认证与字段转换？" maxLength={200} />
            </Form.Item>
          </div>
        </div>
      </Form>

      <div className="split">
        <Panel
          title="脚本"
          sub="JavaScript · 在线编辑"
          extra={
            <>
              {fns.map((fn) => (
                <span key={fn} className="chip mono">
                  {fn}
                </span>
              ))}
              <Button size="small" onClick={loadTemplate}>
                载入模板
              </Button>
            </>
          }
        >
          <JsonEditor
            value={code}
            onChange={setCode}
            language="javascript"
            height={540}
            filename={`connector-${id || 'new'}.js`}
            options={{ lineNumbers: true }}
          />
          <div className="hint" style={{ marginTop: 10 }}>
            平台注入 <code>http.request</code>、<code>utils.hmacSha256</code>、<code>utils.base64Encode</code>、
            <code>utils.uuid</code>、<code>log()</code>。相对地址会以平台地址补全。
          </div>
        </Panel>

        <div className="stack">
          <Panel title="运行调试" sub="使用当前编辑器内容">
            <div className="section-label">测试请求（JSON）</div>
            <JsonEditor value={requestText} onChange={setRequestText} height={150} filename="test-request.json" />
            <div className="section-label" style={{ marginTop: 12 }}>
              连接器配置（JSON）
            </div>
            <JsonEditor value={configText} onChange={setConfigText} height={120} filename="connector-config.json" />
            <div className="row-between" style={{ marginTop: 14 }}>
              <span className="hint">会真实发起上游请求</span>
              <Button type="primary" icon={<PlayCircleOutlined />} onClick={runTest} loading={testing}>
                运行
              </Button>
            </div>
          </Panel>

          <ResultConsole result={testResult} error={testError} loading={testing} title="连接器输出" />
          <ScriptReferencePanel kind="connector" />
        </div>
      </div>

      <Panel title="脚本契约" sub="三个可选入口" style={{ marginTop: 20 }}>
        <div className="card-grid">
          <div className="tool-card">
            <div className="mono" style={{ fontSize: 12.5, marginBottom: 6 }}>buildRequest(ctx)</div>
            <div className="hint">
              必需。返回 <code>{'{ url, method, headers, query, body, timeout }'}</code>，平台负责真正的 HTTP 调用。
            </div>
          </div>
          <div className="tool-card">
            <div className="mono" style={{ fontSize: 12.5, marginBottom: 6 }}>fetchToken(ctx)</div>
            <div className="hint">
              可选。返回 <code>{'{ token, ttl }'}</code>，平台按 ttl 缓存，结果注入 <code>ctx.token</code>。
            </div>
          </div>
          <div className="tool-card">
            <div className="mono" style={{ fontSize: 12.5, marginBottom: 6 }}>parseResponse(ctx, res)</div>
            <div className="hint">
              可选。入参是 <code>{'{ status, headers, data, text }'}</code>，返回值就是接口输出。
            </div>
          </div>
        </div>
        <div className="hint" style={{ marginTop: 14 }}>
          <code>ctx.request</code> 包含 method / path / query / body / headers / params；<code>ctx.config</code> 是合并后的连接器配置；
          <code>ctx.token</code> 为 fetchToken 的结果；<code>ctx.auth</code> 是入站认证的 identity。
        </div>
      </Panel>
    </div>
  );
}
