import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  App as AntApp,
  Alert,
  Button,
  Dropdown,
  Form,
  Input,
  Select,
  Switch,
} from 'antd';
import {
  ApiOutlined,
  DeleteOutlined,
  MoreOutlined,
  PlayCircleOutlined,
  SaveOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { api, pretty } from '../api.js';
import { useApi } from '../hooks.js';
import { PUBLIC_BASE_URL } from '../base-path.js';
import {
  CopyBlock,
  CopyButton,
  DataTable,
  EmptyState,
  FormGrid,
  JsonPreview,
  LoadingBlock,
  MethodBadge,
  PageHeader,
  Panel,
  ResultConsole,
} from '../components/index.jsx';
import JsonEditor from '../components/JsonEditor.jsx';

function parseJsonText(text, label) {
  if (text === undefined || text === null || String(text).trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} 不是合法的 JSON`);
  }
}

function slugifyClient(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[\s./]+/g, '-')
    .replace(/[^a-z0-9-_]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

export default function McpEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();

  const state = useApi(() => (isNew ? Promise.resolve(null) : api.get(`/platform/v1/mcp-servers/${id}`)), [id]);
  const apis = useApi(() => api.get('/platform/v1/apis'), []);
  const authPlugins = useApi(() => api.get('/platform/v1/auth-plugins?type=mcp'), []);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const platformSpec = useApi(() => api.get('/platform/v1/spec'), []);

  const [apiIds, setApiIds] = useState([]);
  const [platformEndpointIds, setPlatformEndpointIds] = useState([]);
  const [authConfigText, setAuthConfigText] = useState('{}');
  const [headersText, setHeadersText] = useState('{}');
  const [testTool, setTestTool] = useState(undefined);
  const [argsText, setArgsText] = useState('{}');
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadedRef = useRef(null);
  const name = Form.useWatch('name', form);
  const slug = Form.useWatch('slug', form);
  const [authPluginId, setAuthPluginId] = useState(null);

  useEffect(() => {
    if (!isNew) return;
    form.setFieldsValue({ name: '', slug: '', description: '', enabled: true });
  }, [isNew, form]);

  useEffect(() => {
    const data = state.data;
    if (!data || loadedRef.current === data.id) return;
    loadedRef.current = data.id;
    form.setFieldsValue({
      name: data.name,
      slug: data.slug,
      description: data.description,
      enabled: data.enabled !== false,
    });
    setAuthPluginId(data.authPluginId || null);
    setApiIds(data.apiIds || []);
    setPlatformEndpointIds(data.platformEndpointIds || []);
    setAuthConfigText(pretty(data.authConfig || {}));
    const token = data.authConfig?.token || 'mcp-demo-token';
    setHeadersText(pretty({ Authorization: 'Bearer ' + token }));
    setTestResult(null);
    setTestError(null);
  }, [state.data, form]);

  const tools = state.data?.tools || [];
  const apiMap = useMemo(() => {
    const map = new Map();
    (apis.data || []).forEach((a) => map.set(a.id, a));
    return map;
  }, [apis.data]);
  const platformEndpointOptions = useMemo(
    () =>
      (platformSpec.data?.endpoints || []).map((endpoint) => ({
        value: endpoint.id,
        label: `${endpoint.group} · ${endpoint.method} ${endpoint.path}`,
        endpoint,
      })),
    [platformSpec.data]
  );

  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;
  const slugValue = slug || state.data?.slug || 'your-server';
  const endpoint = `${baseUrl}/mcp/${slugValue}`;

  const configSnippet = useMemo(() => {
    let cfg = {};
    try {
      cfg = JSON.parse(authConfigText);
    } catch {
      cfg = {};
    }
    const token = cfg.token || 'mcp-demo-token';
    return pretty({
      mcpServers: {
        [slugValue]: {
          type: 'http',
          url: endpoint,
          headers: { Authorization: 'Bearer ' + token },
        },
      },
    });
  }, [authConfigText, slugValue, endpoint]);

  const save = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      const payload = {
        name: values.name,
        slug: values.slug,
        description: values.description || '',
        enabled: values.enabled !== false,
        apiIds,
        platformEndpointIds,
        authPluginId: authPluginId || null,
        authConfig: parseJsonText(authConfigText, 'MCP 认证配置'),
      };
      if (isNew) {
        const created = await api.post('/platform/v1/mcp-servers', payload);
        message.success('MCP Server 已创建');
        navigate(`/servers/${created.id}`, { replace: true });
      } else {
        await api.put(`/platform/v1/mcp-servers/${id}`, payload);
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
      title: '删除这个 MCP Server？',
      content: '端点会立即失效，已连接的客户端需要移除配置。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/mcp-servers/${id}`);
        message.success('已删除');
        navigate('/servers');
      },
    });
  };

  const runTest = async (withTool) => {
    setTesting(true);
    setTestError(null);
    setTestResult(null);
    try {
      const payload = {
        headers: parseJsonText(headersText, '请求头'),
        toolName: withTool ? testTool : undefined,
        args: withTool ? parseJsonText(argsText, '工具参数') : undefined,
      };
      if (withTool && !testTool) throw new Error('请先选择一个工具');
      const res = await api.post(`/platform/v1/mcp-servers/${id}/test`, payload);
      if (!res.ok) {
        setTestError(res.error || 'MCP 连通性检查失败');
      } else {
        setTestResult(res);
      }
    } catch (err) {
      setTestError(err.message);
    } finally {
      setTesting(false);
    }
  };

  if (!isNew && state.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在加载 MCP Server…" />
      </div>
    );
  }

  if (!isNew && state.error) {
    return (
      <div className="page">
        <PageHeader backTo="/servers" backLabel="返回 MCP" title="MCP Server 不存在" />
        <EmptyState title="无法加载" desc={state.error} action={<Button onClick={() => navigate('/servers')}>返回列表</Button>} />
      </div>
    );
  }

  const toolColumns = [
    {
      title: '工具名',
      dataIndex: 'name',
      width: 180,
      render: (v) => <span className="mono" style={{ fontSize: 12 }}>{v}</span>,
    },
    {
      title: '来源',
      dataIndex: 'apiId',
      width: 220,
      render: (apiId, row) => {
        if (row.type === 'platform') {
          return (
            <span className="row" style={{ gap: 6 }}>
              <span className="chip signal">平台 API</span>
              <span className="small muted">{row.group}</span>
            </span>
          );
        }
        const target = apiMap.get(apiId);
        return target ? target.name : <span className="faint">已删除</span>;
      },
    },
    {
      title: '请求',
      key: 'req',
      width: 260,
      render: (_, row) => (
        <div className="method-cell">
          <MethodBadge method={row.method} />
          <span className="path">{row.path}</span>
        </div>
      ),
    },
    {
      title: '必填参数',
      key: 'required',
      render: (_, row) =>
        row.inputSchema?.required?.length ? (
          <span className="row" style={{ gap: 6 }}>
            {row.inputSchema.required.map((key) => (
              <span className="chip mono" key={key}>
                {key}
              </span>
            ))}
          </span>
        ) : (
          <span className="faint small">无</span>
        ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        backTo="/servers"
        backLabel="返回 MCP Server"
        title={isNew ? '新建 MCP Server' : name || 'MCP Server'}
        description="一个端点暴露一组工具。工具调用会复用 API 的 Mock 数据或连接器逻辑，入站认证由 MCP 认证插件处理。"
        actions={
          <>
            {state.data?.system && <span className="chip">平台预置</span>}
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
              保存
            </Button>
            {!isNew && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'delete',
                      label: state.data?.system ? '平台预置不可删除' : '删除 Server',
                      icon: <DeleteOutlined />,
                      danger: !state.data?.system,
                      disabled: Boolean(state.data?.system),
                    },
                  ],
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
        <Panel title="基本信息" style={{ marginBottom: 20 }}>
          <FormGrid columns={3}>
            <Form.Item name="name" label="名称" rules={[{ required: true, message: '请输入名称' }]}>
              <Input placeholder="例如：用户中心 MCP" maxLength={60} />
            </Form.Item>
            <Form.Item
              name="slug"
              label="端点 slug"
              rules={[{ pattern: /^[a-z0-9][a-z0-9-_]{1,48}$/, message: '仅小写字母、数字、- 和 _，以字母或数字开头' }]}
              extra={
                <span className="hint">
                  端点 <code>/mcp/{slugValue}</code> ·{' '}
                  <a
                    onClick={(e) => {
                      e.preventDefault();
                  if (state.data?.system) return;
                      form.setFieldValue('slug', slugifyClient(form.getFieldValue('name')));
                    }}
                    href="#"
                  >
                    由名称生成
                  </a>
                </span>
              }
            >
              <Input
                addonBefore="/mcp/"
                placeholder="user-center"
                className="mono"
                disabled={Boolean(state.data?.system)}
              />
            </Form.Item>
            <Form.Item name="enabled" label="状态" valuePropName="checked">
              <Switch checkedChildren="启用" unCheckedChildren="停用" />
            </Form.Item>
          </FormGrid>
          <Form.Item name="description" label="描述" style={{ marginBottom: 0 }}>
            <Input.TextArea rows={2} placeholder="这个 Server 给 Agent 提供什么能力？" maxLength={240} showCount />
          </Form.Item>
        </Panel>
      </Form>

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <div className="stack">
          <Panel
            title="开放的 API"
            sub={`${apiIds.length} 个业务 API · ${platformEndpointIds.length} 个平台 API`}
            extra={
              <>
                <Button size="small" onClick={() => setApiIds((apis.data || []).filter((a) => a.enabled !== false).map((a) => a.id))}>
                  全选
                </Button>
                <Button size="small" onClick={() => setApiIds([])}>
                  清空
                </Button>
              </>
            }
          >
            <Select
              mode="multiple"
              placeholder="选择要开放为工具的 API"
              value={apiIds}
              onChange={setApiIds}
              style={{ width: '100%' }}
              optionFilterProp="label"
              options={(apis.data || []).map((a) => ({
                value: a.id,
                label: `${a.name} · ${a.method} ${a.path}${a.enabled === false ? '（停用）' : ''}`,
              }))}
            />
            <div className="hint" style={{ marginTop: 10 }}>
              每个 API 生成一个工具。工具名优先使用 API 上配置的 toolName，入参 Schema 自动推断；保存后工具列表刷新。
            </div>
            <div className="section-label" style={{ marginTop: 18 }}>平台 API</div>
            <Select
              mode="multiple"
              placeholder="选择 platform/v1 下的平台 API"
              value={platformEndpointIds}
              onChange={setPlatformEndpointIds}
              style={{ width: '100%' }}
              optionFilterProp="label"
              options={platformEndpointOptions}
            />
            <div className="hint" style={{ marginTop: 10 }}>
              平台 API 来自开放能力规范中的 <code>/platform/v1</code> 端点；每个端点生成一个独立工具，可用于 AI 管理文档、接口、连接器、认证、权限等平台资源。
            </div>
          </Panel>

          <Panel title="工具预览" sub={`${tools.length} 个`} flush>
            {tools.length ? (
              <DataTable
                dataSource={tools}
                columns={toolColumns}
                rowKey="name"
                size="middle"
                expandable={{
                  expandedRowRender: (row) => <JsonPreview value={row.inputSchema} />,
                  rowExpandable: (row) => Boolean(row.inputSchema),
                }}
              />
            ) : (
              <EmptyState title="还没有工具" desc="选择至少一个 API 并保存，工具列表会出现在这里。" />
            )}
          </Panel>
        </div>

        <div className="stack">
          <Panel title="端点" sub="Streamable HTTP · 无状态">
            <div className="callout">
              <div className="row-between">
                <span className="mono" style={{ fontSize: 12, wordBreak: 'break-all' }}>{endpoint}</span>
                <CopyButton text={endpoint} label="复制" />
              </div>
            </div>
            <div className="section-label" style={{ marginTop: 16 }}>客户端配置示例</div>
            <CopyBlock code={configSnippet} label="claude_desktop_config.json" />
          </Panel>

          <Panel title="MCP 认证" sub="未选择插件时公开访问">
            <div className="section-label">认证插件</div>
            <Select
              allowClear
              style={{ width: '100%', marginBottom: 12 }}
              placeholder="公开访问（无认证）"
              value={authPluginId}
              options={(authPlugins.data || []).map((p) => ({
                value: p.id,
                label: `${p.name}${p.enabled === false ? '（已停用）' : ''}`,
              }))}
              onChange={(value) => {
                setAuthPluginId(value || null);
                const plugin = (authPlugins.data || []).find((p) => p.id === value);
                setAuthConfigText(pretty(plugin?.defaultConfig || {}));
                const token = plugin?.defaultConfig?.token;
                if (token) setHeadersText(pretty({ Authorization: 'Bearer ' + token }));
              }}
            />
            <div className="section-label">认证配置（JSON）</div>
            <JsonEditor value={authConfigText} onChange={setAuthConfigText} height={140} filename="mcp-auth-config.json" />
            <div className="hint" style={{ marginTop: 10 }}>
              MCP 认证走同一套 SPI：<code>authenticate(ctx)</code>，ctx 中会带 <code>server</code>。
            </div>
          </Panel>
        </div>
      </div>

      <Panel title="连通性测试" sub="通过官方 MCP Client 走真实 HTTP 链路">
        {isNew ? (
          <Alert type="warning" showIcon message="保存 Server 后即可测试连通性。" />
        ) : (
          <div className="split">
            <div>
              <div className="section-label">请求头（JSON）</div>
              <JsonEditor value={headersText} onChange={setHeadersText} height={100} filename="headers.json" />
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) minmax(0,1fr)', gap: 12, marginTop: 12 }}>
                <div>
                  <div className="section-label">调用工具（可选）</div>
                  <Select
                    allowClear
                    style={{ width: '100%' }}
                    placeholder="只检测连通性则留空"
                    value={testTool}
                    onChange={setTestTool}
                    options={tools.map((t) => ({ value: t.name, label: t.name }))}
                  />
                </div>
                <div>
                  <div className="section-label">工具参数（JSON）</div>
                  <JsonEditor value={argsText} onChange={setArgsText} height={90} filename="args.json" />
                </div>
              </div>
              <div className="row-between" style={{ marginTop: 14 }}>
                <span className="hint">使用已保存的 slug 与认证配置</span>
                <div className="row">
                  <Button icon={<ApiOutlined />} onClick={() => runTest(false)} loading={testing}>
                    检测连通性
                  </Button>
                  <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => runTest(true)} loading={testing}>
                    调用工具
                  </Button>
                </div>
              </div>
            </div>
            <div>
              <ResultConsole
                result={
                  testResult
                    ? { status: 200, body: { tools: testResult.tools, callResult: testResult.callResult } }
                    : null
                }
                error={testError}
                loading={testing}
                title="MCP 检查结果"
                emptyText="点击检测连通性，会先用 initialize 握手，再列出工具。"
              />
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
