import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import {
  Alert,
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
  Tabs,
  Upload,
} from 'antd';
import {
  DeleteOutlined,
  DownOutlined,
  EyeOutlined,
  FileExcelOutlined,
  FormatPainterOutlined,
  MoreOutlined,
  RobotOutlined,
  SaveOutlined,
  SendOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import * as XLSX from 'xlsx';
import { api, METHOD_OPTIONS, pretty } from '../api.js';
import { useApi } from '../hooks.js';
import { PUBLIC_BASE_URL } from '../base-path.js';
import {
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
import ScriptReferencePanel from '../modules/script/ScriptReferencePanel.jsx';

function parseJsonText(text, label) {
  if (text === undefined || text === null || String(text).trim() === '') return {};
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`${label} 不是合法的 JSON`);
  }
}

const STARTER = [{ id: 1, name: '示例数据', status: 'active', createdAt: '2026-11-23 10:00:00' }];
const SCRIPT_STARTER = `// 脚本 API：实现 handle(ctx)
// 返回任意 JSON；也可以返回 { status, body, headers }

async function handle(ctx) {
  const keyword = ctx.request.query.keyword || '';
  const rows = [
    { id: 1, name: '示例记录 A', status: 'active' },
    { id: 2, name: '示例记录 B', status: 'active' }
  ];
  log('keyword:', keyword);
  return {
    keyword,
    count: rows.length,
    items: rows.filter((row) => !keyword || row.name.includes(keyword))
  };
}`;

