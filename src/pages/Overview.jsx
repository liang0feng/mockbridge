import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Segmented } from 'antd';
import {
  ApiOutlined,
  CodeOutlined,
  DeploymentUnitOutlined,
  PlusOutlined,
  SafetyCertificateOutlined,
  ThunderboltOutlined,
} from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { appPath, PUBLIC_BASE_URL } from '../base-path.js';
import {
  CopyBlock,
  DataTable,
  EmptyState,
  HttpStatus,
  LoadingBlock,
  MethodBadge,
  Panel,
  RelativeTime,
  StatStrip,
} from '../components/index.jsx';

function Topology({ counts, baseUrl }) {
  return (
    <div className="topology-card">
      <div className="topology-head">
        <span>数据流向</span>
        <span className="topology-live">
          <span className="pulse-dot" style={{ width: 6, height: 6 }} />
          路由正常
        </span>
      </div>
      <svg className="topology-svg" viewBox="0 0 720 300" role="img" aria-label="请求从数据源经过 MockBridge 到调用方的数据流示意图">
        <path className="topo-line" d="M166 91 C 220 91, 225 140, 275 140" />
        <path className="topo-line" d="M166 221 C 220 221, 225 165, 275 165" />
        <path className="topo-line hot" d="M445 140 C 500 140, 505 91, 554 91" />
        <path className="topo-line hot" d="M445 165 C 500 165, 505 221, 554 221" />

        <circle cx="166" cy="91" r="3" className="topo-dot" />
        <circle cx="166" cy="221" r="3" className="topo-dot" />
        <circle cx="554" cy="91" r="3" className="topo-dot" />
        <circle cx="554" cy="221" r="3" className="topo-dot" />

        <g>
          <rect className="topo-node" x="16" y="62" width="150" height="58" rx="4" />
          <text x="31" y="86" fontSize="13" fontWeight="600" fill="var(--ink-900)">
            Mock 数据
          </text>
          <text x="31" y="105" fontSize="12" fill="var(--ink-400)" fontFamily="Consolas, monospace">
            Excel 导入 / AI 生成
          </text>
        </g>
        <g>
          <rect className="topo-node" x="16" y="192" width="150" height="58" rx="4" />
          <text x="31" y="216" fontSize="13" fontWeight="600" fill="var(--ink-900)">
            外部系统
          </text>
          <text x="31" y="235" fontSize="12" fill="var(--ink-400)" fontFamily="Consolas, monospace">
            连接器 · token · 签名
          </text>
        </g>

        <rect className="topo-hub" x="275" y="105" width="170" height="98" rx="6" />
        <circle cx="423" cy="123" r="3.5" fill="var(--brand-primary)" />
        <text x="293" y="136" fontSize="16" fontWeight="600" fill="var(--ink-900)">
          MockBridge
        </text>
        <text x="293" y="157" fontSize="12" fill="var(--ink-500)" fontFamily="Consolas, monospace">
          {counts.apis} API · {counts.tools} 工具
        </text>
        <text x="293" y="175" fontSize="12" fill="var(--ink-400)" fontFamily="Consolas, monospace">
          认证 SPI · 脚本沙箱
        </text>
        <text x="293" y="191" fontSize="12" fill="var(--ink-400)" fontFamily="Consolas, monospace">
          /gw · /mcp
        </text>

        <g>
          <rect className="topo-node" x="554" y="62" width="150" height="58" rx="4" />
          <text x="569" y="86" fontSize="13" fontWeight="600" fill="var(--ink-900)">
            HTTP 调用
          </text>
          <text x="569" y="105" fontSize="12" fill="var(--ink-400)" fontFamily="Consolas, monospace">
            /gw/*
          </text>
        </g>
        <g>
          <rect className="topo-node" x="554" y="192" width="150" height="58" rx="4" />
          <text x="569" y="216" fontSize="13" fontWeight="600" fill="var(--ink-900)">
            AI Agent
          </text>
          <text x="569" y="235" fontSize="12" fill="var(--ink-400)" fontFamily="Consolas, monospace">
            /mcp/*
          </text>
        </g>
      </svg>

      <div className="topo-fallback">
        <span className="chip">Mock 数据 / 外部系统</span>
        <span className="faint">→</span>
        <span className="chip signal">MockBridge 网关</span>
        <span className="faint">→</span>
        <span className="chip">HTTP / MCP</span>
      </div>

      <div className="topology-foot">
        <span className="mono">{baseUrl.replace(/^https?:\/\//, '')}</span>
        <span className="faint">认证、脚本与路由在此汇合</span>
      </div>
    </div>
  );
}

export default function Overview() {
  const navigate = useNavigate();
  const stats = useApi(() => api.get('/platform/v1/stats'), []);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const [tab, setTab] = useState('HTTP');

  if (stats.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在读取运行状态…" />
      </div>
    );
  }

  if (stats.error) {
    return (
      <div className="page">
        <EmptyState title="无法读取运行状态" desc={stats.error} action={<Button onClick={() => stats.reload()}>重试</Button>} />
      </div>
    );
  }

  const data = stats.data;
  const counts = data.counts;
  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;

  const snippets = {
    HTTP: {
      label: 'bash',
      code: `curl "${baseUrl}/gw/users?__page=1&__size=3" \\
  -H "x-api-key: demo-key-123"`,
    },
    MCP: {
      label: 'claude_desktop_config.json',
      code: `{
  "mcpServers": {
    "user-center": {
      "type": "http",
      "url": "${baseUrl}/mcp/user-center",
      "headers": { "Authorization": "Bearer mcp-demo-token" }
    }
  }
}`,
    },
    脚本: {
      label: 'connector.js',
      code: `async function buildRequest(ctx) {
  return {
    url: '/upstream/weather',
    method: 'GET',
    headers: { Authorization: 'Bearer ' + ctx.token },
    query: { city: '杭州' }
  };
}`,
    },
  };

  const logs = (data.recentLogs || []).filter((l) => l.status).slice(0, 6);

  const columns = [
    {
      title: '请求',
      key: 'req',
      render: (_, row) => (
        <div className="method-cell">
          <MethodBadge method={row.method} />
          <span className="path">{row.path}</span>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 92,
      render: (s) => <HttpStatus status={s} />,
    },
    {
      title: '耗时',
      dataIndex: 'duration',
      width: 84,
      render: (d) => (d !== undefined && d !== null ? <span className="mono small">{d} ms</span> : '—'),
    },
    {
      title: '时间',
      dataIndex: 'at',
      width: 100,
      render: (v) => <RelativeTime value={v} />,
    },
  ];

  return (
    <div className="page canvas-grid">
      <div className="hero">
        <div className="hero-copy">
          <div className="hero-rule" />
          <h1 className="hero-title">接口、连接器、MCP，<br />一条线接起来。</h1>
          <p className="hero-sub">
            为快速 Demo 而生的集成工具台。用 Excel 或 AI 生成 Mock 数据，在线编写连接器与认证脚本，
            再把一组 API 暴露成 MCP 工具——认证统一抽象，逻辑互不影响。
          </p>
          <div className="hero-actions">
            <Button className="btn-signal" icon={<PlusOutlined />} onClick={() => navigate('/apis/new')}>
              新建接口
            </Button>
            <Button className="btn-ghost-dark" icon={<ThunderboltOutlined />} onClick={() => navigate('/servers/new')}>
              创建 MCP Server
            </Button>
          </div>
          <div className="hero-note">
            <span className="pulse-dot" />
            示例数据已就绪 · 端口 {meta.data?.port || 28790} · 脚本沙箱在线
          </div>
        </div>
        <Topology counts={{ apis: counts.apis, tools: counts.tools }} baseUrl={baseUrl} />
      </div>

      <StatStrip
        items={[
          { label: '接口', value: counts.apis, foot: `${counts.enabledApis} 个已启用` },
          { label: 'MCP 工具', value: counts.tools, foot: `${counts.mcpServers} 个 Server${meta.data?.counts?.platformTools ? ` · 平台内置 ${meta.data.counts.platformTools}` : ''}` },
          { label: '24 小时调用', value: data.calls24h, foot: data.calls24h ? '含 MCP 工具调用' : '等待第一次请求' },
          { label: '成功率', value: `${data.successRate}%`, foot: `${counts.publishedDocs} 篇文档已上线` },
        ]}
      />

      <div className="grid-2" style={{ marginBottom: 20 }}>
        <Panel
          title="快速开始"
          sub="复制即用"
          extra={<Segmented size="small" value={tab} onChange={setTab} options={['HTTP', 'MCP', '脚本']} />}
        >
          <div className="hint" style={{ marginBottom: 12 }}>
            {tab === 'HTTP'
              ? '带上内置示例密钥，直接访问用户列表。'
              : tab === 'MCP'
                ? '把这段配置加入 Claude Desktop 或任意 MCP 客户端。'
                : '连接器脚本负责取 token、构造请求与转换响应。'}
          </div>
          <CopyBlock code={snippets[tab].code} label={snippets[tab].label} />
          <div style={{ marginTop: 14, display: 'flex', gap: 18, flexWrap: 'wrap' }}>
            <a className="link-arrow" href={appPath('/p/quick-start')} target="_blank" rel="noreferrer">
              查看完整快速开始
            </a>
            <a className="link-arrow" href="/studio">
              用技能生成一套资源
            </a>
            <a className="link-arrow" href="/skills">
              查看内置技能库
            </a>
          </div>
        </Panel>

        <Panel
          title="最近调用"
          sub="网关与 MCP"
          extra={<a className="link-arrow" href="/logs">全部日志</a>}
          flush
        >
          {logs.length ? (
            <DataTable
              dataSource={logs}
              columns={columns}
              rowKey="id"
              size="middle"
              showHeader={false}
            />
          ) : (
            <EmptyState
              title="还没有调用记录"
              desc="复制左侧的 curl 执行一次，这里会实时出现请求。"
            />
          )}
        </Panel>
      </div>

      <div className="cap-grid">
        <div className="resource-card" onClick={() => navigate('/auth')} role="button" tabIndex={0}>
          <div className="resource-card-head">
            <SafetyCertificateOutlined style={{ fontSize: 18, color: 'var(--warn)' }} />
            <span className="chip mono">SPI</span>
          </div>
          <div className="resource-name" style={{ marginTop: 12 }}>
            统一认证层
          </div>
          <div className="resource-desc">
            API 与 MCP 共用一套认证抽象。API Key、JWT 或自定义脚本随取随换，插件之间互不影响。
          </div>
          <div className="resource-foot">在线编辑 authenticate(ctx) · 即时生效</div>
        </div>

        <div className="resource-card" onClick={() => navigate('/connectors')} role="button" tabIndex={0}>
          <div className="resource-card-head">
            <DeploymentUnitOutlined style={{ fontSize: 18, color: 'var(--brand-primary)' }} />
            <span className="chip mono">HTTP</span>
          </div>
          <div className="resource-name" style={{ marginTop: 12 }}>
            连接器
          </div>
          <div className="resource-desc">
            用一段脚本拿到 token、签名并完成请求映射。任何 HTTP 接口都能注册成平台 API。
          </div>
          <div className="resource-foot">{counts.connectors} 个连接器 · 支持在线调试</div>
        </div>

        <div className="resource-card" onClick={() => navigate('/servers')} role="button" tabIndex={0}>
          <div className="resource-card-head">
            <ThunderboltOutlined style={{ fontSize: 18, color: 'var(--ok)' }} />
            <span className="chip mono">MCP</span>
          </div>
          <div className="resource-name" style={{ marginTop: 12 }}>
            MCP Server
          </div>
          <div className="resource-desc">
            勾选一组 API，一个端点就变成一组工具。Streamable HTTP，无需为每个接口单独部署。
          </div>
          <div className="resource-foot">{counts.mcpServers} 个 Server · 认证可插拔</div>
        </div>

        <div className="resource-card" onClick={() => navigate('/platform')} role="button" tabIndex={0}>
          <div className="resource-card-head">
            <CodeOutlined style={{ fontSize: 18, color: 'var(--warn)' }} />
            <span className="chip mono">v1</span>
          </div>
          <div className="resource-name" style={{ marginTop: 12 }}>
            开放能力
          </div>
          <div className="resource-desc">
            平台自身也按同一套对象规范开放：AI 通过平台 API 或 /mcp/platform 直接生成 API、连接器与 MCP。
          </div>
          <div className="resource-foot">对象规范 · 版本兼容 · 平台能力 MCP</div>
        </div>
      </div>
    </div>
  );
}
