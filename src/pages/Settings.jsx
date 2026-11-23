import React, { useEffect, useState } from 'react';
import { App as AntApp, Button, Form, Input, InputNumber, Alert, Select } from 'antd';
import { ClearOutlined, SaveOutlined, ThunderboltOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import {
  CopyButton,
  PageHeader,
  Panel,
} from '../components/index.jsx';

const PROTOCOL_DEFAULTS = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keyHint: 'sk-...' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5', keyHint: 'sk-ant-...' },
};

export default function Settings() {
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();
  const settings = useApi(() => api.get('/platform/v1/settings'), []);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const [saving, setSaving] = useState(false);
  const [clearKey, setClearKey] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const protocol = Form.useWatch('protocol', form) || 'openai';
  const baseUrlWatch = Form.useWatch('baseUrl', form) || '';
  const protocolMismatch = protocol === 'openai' && /anthropic/i.test(baseUrlWatch);

  useEffect(() => {
    if (!settings.data) return;
    form.setFieldsValue({
      siteName: settings.data.siteName,
      protocol: settings.data.llm?.protocol || 'openai',
      baseUrl: settings.data.llm?.baseUrl || '',
      model: settings.data.llm?.model || '',
      maxTokens: settings.data.llm?.maxTokens || 2048,
      apiKey: '',
      maxSteps: settings.data.agent?.maxSteps ?? 10,
      maxToolCallsPerStep: settings.data.agent?.maxToolCallsPerStep ?? 5,
      historyLimit: settings.data.agent?.historyLimit ?? 12,
      timeoutMs: settings.data.agent?.timeoutMs ?? 120000,
      logRetention: settings.data.logs?.retention ?? 1000,
    });
    setClearKey(false);
    setTestResult(null);
  }, [settings.data, form]);

  const save = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      const apiKey = clearKey ? '' : values.apiKey || undefined;
      await api.put('/platform/v1/settings', {
        siteName: values.siteName,
        llm: {
          protocol: values.protocol,
          baseUrl: values.baseUrl || '',
          model: values.model || '',
          maxTokens: values.maxTokens || 2048,
          apiKey,
        },
        agent: {
          maxSteps: values.maxSteps,
          maxToolCallsPerStep: values.maxToolCallsPerStep,
          historyLimit: values.historyLimit,
          timeoutMs: values.timeoutMs,
        },
        logs: {
          retention: values.logRetention,
        },
      });
      message.success('设置已保存');
      setClearKey(false);
      settings.reload(true).catch(() => {});
    } catch (err) {
      message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const testConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const values = form.getFieldsValue();
      const res = await api.post('/platform/v1/ai/test', {
        llm: {
          protocol: values.protocol,
          baseUrl: values.baseUrl,
          model: values.model,
          maxTokens: values.maxTokens,
          apiKey: clearKey ? undefined : values.apiKey || undefined,
        },
      });
      setTestResult(res);
      if (res.ok) message.success('连接测试通过');
      else message.error('连接测试失败');
    } catch (err) {
      setTestResult({ ok: false, error: err.message });
      message.error(err.message);
    } finally {
      setTesting(false);
    }
  };

  const resetDemo = () => {
    modal.confirm({
      title: '重置为演示数据？',
      content: '当前所有接口、连接器、认证脚本、MCP Server 与文档都会被覆盖，无法恢复。',
      okText: '确认重置',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.post('/platform/v1/reset-demo');
        message.success('已重置，即将刷新');
        setTimeout(() => window.location.reload(), 600);
      },
    });
  };

  const llmReady = Boolean(settings.data?.llm?.baseUrl && settings.data?.llm?.model);
  const baseUrl = meta.data?.directBaseUrl || 'http://localhost:8790';

  return (
    <div className="page">
      <PageHeader
        title="公共配置中心"
        description="统一管理站点、AI 大模型、Agent Loop 策略与日志保留。修改后立即生效。"
        actions={
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
            保存设置
          </Button>
        }
      />

      <Form form={form} layout="vertical" requiredMark={false}>
        <div className="grid-2">
          <div className="stack">
            <Panel title="站点信息">
              <Form.Item name="siteName" label="站点名称">
                <Input placeholder="MockBridge" maxLength={40} />
              </Form.Item>
              <div className="hint">
                显示在侧栏、公开文档页与 MCP Server 标题中。修改后刷新页面即可看到。
              </div>
            </Panel>

            <Panel title="数据与服务">
              <div className="kv-list">
                <div className="kv">
                  <span className="k">API 网关</span>
                  <span className="v">
                    {baseUrl}/gw
                    <CopyButton text={`${baseUrl}/gw`} type="icon" />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">MCP 端点</span>
                  <span className="v">
                    {baseUrl}/mcp/&lt;slug&gt;
                    <CopyButton text={`${baseUrl}/mcp/`} type="icon" />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">平台 API</span>
                  <span className="v">
                    {baseUrl}/platform/v1
                    <CopyButton text={`${baseUrl}/platform/v1`} type="icon" />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">平台规范</span>
                  <span className="v">
                    {baseUrl}/platform/v1/spec
                    <CopyButton text={`${baseUrl}/platform/v1/spec`} type="icon" />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">平台能力 MCP</span>
                  <span className="v">
                    {baseUrl}/mcp/platform
                    <CopyButton text={`${baseUrl}/mcp/platform`} type="icon" />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">健康检查</span>
                  <span className="v">
                    {baseUrl}/health
                    <CopyButton text={`${baseUrl}/health`} type="icon" />
                  </span>
                </div>
                <div className="kv">
                  <span className="k">版本 / 端口</span>
                  <span className="v">
                    v{meta.data?.version || '1.0.0'} · API {meta.data?.apiVersion || 'v1'} · {meta.data?.port || 8790}
                  </span>
                </div>
              </div>
            </Panel>
          </div>

          <div className="stack">
            <Panel
              title="AI 大模型"
              sub="OpenAI 兼容 / Anthropic Messages"
              extra={
                <span className={`chip ${llmReady ? 'ok' : ''}`}>
                  <span className={`status-dot ${llmReady ? 'ok' : 'warn'}`} />
                  {llmReady ? '已配置' : '内置生成器'}
                </span>
              }
            >
              <Form.Item
                name="protocol"
                label="接口协议"
                extra={
                  <span className="hint">
                    {protocol === 'anthropic'
                      ? '请求 /v1/messages，使用 x-api-key 与 anthropic-version。'
                      : '请求 /chat/completions，使用 Bearer Token。'}
                  </span>
                }
              >
                <Select
                  options={[
                    { value: 'openai', label: 'OpenAI 兼容（Chat Completions）' },
                    { value: 'anthropic', label: 'Anthropic（Messages）' },
                  ]}
                  onChange={(value) => {
                    const currentBase = form.getFieldValue('baseUrl');
                    const allBases = Object.values(PROTOCOL_DEFAULTS).map((d) => d.baseUrl);
                    if (!currentBase || allBases.includes(currentBase)) {
                      form.setFieldValue('baseUrl', PROTOCOL_DEFAULTS[value].baseUrl);
                    }
                    const currentModel = form.getFieldValue('model');
                    const allModels = Object.values(PROTOCOL_DEFAULTS).map((d) => d.model);
                    if (!currentModel || allModels.includes(currentModel)) {
                      form.setFieldValue('model', PROTOCOL_DEFAULTS[value].model);
                    }
                    setTestResult(null);
                  }}
                />
              </Form.Item>
              <Form.Item
                name="baseUrl"
                label="接口地址"
                extra={
                  <span className="hint">
                    {protocol === 'anthropic'
                      ? '例如 https://api.anthropic.com/v1，会自动补 /messages。'
                      : '例如 https://api.openai.com/v1，会自动补 /chat/completions。'}
                  </span>
                }
              >
                <Input placeholder={PROTOCOL_DEFAULTS[protocol].baseUrl} className="mono" />
              </Form.Item>
              {protocolMismatch && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 14 }}
                  message="地址包含 anthropic，建议切换到 Anthropic 协议"
                  action={
                    <Button size="small" onClick={() => form.setFieldValue('protocol', 'anthropic')}>
                      切换
                    </Button>
                  }
                />
              )}
              <Form.Item name="model" label="模型">
                <Input placeholder={PROTOCOL_DEFAULTS[protocol].model} className="mono" />
              </Form.Item>
              <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0,1fr) 150px', gap: 12 }}>
                <Form.Item
                  name="apiKey"
                  label="API Key"
                  extra={
                    <span className="hint">
                      {settings.data?.llm?.hasApiKey
                        ? '已保存密钥。留空表示保持不变。'
                        : '未配置时使用内置生成器。'}
                    </span>
                  }
                >
                  <Input.Password placeholder={settings.data?.llm?.hasApiKey ? '••••••••（已设置）' : PROTOCOL_DEFAULTS[protocol].keyHint} />
                </Form.Item>
                <Form.Item name="maxTokens" label="最大输出 Token">
                  <InputNumber min={256} max={16384} step={256} style={{ width: '100%' }} />
                </Form.Item>
              </div>
              {settings.data?.llm?.hasApiKey && (
                <Button size="small" danger icon={<ClearOutlined />} onClick={() => setClearKey((v) => !v)}>
                  {clearKey ? '保存后将清除密钥（点击取消）' : '保存时清除已存密钥'}
                </Button>
              )}
              <div className="row-between" style={{ marginTop: 14 }}>
                <div className="hint" style={{ maxWidth: 360 }}>
                  生成失败会回退到内置生成器。资源生成会话同样适用，并在消息中标注来源。
                </div>
                <Button icon={<ThunderboltOutlined />} loading={testing} onClick={testConnection}>
                  测试连接
                </Button>
              </div>
              {testResult && (
                <Alert
                  style={{ marginTop: 14 }}
                  type={testResult.ok ? 'success' : 'error'}
                  showIcon
                  message={testResult.ok ? `连接正常 · ${testResult.ms}ms` : '连接失败'}
                  description={
                    <div className="small" style={{ wordBreak: 'break-all' }}>
                      <div className="mono">
                        {testResult.protocol} · {testResult.model || '(未设置模型)'}
                      </div>
                      <div className="mono faint">{testResult.endpoint}</div>
                      <div style={{ marginTop: 6 }}>
                        {testResult.ok ? `返回：${testResult.reply}` : testResult.error}
                      </div>
                    </div>
                  }
                />
              )}
            </Panel>

            <Panel title="Agent Loop" sub="全局生成策略">
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <Form.Item
                  name="maxSteps"
                  label="最大步骤"
                  extra={<span className="hint">达到上限会提示继续或调整</span>}
                >
                  <InputNumber min={1} max={20} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="maxToolCallsPerStep" label="单步最多工具调用">
                  <InputNumber min={1} max={10} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item
                  name="historyLimit"
                  label="携带历史消息数"
                  extra={<span className="hint">最近 N 条会话消息</span>}
                >
                  <InputNumber min={4} max={30} style={{ width: '100%' }} />
                </Form.Item>
                <Form.Item name="timeoutMs" label="单次模型调用超时（毫秒）">
                  <InputNumber min={30000} max={300000} step={10000} style={{ width: '100%' }} />
                </Form.Item>
              </div>
              <div className="hint">
                修改后对下一次会话消息生效；步数与单步工具上限会同时写入系统提示并用于执行循环。
              </div>
            </Panel>

            <Panel title="日志保留" sub="统一调用日志">
              <Form.Item
                name="logRetention"
                label="保留条数"
                extra={<span className="hint">100-5000；降低后立即裁剪</span>}
              >
                <InputNumber min={100} max={5000} step={100} style={{ width: 180 }} />
              </Form.Item>
              <div className="hint">网关、平台 API、MCP、Agent 与会话日志共用此上限。</div>
            </Panel>

            <Panel title="安全提示">
              <Alert
                type="warning"
                showIcon
                message="仅用于内部 Demo 环境"
                description="认证与连接器脚本运行在 Node VM 沙箱中，可以发起任意 HTTP 请求。不要把管理台与脚本编辑能力直接暴露到公网。"
              />
            </Panel>
          </div>
        </div>
      </Form>

      <Panel title="演示数据" sub="不可恢复" style={{ marginTop: 20 }}>
        <div className="row-between">
          <div className="hint">
            重置会恢复内置示例接口、连接器、认证插件、MCP Server、四篇文档与内置技能，并清空生成会话、调用日志与站点设置。
          </div>
          <Button danger icon={<ClearOutlined />} onClick={resetDemo}>
            重置为演示数据
          </Button>
        </div>
      </Panel>
    </div>
  );
}