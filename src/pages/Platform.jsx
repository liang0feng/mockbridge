import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Segmented, Tabs } from 'antd';
import {
  ApiOutlined,
  CodeOutlined,
  FileTextOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { api, pretty } from '../api.js';
import { useApi } from '../hooks.js';
import { appPath } from '../base-path.js';
import {
  CopyBlock,
  CopyButton,
  DataTable,
  EmptyState,
  JsonPreview,
  LoadingBlock,
  MethodBadge,
  PageHeader,
  Panel,
} from '../components/index.jsx';

const OBJ_ICONS = {
  Api: <ApiOutlined />,
  Connector: <CodeOutlined />,
  AuthPlugin: <SafetyCertificateOutlined />,
  McpServer: <ThunderboltOutlined />,
  Doc: <FileTextOutlined />,
};

export default function Platform() {
  const specState = useApi(() => api.get('/platform/v1/spec'), []);
  const authState = useApi(() => api.get('/platform/v1/auth-plugins/auth_platform'), []);
  const [tab, setTab] = useState('AI 提示词');
  const [objTab, setObjTab] = useState('Api');

  if (specState.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在读取平台规范…" />
      </div>
    );
  }

  if (specState.error) {
    return (
      <div className="page">
        <EmptyState
          title="无法读取平台规范"
          desc={specState.error}
          action={<Button onClick={() => specState.reload()}>重试</Button>}
        />
      </div>
    );
  }

  const spec = specState.data;
  const token = authState.data?.defaultConfig?.token || 'platform-demo-token';
  const mcpConfig = pretty({
    mcpServers: {
      'mockbridge-platform': {
        type: 'http',
        url: spec.mcp.endpoint,
        headers: { Authorization: 'Bearer ' + token },
      },
    },
  });

  const aiPrompt = `连接 MockBridge 平台 MCP：${spec.mcp.endpoint}
认证：Authorization: Bearer ${token}

请依次调用：
1. platform_get_spec 读取对象规范
2. platform_create_api 创建 /invoices：生成 8 条发票数据（invoiceNo, customer, amount, status, issuedAt）
3. platform_create_api 创建 /health-check：type=script，用 http.request 调用外部 API
4. platform_test_api 验证两个接口
5. platform_get_connector / platform_update_connector 查看并修改连接器脚本
6. platform_create_mcp_server：name=财务 MCP，slug=finance，绑定上一步的 API
7. platform_create_doc（publish=true）生成一篇接入文档`;

  const snippets = {
    'AI 提示词': { label: 'prompt.txt', code: aiPrompt },
    'MCP 配置': { label: 'claude_desktop_config.json', code: mcpConfig },
    'HTTP 创建': { label: 'bash', code: spec.examples.createApiViaHttp },
    版本: { label: 'compatibility', code: spec.compatibility },
  };

  const endpointColumns = [
    {
      title: '资源',
      dataIndex: 'group',
      width: 84,
      render: (g) => <span className="chip mono">{g}</span>,
    },
    {
      title: '方法',
      dataIndex: 'method',
      width: 82,
      render: (m) => <MethodBadge method={m} />,
    },
    {
      title: '路径',
      dataIndex: 'path',
      width: 250,
      render: (p) => <span className="mono" style={{ fontSize: 11.5 }}>{spec.basePath}{p}</span>,
    },
    {
      title: '说明',
      dataIndex: 'summary',
      render: (s) => <span className="small muted">{s}</span>,
    },
  ];

  const toolColumns = [
    {
      title: '工具',
      dataIndex: 'name',
      width: 220,
      render: (n) => <span className="mono" style={{ fontSize: 11.5 }}>{n}</span>,
    },
    {
      title: '说明',
      dataIndex: 'description',
      render: (s) => <span className="small muted">{s}</span>,
    },
  ];

  const objectEntries = Object.entries(spec.objects || {});
  const activeObject = spec.objects?.[objTab] || objectEntries[0]?.[1];

  return (
    <div className="page">
      <PageHeader
        title="开放能力"
        description="平台自身也按同一套对象规范开放。UI、HTTP API 与 MCP 工具共用一份定义，AI 可以直接读取、创建和修改 Mock、脚本 API、连接器、认证 SPI 与 MCP。"
        actions={
          <>
            <span className="chip signal">
              <span className="status-dot ok" />
              API {spec.platformApiVersion}
            </span>
            <Button href={appPath('/p/platform-api')} target="_blank" rel="noreferrer">
              规范文档
            </Button>
          </>
        }
      />

      <div className="panel" style={{ marginBottom: 20 }}>
        <div className="panel-body" style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0,1fr))', gap: 18 }}>
          <div>
            <div className="section-label">平台 API</div>
            <div className="row">
              <span className="mono" style={{ fontSize: 12.5 }}>{spec.basePath}</span>
              <CopyButton text={`${spec.baseUrl}${spec.basePath}`} type="icon" />
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              机器可读规范：<Link to="#" onClick={(e) => { e.preventDefault(); window.open(`${spec.baseUrl}${spec.basePath}/spec`, '_blank'); }}>/spec</Link>
            </div>
          </div>
          <div>
            <div className="section-label">平台能力 MCP</div>
            <div className="row">
              <span className="mono" style={{ fontSize: 12.5 }}>{spec.mcp.endpoint}</span>
              <CopyButton text={spec.mcp.endpoint} type="icon" />
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              {spec.mcp.tools.length} 个工具 · 认证插件 <code>auth_platform</code>
            </div>
          </div>
          <div>
            <div className="section-label">兼容策略</div>
            <div className="hint">{spec.compatibility}</div>
          </div>
        </div>
      </div>

      <Panel
        title="让 AI 直接生成"
        sub="平台 API 与 MCP 各给一条路径"
        extra={<Segmented size="small" value={tab} onChange={setTab} options={['AI 提示词', 'MCP 配置', 'HTTP 创建', '版本']} />}
        style={{ marginBottom: 20 }}
      >
        <div className="hint" style={{ marginBottom: 12 }}>
          {tab === 'AI 提示词'
            ? '把这段提示词交给任意支持 MCP 的 Agent，即可连续创建 API、验证并开放为 MCP。'
            : tab === 'MCP 配置'
              ? '将平台能力 MCP 加入客户端，Agent 就获得创建平台资源的能力。令牌来自认证插件 auth_platform。'
              : tab === 'HTTP 创建'
                ? '不接 MCP 也可以直接调用平台 API，请求/响应对象与 UI 完全一致。'
                : '版本只做路径主版本 + 兼容新增；/admin 保留为兼容别名。'}
        </div>
        <CopyBlock code={snippets[tab].code} label={snippets[tab].label} />
      </Panel>

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <Panel title="平台 API 清单" sub={`${spec.endpoints.length} 个端点`} flush>
          <DataTable
            dataSource={spec.endpoints}
            columns={endpointColumns}
            rowKey={(row) => `${row.method}-${row.path}`}
            size="small"
            scroll={{ y: 460 }}
          />
        </Panel>

        <Panel title="平台 MCP 工具" sub={`${spec.mcp.tools.length} 个`} flush>
          <DataTable
            dataSource={spec.mcp.tools}
            columns={toolColumns}
            rowKey="name"
            size="small"
            scroll={{ y: 330 }}
          />
          <div style={{ padding: '12px 16px', borderTop: '1px solid var(--line-soft)' }}>
            <div className="section-label">认证令牌</div>
            <div className="row">
              <code style={{ fontSize: 11.5 }}>{token}</code>
              <CopyButton text={token} type="icon" />
              <Link to="/auth/auth_platform" className="link-arrow" style={{ marginLeft: 'auto' }}>
                修改插件
              </Link>
            </div>
            <div className="hint" style={{ marginTop: 8 }}>
              平台 MCP 同样走认证 SPI；生产环境请更换默认令牌并限制来源。
            </div>
          </div>
        </Panel>
      </div>

      <Panel title="对象规范" sub="一份定义，三处复用">
        <Tabs
          activeKey={objTab}
          onChange={setObjTab}
          items={objectEntries.map(([name, def]) => ({
            key: name,
            label: (
              <span className="row" style={{ gap: 6 }}>
                {OBJ_ICONS[name]}
                {name}
              </span>
            ),
            children: (
              <div className="grid-2" style={{ alignItems: 'start' }}>
                <div>
                  <p className="hint" style={{ marginTop: 0 }}>{def.description}</p>
                  <div className="kv-list">
                    {Object.entries(def.fields).map(([field, desc]) => (
                      <div className="kv" key={field}>
                        <span className="k mono">{field}</span>
                        <span className="v">{desc}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="section-label">示例</div>
                  <JsonPreview value={def.example} />
                </div>
              </div>
            ),
          }))}
        />
      </Panel>

      <div className="hint" style={{ marginTop: 14 }}>
        当前平台 API 为内网 Demo 开放。对外部署时请通过网关做访问控制，并更换 <code>auth_platform</code> 的默认令牌。
      </div>
    </div>
  );
}
