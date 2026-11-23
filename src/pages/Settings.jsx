import React, { useEffect, useState } from 'react';
import { App as AntApp, Button, Form, Input, Alert } from 'antd';
import { ClearOutlined, SaveOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import {
  CopyButton,
  PageHeader,
  Panel,
} from '../components/index.jsx';

export default function Settings() {
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();
  const settings = useApi(() => api.get('/platform/v1/settings'), []);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const [saving, setSaving] = useState(false);
  const [clearKey, setClearKey] = useState(false);

  useEffect(() => {
    if (!settings.data) return;
    form.setFieldsValue({
      siteName: settings.data.siteName,
      baseUrl: settings.data.llm?.baseUrl || '',
      model: settings.data.llm?.model || '',
      apiKey: '',
    });
    setClearKey(false);
  }, [settings.data, form]);

  const save = async () => {
    setSaving(true);
    try {
      const values = await form.validateFields();
      const apiKey = clearKey ? '' : values.apiKey || undefined;
      await api.put('/platform/v1/settings', {
        siteName: values.siteName,
        llm: {
          baseUrl: values.baseUrl || '',
          model: values.model || '',
          apiKey,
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
        title="设置"
        description="站点名称、AI 生成所用的大模型，以及演示数据管理。修改后立即生效。"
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
              title="AI 生成 Mock 数据"
              sub="OpenAI 兼容接口"
              extra={
                <span className={`chip ${llmReady ? 'ok' : ''}`}>
                  <span className={`status-dot ${llmReady ? 'ok' : 'warn'}`} />
                  {llmReady ? '大模型优先' : '内置生成器'}
                </span>
              }
            >
              <Form.Item
                name="baseUrl"
                label="接口地址"
                extra={<span className="hint">例如 https://api.openai.com/v1，会请求 /chat/completions。</span>}
              >
                <Input placeholder="https://api.openai.com/v1" className="mono" />
              </Form.Item>
              <Form.Item name="model" label="模型">
                <Input placeholder="gpt-4o-mini / deepseek-chat / qwen-plus" className="mono" />
              </Form.Item>
              <Form.Item
                name="apiKey"
                label="API Key"
                extra={
                  <span className="hint">
                    {settings.data?.llm?.hasApiKey
                      ? '已保存密钥。留空表示保持不变。'
                      : '未配置密钥时使用内置生成器，同样支持中文业务语境。'}
                  </span>
                }
              >
                <Input.Password placeholder={settings.data?.llm?.hasApiKey ? '••••••••（已设置）' : 'sk-...'} />
              </Form.Item>
              {settings.data?.llm?.hasApiKey && (
                <Button size="small" danger icon={<ClearOutlined />} onClick={() => setClearKey(true)}>
                  {clearKey ? '保存后将清除密钥（点击取消）' : '保存时清除已存密钥'}
                </Button>
              )}
              <div className="hint" style={{ marginTop: 12 }}>
                生成时若大模型调用失败，会自动回退到内置生成器，并在生成结果中给出提示。
              </div>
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
            重置会恢复内置示例接口、连接器、认证插件、MCP Server 与三篇文档，并清空调用日志与站点设置。
          </div>
          <Button danger icon={<ClearOutlined />} onClick={resetDemo}>
            重置为演示数据
          </Button>
        </div>
      </Panel>
    </div>
  );
}