export default function ApiEditor() {
  const { id } = useParams();
  const isNew = !id;
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();

  const apiState = useApi(() => (isNew ? Promise.resolve(null) : api.get(`/platform/v1/apis/${id}`)), [id]);
  const connectors = useApi(() => api.get('/platform/v1/connectors'), []);
  const authPlugins = useApi(() => api.get('/platform/v1/auth-plugins?type=api'), []);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const templates = useApi(() => api.get('/platform/v1/scripts/templates'), []);

  const [tab, setTab] = useState('basic');
  const [datasetText, setDatasetText] = useState(pretty(STARTER));
  const [scriptCode, setScriptCode] = useState(SCRIPT_STARTER);
  const [scriptConfigText, setScriptConfigText] = useState('{}');
  const [authConfigText, setAuthConfigText] = useState('{}');
  const [connectorConfigText, setConnectorConfigText] = useState('{}');
  const [mcpSchemaText, setMcpSchemaText] = useState('');
  const [saving, setSaving] = useState(false);
  const loadedIdRef = useRef(null);

  const [aiOpen, setAiOpen] = useState(false);
  const [aiPrompt, setAiPrompt] = useState('生成 8 条用户数据，字段：id,name,email,phone,department,status,createdAt');
  const [aiCount, setAiCount] = useState(8);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiResult, setAiResult] = useState(null);

  const [excelOpen, setExcelOpen] = useState(false);
  const [excelPreview, setExcelPreview] = useState(null);

  const [debugQuery, setDebugQuery] = useState('{}');
  const [debugHeaders, setDebugHeaders] = useState('{}');
  const [debugBody, setDebugBody] = useState('');
  const [withAuth, setWithAuth] = useState(true);
  const [debugResult, setDebugResult] = useState(null);
  const [debugError, setDebugError] = useState(null);
  const [debugLoading, setDebugLoading] = useState(false);
  const [exampleName, setExampleName] = useState('默认测试用例');

  const type = Form.useWatch('type', form) || 'mock';
  const name = Form.useWatch('name', form);
  const authPluginId = Form.useWatch('authPluginId', form);
  const method = Form.useWatch('method', form) || 'GET';

  useEffect(() => {
    if (!isNew) return;
    form.setFieldsValue({
      name: '',
      description: '',
      method: 'GET',
      path: '/demo',
      type: 'mock',
      enabled: true,
      tags: [],
      wrapper: 'raw',
      delay: 0,
      pagination: true,
      idField: 'id',
      errorRate: 0,
      scriptWrapper: 'raw',
      scriptTimeoutMs: 8000,
      authPluginId: null,
      toolName: '',
      toolDescription: '',
      connectorId: undefined,
    });
  }, [isNew, form]);

  useEffect(() => {
    const data = apiState.data;
    if (!data || loadedIdRef.current === data.id) return;
    loadedIdRef.current = data.id;

    form.setFieldsValue({
      name: data.name,
      description: data.description,
      method: data.method,
      path: data.path,
      type: data.type,
      enabled: data.enabled !== false,
      tags: data.tags || [],
      authPluginId: data.authPluginId || null,
      toolName: data.toolName || '',
      toolDescription: data.toolDescription || '',
      wrapper: data.mock?.wrapper || 'raw',
      delay: data.mock?.delay || 0,
      pagination: data.mock?.pagination !== false,
      idField: data.mock?.idField || 'id',
      errorRate: data.mock?.errorRate || 0,
      scriptWrapper: data.script?.wrapper || 'raw',
      scriptTimeoutMs: data.script?.timeoutMs || 8000,
      connectorId: data.connectorId || undefined,
    });
    setDatasetText(pretty(data.mock?.dataset || []));
    setScriptCode(data.script?.code || SCRIPT_STARTER);
    setScriptConfigText(pretty(data.script?.config || {}));
    setAuthConfigText(pretty(data.authConfig || {}));
    setConnectorConfigText(pretty(data.connectorConfig || {}));
    setMcpSchemaText(data.mcpInputSchema ? pretty(data.mcpInputSchema) : '');
    setDebugQuery(
      data.mock?.pagination ? pretty({ __page: 1, __size: 3 }) : '{}'
    );
    const firstKey = String(data.authConfig?.keys || '').split(',')[0]?.trim();
    setDebugHeaders(firstKey ? pretty({ 'x-api-key': firstKey }) : '{}');
    setDebugBody(data.method === 'GET' ? '' : '{}');
  }, [apiState.data, form]);

  useEffect(() => {
    if (!isNew || !templates.data?.scriptApi) return;
    setScriptCode((current) => (current === SCRIPT_STARTER ? templates.data.scriptApi : current));
  }, [isNew, templates.data]);

  const dataset = useMemo(() => {
    try {
      const parsed = JSON.parse(datasetText || '[]');
      return Array.isArray(parsed) ? parsed : null;
    } catch {
      return null;
    }
  }, [datasetText]);

  const fields = useMemo(
    () => (dataset && dataset[0] && typeof dataset[0] === 'object' ? Object.keys(dataset[0]) : []),
    [dataset]
  );

  const authPlugin = (authPlugins.data || []).find((p) => p.id === authPluginId);

  const applyRecords = (records, mode) => {
    if (!Array.isArray(records) || !records.length) return;
    if (mode === 'append') {
      const current = dataset || [];
      setDatasetText(pretty([...current, ...records]));
    } else {
      setDatasetText(pretty(records));
    }
    message.success(mode === 'append' ? `已追加 ${records.length} 条数据` : `已应用 ${records.length} 条数据`);
  };

  const formatDataset = () => {
    try {
      const parsed = JSON.parse(datasetText);
      setDatasetText(pretty(parsed));
      message.success('已格式化');
    } catch (err) {
      message.error('JSON 语法错误：' + err.message);
    }
  };

  const runAi = async () => {
    setAiLoading(true);
    setAiResult(null);
    try {
      const res = await api.post('/platform/v1/ai/mock', { prompt: aiPrompt, count: aiCount });
      setAiResult(res);
      if (res.notice) message.warning(res.notice);
      else message.success(res.source === 'llm' ? '大模型已生成数据' : '内置生成器已生成数据');
    } catch (err) {
      message.error(err.message);
    } finally {
      setAiLoading(false);
    }
  };

  const handleExcel = async (file) => {
    try {
      const isCsv = /\.csv$/i.test(file.name);
      const workbook = isCsv
        ? XLSX.read(await file.text(), { type: 'string' })
        : XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheetName = workbook.SheetNames[0];
      const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], { defval: '' });
      if (!rows.length) throw new Error('表格里没有数据行');
      setExcelPreview({ file: file.name, sheet: sheetName, rows });
    } catch (err) {
      message.error('解析失败：' + err.message);
    }
    return false;
  };

  const save = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      let datasetValue = [];
      if (values.type === 'mock') {
        try {
          datasetValue = JSON.parse(datasetText || '[]');
        } catch {
          setTab('data');
          throw new Error('Mock 数据集不是合法 JSON，请检查后再保存');
        }
        if (!Array.isArray(datasetValue)) {
          setTab('data');
          throw new Error('Mock 数据集必须是 JSON 数组');
        }
        if (datasetValue.some((row) => !row || typeof row !== 'object' || Array.isArray(row))) {
          setTab('data');
          throw new Error('数据集每一行都必须是 JSON 对象');
        }
      }
      if (values.type === 'script' && !/(?:async\s+)?function\s+handle|(?:const|let|var)\s+handle\s*=/.test(scriptCode)) {
        setTab('data');
        throw new Error('脚本 API 必须实现 handle(ctx) 函数');
      }

      const payload = {
        name: values.name,
        description: values.description || '',
        method: values.method,
        path: values.path,
        type: values.type,
        tags: values.tags || [],
        enabled: values.enabled !== false,
        authPluginId: values.authPluginId || null,
        authConfig: parseJsonText(authConfigText, '认证配置'),
        connectorId: values.type === 'connector' ? values.connectorId : null,
        connectorConfig: parseJsonText(connectorConfigText, '连接器配置'),
        toolName: values.toolName || '',
        toolDescription: values.toolDescription || '',
        mcpInputSchema: (() => {
          if (!mcpSchemaText.trim()) return null;
          try {
            const schema = JSON.parse(mcpSchemaText);
            if (!schema || typeof schema !== 'object') throw new Error();
            return schema;
          } catch {
            setTab('mcp');
            throw new Error('MCP 入参 Schema 不是合法的 JSON 对象');
          }
        })(),
        mock:
          values.type === 'mock'
            ? {
                dataset: datasetValue,
                wrapper: values.wrapper || 'raw',
                delay: values.delay || 0,
                pagination: values.pagination !== false,
                idField: values.idField || 'id',
                errorRate: values.errorRate || 0,
              }
            : null,
        script:
          values.type === 'script'
            ? {
                code: scriptCode,
                config: parseJsonText(scriptConfigText, '脚本配置'),
                wrapper: values.scriptWrapper === 'standard' ? 'standard' : 'raw',
                timeoutMs: values.scriptTimeoutMs || 8000,
              }
            : null,
      };

      if (isNew) {
        const created = await api.post('/platform/v1/apis', payload);
        message.success('接口已创建');
        navigate(`/apis/${created.id}`, { replace: true });
      } else {
        await api.put(`/platform/v1/apis/${id}`, payload);
        message.success('已保存');
        apiState.reload(true).catch(() => {});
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

  const removeApi = () => {
    modal.confirm({
      title: '删除这个接口？',
      content: '调用地址会立即失效，绑定的 MCP Server 会同步解绑。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/apis/${id}`);
        message.success('已删除');
        navigate('/apis');
      },
    });
  };

  const runDebug = async () => {
    setDebugLoading(true);
    setDebugError(null);
    setDebugResult(null);
    try {
      if (isNew) throw new Error('请先保存接口，再执行调试');
      const payload = {
        query: parseJsonText(debugQuery, '查询参数'),
        headers: parseJsonText(debugHeaders, '请求头'),
        body:
          ['GET', 'HEAD'].includes(String(method).toUpperCase()) || !debugBody.trim()
            ? undefined
            : parseJsonText(debugBody, '请求体'),
        withAuth,
      };
      const res = await api.post(`/platform/v1/apis/${id}/execute`, payload);
      setDebugResult(res);
    } catch (err) {
      setDebugError(err.message);
    } finally {
      setDebugLoading(false);
    }
  };

  const saveDebugExample = async () => {
    if (!debugResult) return;
    try {
      await api.post(`/platform/v1/apis/${id}/examples`, {
        name: exampleName.trim() || '测试用例',
        isDefault: true,
        request: {
          query: parseJsonText(debugQuery, '查询参数'),
          headers: parseJsonText(debugHeaders, '请求头'),
          body:
            ['GET', 'HEAD'].includes(String(method).toUpperCase()) || !debugBody.trim()
              ? undefined
              : parseJsonText(debugBody, '请求体'),
        },
        response: {
          status: debugResult.status,
          headers: debugResult.headers || {},
          body: debugResult.body,
          duration: debugResult.ms,
        },
      });
      message.success('测试用例已保存');
    } catch (err) {
      message.error(err.message);
    }
  };

  if (!isNew && apiState.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在加载接口配置…" />
      </div>
    );
  }

  if (!isNew && apiState.error) {
    return (
      <div className="page">
        <PageHeader backTo="/apis" backLabel="返回 API 列表" title="接口不存在" />
        <EmptyState title="无法加载接口" desc={apiState.error} action={<Button onClick={() => navigate('/apis')}>返回列表</Button>} />
      </div>
    );
  }

  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;
  const currentPath = form.getFieldValue('path') || '';
  const apiDisabled = apiState.data?.enabled === false;

  return (
    <div className="page">
      <PageHeader
        backTo="/apis"
        backLabel="返回 API 列表"
        title={isNew ? '新建接口' : name || '接口配置'}
        description={isNew ? '先定义路径与数据源，保存后再调试与开放给 MCP。' : '修改后点击保存生效；调试台会使用已保存的配置。'}
        actions={
          <>
            {!isNew && (
              <Button icon={<EyeOutlined />} onClick={() => navigate(`/apis/${id}/detail`)}>
                详情
              </Button>
            )}
            {!isNew && (
              <span className="chip">
                <span className={`status-dot ${apiDisabled ? 'warn' : 'ok'}`} />
                {apiDisabled ? '已停用' : '运行中'}
              </span>
            )}
            <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
              保存
            </Button>
            {!isNew && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [{ key: 'delete', label: '删除接口', icon: <DeleteOutlined />, danger: true }],
                  onClick: ({ key }) => key === 'delete' && removeApi(),
                }}
              >
                <Button icon={<MoreOutlined />} />
              </Dropdown>
            )}
          </>
        }
      />

      <Form form={form} layout="vertical" requiredMark={false} initialValues={{ method: 'GET', type: 'mock', enabled: true }}>
        <Tabs
          activeKey={tab}
          onChange={setTab}
          items={[
            {
              key: 'basic',
              forceRender: true,
              label: '基础',
              children: (
                <div className="tab-body">
                  <Panel title="接口定义" sub="对外访问地址由 /gw + 路径组成">
                    <FormGrid columns={3}>
                      <Form.Item name="name" label="接口名称" rules={[{ required: true, message: '请输入接口名称' }]}>
                        <Input placeholder="例如：用户列表" maxLength={60} />
                      </Form.Item>
                      <Form.Item name="tags" label="标签">
                        <Select mode="tags" placeholder="回车添加标签" tokenSeparators={[',']} />
                      </Form.Item>
                      <Form.Item name="enabled" label="状态" valuePropName="checked">
                        <Switch checkedChildren="启用" unCheckedChildren="停用" />
                      </Form.Item>
                    </FormGrid>

                    <Form.Item name="description" label="描述" className="form-span-full">
                      <Input.TextArea rows={2} placeholder="这个接口提供什么数据？给谁用？" maxLength={300} showCount />
                    </Form.Item>

                    <FormGrid columns={3}>
                      <Form.Item name="method" label="HTTP 方法" rules={[{ required: true }]}>
                        <Select options={METHOD_OPTIONS.map((m) => ({ value: m, label: m }))} />
                      </Form.Item>
                      <Form.Item
                        name="path"
                        label="路径"
                        className="form-span-2"
                        rules={[
                          { required: true, message: '请输入路径' },
                          { pattern: /^\//, message: '路径要以 / 开头' },
                        ]}
                        extra={<span className="hint">支持路径参数，如 /users/:id 或 /users/&#123;id&#125;</span>}
                      >
                        <Input addonBefore="/gw" placeholder="/users" className="mono" />
                      </Form.Item>
                    </FormGrid>

                    <Form.Item name="type" label="接口类型" rules={[{ required: true }]} extra={<span className="hint">Mock 适合静态数据；脚本适合轻量自定义逻辑；连接器适合代理第三方系统并统一认证。</span>}>
                      <Radio.Group optionType="button" buttonStyle="solid">
                        <Radio.Button value="mock">Mock 数据</Radio.Button>
                        <Radio.Button value="script">在线脚本</Radio.Button>
                        <Radio.Button value="connector">连接器代理</Radio.Button>
                      </Radio.Group>
                    </Form.Item>

                    {!isNew && (
                      <div className="callout" style={{ marginTop: 4 }}>
                        <span className="faint small">调用地址</span>
                        <div className="row" style={{ marginTop: 6 }}>
                          <MethodBadge method={method} />
                          <span className="path">{`${baseUrl}/gw${currentPath}`}</span>
                          <CopyButton text={`${baseUrl}/gw${currentPath}`} label="复制" />
                        </div>
                      </div>
                    )}
                  </Panel>
                </div>
              ),
            },
            {
              key: 'data',
              forceRender: true,
              label: type === 'connector' ? '连接器' : type === 'script' ? '脚本' : 'Mock 数据',
              children: (
                <div className="tab-body">
                  {type === 'connector' ? (
                    <Panel title="绑定连接器" sub="请求的 token、签名与字段映射由连接器脚本负责">
                      <Form.Item
                        name="connectorId"
                        label="连接器"
                        rules={[{ required: true, message: '请选择连接器' }]}
                        extra={
                          <span className="hint">
                            还没有合适的连接器？<Link to="/connectors/new">新建一个</Link>
                          </span>
                        }
                      >
                        <Select
                          placeholder="选择一个连接器"
                          options={(connectors.data || []).map((c) => ({
                            value: c.id,
                            label: `${c.name}${c.enabled === false ? '（已停用）' : ''}`,
                          }))}
                          onChange={(value) => {
                            const conn = (connectors.data || []).find((c) => c.id === value);
                            if (conn && conn.config) setConnectorConfigText(pretty(conn.config));
                          }}
                        />
                      </Form.Item>
                      <Form.Item label="接口级连接器配置（JSON）" extra={<span className="hint">会与连接器默认配置合并，覆盖同名键。</span>}>
                        <JsonEditor value={connectorConfigText} onChange={setConnectorConfigText} height={200} filename="connector-config.json" />
                      </Form.Item>
                    </Panel>
                  ) : type === 'script' ? (
                    <div className="split">
                      <Panel
                        title="脚本 API"
                        sub="JavaScript · handle(ctx)"
                        extra={
                          <>
                            <Button
                              size="small"
                              onClick={() => setScriptCode(templates.data?.scriptApi || SCRIPT_STARTER)}
                            >
                              基础模板
                            </Button>
                            <Button
                              size="small"
                              onClick={() => setScriptCode(templates.data?.scriptApiExternal || SCRIPT_STARTER)}
                            >
                              外部 API 模板
                            </Button>
                          </>
                        }
                      >
                        <JsonEditor
                          value={scriptCode}
                          onChange={setScriptCode}
                          language="javascript"
                          height={540}
                          filename={`api-${id || 'new'}.js`}
                          options={{ lineNumbers: true }}
                        />
                        <div className="hint" style={{ marginTop: 10 }}>
                          <code>ctx.request</code> 提供 method / path / params / query / body / headers；
                          返回值可为任意 JSON，或 <code>{'{ status, body, headers }'}</code>。
                          平台注入 <code>http.request</code>、<code>utils</code>、<code>crypto</code>、<code>log()</code>。
                          外部 API 使用绝对 URL，鉴权信息放 <code>ctx.config</code>，不要硬编码密钥。
                          SSE 边收边推暂未支持，当前按完整响应返回。
                        </div>
                      </Panel>
                      <div className="sticky-side">
                        <Panel title="运行设置" sub="保存后由网关和 MCP 共同使用">
                          <Form.Item name="scriptWrapper" label="响应包裹">
                            <Radio.Group>
                              <Radio value="raw">raw 原样返回</Radio>
                              <Radio value="standard">standard 标准包裹</Radio>
                            </Radio.Group>
                          </Form.Item>
                          <Form.Item name="scriptTimeoutMs" label="执行超时（毫秒）">
                            <InputNumber min={500} max={30000} step={500} style={{ width: '100%' }} />
                          </Form.Item>
                          <Form.Item
                            label="脚本配置（JSON）"
                            extra={<span className="hint">注入为 ctx.config；适合放开关、字段映射等非敏感配置。</span>}
                          >
                            <JsonEditor
                              value={scriptConfigText}
                              onChange={setScriptConfigText}
                              height={220}
                              filename="script-config.json"
                            />
                          </Form.Item>
                          <Alert
                            type="info"
                            showIcon
                            message="保存后可在「调试」页运行"
                            description="调试结果会包含脚本 log() 输出、最终状态码与响应体，便于在线排错。"
                          />
                        </Panel>
                        <ScriptReferencePanel kind="script" />
                      </div>
                    </div>
                  ) : (
                    <MockDataTab
                      datasetText={datasetText}
                      setDatasetText={setDatasetText}
                      dataset={dataset}
                      fields={fields}
                      onAi={() => setAiOpen(true)}
                      onExcel={() => setExcelOpen(true)}
                      onFormat={formatDataset}
                      form={form}
                    />
                  )}
                </div>
              ),
            },
            {
              key: 'auth',
              forceRender: true,
              label: '认证',
              children: (
                <div className="tab-body">
                  <Panel title="入站认证" sub="未选择插件时接口公开访问">
                    <Form.Item
                      name="authPluginId"
                      label="认证插件"
                      extra={
                        <span className="hint">
                          <Link to="/auth/new" target="_blank">新建认证插件</Link>
                          ，不会影响其他接口。
                        </span>
                      }
                    >
                      <Select
                        allowClear
                        placeholder="公开访问（无认证）"
                        options={(authPlugins.data || []).map((p) => ({
                          value: p.id,
                          label: `${p.name}${p.enabled === false ? '（已停用）' : ''}`,
                        }))}
                        onChange={(value) => {
                          const plugin = (authPlugins.data || []).find((p) => p.id === value);
                          setAuthConfigText(pretty(plugin?.defaultConfig || {}));
                        }}
                      />
                    </Form.Item>
                    {authPlugin?.description && (
                      <Alert type="info" showIcon style={{ marginBottom: 16 }} message={authPlugin.description} />
                    )}
                    <Form.Item label="接口级认证配置（JSON）" extra={<span className="hint">与插件默认配置合并后传入脚本的 ctx.config。</span>}>
                      <JsonEditor value={authConfigText} onChange={setAuthConfigText} height={200} filename="auth-config.json" />
                    </Form.Item>
                  </Panel>
                </div>
              ),
            },
            {
              key: 'mcp',
              forceRender: true,
              label: 'MCP 工具',
              children: (
                <div className="tab-body">
                  <div className="grid-2">
                    <Panel title="工具定义" sub="MCP Server 引用此接口时生成">
                      <Form.Item
                        name="toolName"
                        label="工具名"
                        extra={<span className="hint">留空则根据接口名称自动生成；仅支持字母、数字、下划线与短横线。</span>}
                      >
                        <Input placeholder="例如：list_users" className="mono" maxLength={64} />
                      </Form.Item>
                      <Form.Item name="toolDescription" label="工具描述" extra={<span className="hint">告诉 Agent 这个工具能做什么，越具体越好。</span>}>
                        <Input.TextArea rows={3} placeholder="分页查询员工用户列表，可按部门、状态过滤" maxLength={300} showCount />
                      </Form.Item>
                      <Form.Item label="入参 Schema 覆盖（JSON Schema）" extra={<span className="hint">留空则自动推断。路径参数会自动列为必填。</span>}>
                        <JsonEditor value={mcpSchemaText} onChange={setMcpSchemaText} height={220} filename="input-schema.json" />
                      </Form.Item>
                    </Panel>
                    <Panel title="当前推断结果" sub="保存后按最新数据计算">
                      <JsonPreview value={apiState.data?.inferredSchema} empty="保存接口后可查看自动推断的入参 Schema" />
                      <div className="hint" style={{ marginTop: 12 }}>
                        Mock 接口按数据集字段推断；脚本与连接器接口建议显式填写 Schema 或覆盖此处的入参定义。
                      </div>
                    </Panel>
                  </div>
                </div>
              ),
            },
            {
              key: 'debug',
              forceRender: true,
              label: '调试',
              children: (
                <div className="tab-body">
                  <div className="split">
                    <Panel title="请求构造" sub={isNew ? '保存后可调试' : '跳过或开启入站认证'}>
                      <div style={{ marginBottom: 12 }}>
                        <div className="section-label">查询参数（JSON）</div>
                        <JsonEditor value={debugQuery} onChange={setDebugQuery} height={120} filename="query.json" />
                      </div>
                      <div style={{ marginBottom: 12 }}>
                        <div className="section-label">请求头（JSON）</div>
                        <JsonEditor value={debugHeaders} onChange={setDebugHeaders} height={110} filename="headers.json" />
                      </div>
                      {!['GET', 'HEAD'].includes(String(method).toUpperCase()) && (
                        <div style={{ marginBottom: 12 }}>
                          <div className="section-label">请求体（JSON）</div>
                          <JsonEditor value={debugBody} onChange={setDebugBody} height={140} filename="body.json" />
                        </div>
                      )}
                      <div className="row-between">
                        <span className="hint">
                          <Switch size="small" checked={withAuth} onChange={setWithAuth} style={{ marginRight: 8 }} />
                          校验入站认证
                        </span>
                        <Button type="primary" icon={<SendOutlined />} onClick={runDebug} loading={debugLoading} disabled={isNew}>
                          发送请求
                        </Button>
                      </div>
                      {isNew && (
                        <Alert style={{ marginTop: 16 }} type="warning" showIcon message="请先保存接口，调试台会读取已保存的配置。" />
                      )}
                    </Panel>
                    <div className="sticky-side">
                      <ResultConsole result={debugResult} error={debugError} loading={debugLoading} title="调试结果" />
                      {debugResult && (
                        <Panel title="保存测试用例" style={{ marginTop: 12 }}>
                          <Input
                            value={exampleName}
                            onChange={(e) => setExampleName(e.target.value)}
                            placeholder="测试用例名称"
                            style={{ marginBottom: 10 }}
                          />
                          <Button block type="primary" icon={<SaveOutlined />} onClick={saveDebugExample}>
                            保存当前请求与响应
                          </Button>
                        </Panel>
                      )}
                    </div>
                  </div>
                </div>
              ),
            },
          ]}
        />
      </Form>

      <Modal
        title="AI 生成 Mock 数据"
        open={aiOpen}
        onCancel={() => setAiOpen(false)}
        width={860}
        footer={null}
        destroyOnHidden
      >
        <div className="hint" style={{ marginBottom: 14 }}>
          描述你想要的实体与字段，平台会优先调用已配置的大模型；未配置时使用内置生成器（同样支持中文业务语境）。
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 120px', gap: 12, marginBottom: 12 }}>
          <Input.TextArea
            rows={3}
            value={aiPrompt}
            onChange={(e) => setAiPrompt(e.target.value)}
            placeholder="例如：生成 10 条订单数据，包含订单号、客户、金额、状态"
          />
          <InputNumber min={1} max={100} value={aiCount} onChange={setAiCount} addonAfter="条" style={{ width: '100%' }} />
        </div>
        <div className="row-between" style={{ marginBottom: 14 }}>
          <span className="hint">也可以直接写英文字段名，例如：字段：id,name,email,department</span>
          <Button type="primary" icon={<RobotOutlined />} loading={aiLoading} onClick={runAi}>
            生成
          </Button>
        </div>
        {aiResult && (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              <span className="chip ok">{aiResult.records.length} 条</span>
              <span className="chip">{aiResult.source === 'llm' ? '大模型生成' : '内置生成器'}</span>
              {aiResult.notice && <span className="hint">{aiResult.notice}</span>}
            </div>
            <DataTable
              size="small"
              rowKey={(_, i) => i}
              scroll={{ y: 260 }}
              dataSource={aiResult.records.slice(0, 6)}
              columns={Object.keys(aiResult.records[0] || {}).map((key) => ({
                title: key,
                dataIndex: key,
                ellipsis: true,
                width: 140,
                render: (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')),
              }))}
            />
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
              <Button onClick={() => applyRecords(aiResult.records, 'append')}>追加到现有数据</Button>
              <Button
                type="primary"
                onClick={() => {
                  applyRecords(aiResult.records, 'replace');
                  setAiOpen(false);
                }}
              >
                替换数据集
              </Button>
            </div>
          </>
        )}
      </Modal>

      <Modal
        title="从 Excel 导入 Mock 数据"
        open={excelOpen}
        onCancel={() => {
          setExcelOpen(false);
          setExcelPreview(null);
        }}
        width={860}
        footer={null}
        destroyOnHidden
      >
        <div className="hint" style={{ marginBottom: 14 }}>
          支持 .xlsx / .xls / .csv，读取第一个工作表，首行作为字段名。文件在浏览器内解析，不会上传到服务器。
        </div>
        {!excelPreview ? (
          <Upload.Dragger accept=".xlsx,.xls,.csv" showUploadList={false} beforeUpload={handleExcel} maxCount={1}>
            <p className="ant-upload-drag-icon">
              <FileExcelOutlined style={{ color: 'var(--ok)' }} />
            </p>
            <p className="ant-upload-text">点击或拖拽表格到这里</p>
            <p className="ant-upload-hint">第一行作为字段名，空单元格会保留为空字符串</p>
          </Upload.Dragger>
        ) : (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              <span className="chip ok">{excelPreview.file}</span>
              <span className="chip">工作表 {excelPreview.sheet}</span>
              <span className="chip signal">{excelPreview.rows.length} 行</span>
            </div>
            <DataTable
              size="small"
              rowKey={(_, i) => i}
              scroll={{ y: 240 }}
              dataSource={excelPreview.rows.slice(0, 6)}
              columns={Object.keys(excelPreview.rows[0] || {}).slice(0, 8).map((key) => ({
                title: key,
                dataIndex: key,
                ellipsis: true,
                width: 150,
                render: (v) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v ?? '')),
              }))}
            />
            <div className="row" style={{ justifyContent: 'flex-end', marginTop: 16 }}>
              <Button icon={<UploadOutlined />} onClick={() => setExcelPreview(null)}>
                换一个文件
              </Button>
              <Button onClick={() => applyRecords(excelPreview.rows, 'append')}>追加到现有数据</Button>
              <Button
                type="primary"
                onClick={() => {
                  applyRecords(excelPreview.rows, 'replace');
                  setExcelOpen(false);
                  setExcelPreview(null);
                }}
              >
                替换数据集
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}

function MockDataTab({ datasetText, setDatasetText, dataset, fields, onAi, onExcel, onFormat, form }) {
  return (
    <div className="split">
      <Panel
        title="数据集"
        sub="JSON 数组，每行一个对象"
        extra={
          <>
            <Button size="small" icon={<RobotOutlined />} onClick={onAi}>
              AI 生成
            </Button>
            <Button size="small" icon={<FileExcelOutlined />} onClick={onExcel}>
              导入 Excel
            </Button>
            <Button size="small" icon={<FormatPainterOutlined />} onClick={onFormat}>
              格式化
            </Button>
          </>
        }
      >
        <div className="row" style={{ marginBottom: 12 }}>
          <span className={`chip ${dataset ? 'ok' : 'danger'}`}>
            <span className={`status-dot ${dataset ? 'ok' : 'err'}`} />
            {dataset ? 'JSON 合法' : 'JSON 语法错误'}
          </span>
          <span className="chip">{dataset?.length ?? 0} 条记录</span>
          <span className="chip mono">{fields.length} 个字段</span>
          {fields.length > 0 && (
            <span className="faint small" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>
              {fields.join(' · ')}
            </span>
          )}
        </div>
        <JsonEditor value={datasetText} onChange={setDatasetText} height={480} filename="dataset.json" />
        <div className="hint" style={{ marginTop: 10 }}>
          查询串里与字段同名的参数会做等值过滤；<code>keyword</code> 全字段模糊搜索；<code>__page</code> / <code>__size</code> 分页；
          <code>__delay</code> 注延迟、<code>__status</code> 注状态码。
        </div>
      </Panel>

      <div className="sticky-side">
        <Panel title="响应设置">
          <Form.Item name="wrapper" label="响应包裹">
            <Radio.Group>
              <Radio value="raw">raw 原样返回</Radio>
              <Radio value="standard">standard 标准包裹</Radio>
            </Radio.Group>
          </Form.Item>
          <Form.Item name="pagination" label="允许分页" valuePropName="checked">
            <Switch checkedChildren="开启" unCheckedChildren="关闭" />
          </Form.Item>
          <Form.Item name="idField" label="记录主键字段" extra={<span className="hint">路径参数如 /users/:id 会用它匹配记录。</span>}>
            <Input className="mono" placeholder="id" />
          </Form.Item>
          <Form.Item name="delay" label="固定延迟（毫秒）">
            <InputNumber min={0} max={15000} step={100} style={{ width: '100%' }} />
          </Form.Item>
          <Form.Item name="errorRate" label="错误注入概率（%）">
            <InputNumber min={0} max={100} step={5} style={{ width: '100%' }} />
          </Form.Item>
          <div className="hint">
            standard 包裹会输出 <code>{'{ code, message, data }'}</code>，分页时追加 <code>pagination</code> 信息。
          </div>
        </Panel>
      </div>
    </div>
  );
}
