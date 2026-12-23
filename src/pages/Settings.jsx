import React, { useEffect, useState } from 'react';
import {
  Alert,
  App as AntApp,
  Button,
  Collapse,
  Form,
  Input,
  InputNumber,
  Select,
  Tag,
} from 'antd';
import {
  ClearOutlined,
  CloudServerOutlined,
  DatabaseOutlined,
  ExperimentOutlined,
  SaveOutlined,
  SafetyCertificateOutlined,
  SettingOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { PUBLIC_BASE_URL } from '../base-path.js';
import { CopyButton, FormGrid, PageHeader } from '../components/index.jsx';

const PROTOCOL_DEFAULTS = {
  openai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', keyHint: 'sk-...' },
  anthropic: { baseUrl: 'https://api.anthropic.com/v1', model: 'claude-sonnet-5-5', keyHint: 'sk-ant-...' },
};

function SectionHeader({ icon, title, description, frequency }) {
  return (
    <div className="settings-section-head">
      <span className="settings-section-icon">{icon}</span>
      <div className="settings-section-copy">
        <div className="settings-section-title">
          {title}
          {frequency && <Tag className="settings-frequency">{frequency}</Tag>}
        </div>
        <div className="settings-section-desc">{description}</div>
      </div>
    </div>
  );
}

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
  const anthropicAddress = /anthropic|\/messages(?:\?|$)/i.test(baseUrlWatch);
  const openAIAddress = /openai|compatible-mode|chat\/completions/i.test(baseUrlWatch);
  const protocolMismatch =
    (protocol === 'openai' && anthropicAddress) ||
    (protocol === 'anthropic' && openAIAddress);
  const suggestedProtocol = protocol === 'openai' ? 'anthropic' : 'openai';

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
  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;

  const items = [
    {
      key: 'llm',
      label: (
        <SectionHeader
          icon={<ExperimentOutlined />}
          title="AI 大模型"
          description="最常使用。配置生成、Agent Loop 与会话共用的模型接口。"
          frequency="常用"
        />
      ),
      extra: (
        <span className={`chip ${llmReady ? 'ok' : ''}`}>
          <span className={`status-dot ${llmReady ? 'ok' : 'warn'}`} />
          {llmReady ? '已配置' : '内置生成器'}
        </span>
      ),
      children: (
        <div className="settings-section-body">
          <FormGrid columns={3}>
            <Form.Item
              name="protocol"
              label="接口协议"
              extra={
                <span className="hint">
                  {protocol === 'anthropic'
                    ? '请求 Messages API，使用 x-api-key 与 anthropic-version。'
                    : '请求 Chat Completions API，使用 Bearer Token。'}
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
                  const allBases = Object.values(PROTOCOL_DEFAULTS).map((item) => item.baseUrl);
                  if (!currentBase || allBases.includes(currentBase)) {
                    form.setFieldValue('baseUrl', PROTOCOL_DEFAULTS[value].baseUrl);
                  }
                  const currentModel = form.getFieldValue('model');
                  const allModels = Object.values(PROTOCOL_DEFAULTS).map((item) => item.model);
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
                  可填写 API 根地址，也可直接填写完整的 /chat/completions 或 /messages 地址。
                </span>
              }
            >
              <Input placeholder={PROTOCOL_DEFAULTS[protocol].baseUrl} className="mono" />
            </Form.Item>
            <Form.Item name="model" label="模型">
              <Input placeholder={PROTOCOL_DEFAULTS[protocol].model} className="mono" />
            </Form.Item>
          </FormGrid>
          {protocolMismatch && (
            <Alert
              type="warning"
              showIcon
              className="settings-alert"
              message={`当前地址更像 ${suggestedProtocol === 'openai' ? 'OpenAI' : 'Anthropic'} 接口`}
              action={
                <Button size="small" onClick={() => form.setFieldValue('protocol', suggestedProtocol)}>
                  切换协议
                </Button>
              }
            />
          )}
          <FormGrid columns={2}>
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
              <Input.Password
                placeholder={
                  settings.data?.llm?.hasApiKey
                    ? '••••••••（已设置）'
                    : PROTOCOL_DEFAULTS[protocol].keyHint
                }
              />
            </Form.Item>
            <Form.Item
              name="maxTokens"
              label="最大输出 Token 数"
              extra={<span className="hint">单位：tokens；默认 2048，表示单次模型响应最多生成的输出长度。</span>}
            >
              <InputNumber
                min={64}
                max={1000000}
                step={64}
                addonAfter="tokens"
                style={{ width: '100%' }}
              />
            </Form.Item>
          </FormGrid>
          <Alert
            type="info"
            showIcon
            className="settings-alert"
            message="最大输出 Token 的配置边界"
            description={
              <div>
                token 是模型处理文本的长度单位，不等同于字符数。此值只限制单次响应输出，不是模型上下文窗口；
                输入历史、工具结果与输出合计仍需落在模型上下文上限内。配置范围 64-1,000,000，
                但实际可用最大值必须以所选模型和供应商限制为准。设置过小可能截断生成内容，设置过大可能被供应商拒绝。
                保存后对下一次模型请求生效，连接测试固定使用较小的测试输出。
              </div>
            }
          />
          {settings.data?.llm?.hasApiKey && (
            <Button size="small" danger icon={<ClearOutlined />} onClick={() => setClearKey((value) => !value)}>
              {clearKey ? '保存后将清除密钥（点击取消）' : '保存时清除已存密钥'}
            </Button>
          )}
          <div className="settings-action-row">
            <div className="hint">
              生成失败会回退到内置生成器。资源生成会话同样适用，并在消息中标注来源。
            </div>
            <Button icon={<ThunderboltOutlined />} loading={testing} onClick={testConnection}>
              测试连接
            </Button>
          </div>
          {testResult && (
            <Alert
              className="settings-alert"
              type={testResult.ok ? 'success' : 'error'}
              showIcon
              message={testResult.ok ? `连接正常 · ${testResult.ms}ms` : '连接失败'}
              description={
                <div className="settings-test-result">
                  <div className="mono">
                    {testResult.protocol} · {testResult.model || '(未设置模型)'}
                  </div>
                  <div className="mono faint">{testResult.endpoint}</div>
                  <div>{testResult.ok ? `返回：${testResult.reply}` : testResult.error}</div>
                </div>
              }
            />
          )}
        </div>
      ),
    },
    {
      key: 'agent',
      label: (
        <SectionHeader
          icon={<ThunderboltOutlined />}
          title="Agent Loop"
          description="控制技能生成时的步骤、工具调用、历史消息与超时。"
          frequency="常用"
        />
      ),
      children: (
        <div className="settings-section-body">
          <FormGrid columns={4}>
            <Form.Item name="maxSteps" label="最大步骤" extra={<span className="hint">达到上限会提示继续或调整</span>}>
              <InputNumber min={1} max={100} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="maxToolCallsPerStep" label="单步最多工具调用">
              <InputNumber min={1} max={50} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="historyLimit" label="携带历史消息数" extra={<span className="hint">最近 N 条会话消息</span>}>
              <InputNumber min={4} max={100} style={{ width: '100%' }} />
            </Form.Item>
            <Form.Item name="timeoutMs" label="单次模型调用超时（毫秒）">
              <InputNumber min={30000} max={1800000} step={10000} style={{ width: '100%' }} />
            </Form.Item>
          </FormGrid>
          <div className="hint">修改后对下一次会话消息生效。</div>
        </div>
      ),
    },
    {
      key: 'logs',
      label: (
        <SectionHeader
          icon={<DatabaseOutlined />}
          title="日志保留"
          description="统一管理网关、平台 API、MCP、Agent 与会话日志。"
        />
      ),
      children: (
        <div className="settings-section-body">
          <Form.Item
            name="logRetention"
            label="保留条数"
            extra={<span className="hint">100-5000；降低后立即裁剪</span>}
          >
            <InputNumber min={100} max={5000} step={100} style={{ width: 200 }} />
          </Form.Item>
        </div>
      ),
    },
    {
      key: 'site',
      label: (
        <SectionHeader
          icon={<SettingOutlined />}
          title="站点信息"
          description="显示在侧栏、公开文档页与 MCP Server 标题中。"
        />
      ),
      children: (
        <div className="settings-section-body">
          <Form.Item name="siteName" label="站点名称">
            <Input placeholder="MockBridge" maxLength={40} />
          </Form.Item>
          <div className="hint">修改后刷新页面即可看到。</div>
        </div>
      ),
    },
    {
      key: 'service',
      label: (
        <SectionHeader
          icon={<CloudServerOutlined />}
          title="服务地址"
          description="查看当前环境的 API、MCP 与健康检查入口。"
        />
      ),
      children: (
        <div className="settings-section-body">
          <div className="kv-list">
            <div className="kv"><span className="k">API 网关</span><span className="v">{baseUrl}/gw<CopyButton text={`${baseUrl}/gw`} type="icon" /></span></div>
            <div className="kv"><span className="k">MCP 端点</span><span className="v">{baseUrl}/mcp/&lt;slug&gt;<CopyButton text={`${baseUrl}/mcp/`} type="icon" /></span></div>
            <div className="kv"><span className="k">平台 API</span><span className="v">{baseUrl}/platform/v1<CopyButton text={`${baseUrl}/platform/v1`} type="icon" /></span></div>
            <div className="kv"><span className="k">平台规范</span><span className="v">{baseUrl}/platform/v1/spec<CopyButton text={`${baseUrl}/platform/v1/spec`} type="icon" /></span></div>
            <div className="kv"><span className="k">平台能力 MCP</span><span className="v">{baseUrl}/mcp/platform<CopyButton text={`${baseUrl}/mcp/platform`} type="icon" /></span></div>
            <div className="kv"><span className="k">健康检查</span><span className="v">{baseUrl}/health<CopyButton text={`${baseUrl}/health`} type="icon" /></span></div>
            <div className="kv"><span className="k">版本 / 端口</span><span className="v">v{meta.data?.version || '1.0.0'} · API {meta.data?.apiVersion || 'v1'} · {meta.data?.port || 28790}</span></div>
          </div>
        </div>
      ),
    },
    {
      key: 'safety',
      label: (
        <SectionHeader
          icon={<SafetyCertificateOutlined />}
          title="安全与维护"
          description="内部 Demo 安全提示与演示数据重置。"
          frequency="低频"
        />
      ),
      children: (
        <div className="settings-section-body">
          <Alert
            type="warning"
            showIcon
            message="仅用于内部 Demo 环境"
            description="认证与连接器脚本运行在 Node VM 沙箱中，可以发起任意 HTTP 请求。不要把管理台与脚本编辑能力直接暴露到公网。"
          />
          <div className="settings-danger-row">
            <div>
              <div className="settings-danger-title">重置为演示数据</div>
              <div className="hint">会恢复内置资源并清空生成会话、调用日志与站点设置，无法恢复。</div>
            </div>
            <Button danger icon={<ClearOutlined />} onClick={resetDemo}>
              重置数据
            </Button>
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="page settings-page">
      <PageHeader
        title="公共配置中心"
        description="按使用频率组织的全局配置。修改后立即生效。"
        actions={
          <Button type="primary" icon={<SaveOutlined />} loading={saving} onClick={save}>
            保存设置
          </Button>
        }
      />

      <Form form={form} layout="vertical" requiredMark={false}>
        <Collapse
          className="settings-collapse"
          defaultActiveKey={['llm', 'agent']}
          expandIconPosition="end"
          items={items}
        />
      </Form>
    </div>
  );
}
