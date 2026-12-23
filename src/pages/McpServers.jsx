import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from 'antd';
import { CodeOutlined, PlusOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { AddButton, CopyButton, EmptyState, LoadingBlock, PageHeader } from '../components/index.jsx';
import { appPath, PUBLIC_BASE_URL } from '../base-path.js';

function PlatformCard({ onClick, toolCount = 19 }) {
  return (
    <div className="resource-card" onClick={onClick} role="button" tabIndex={0} style={{ borderColor: 'var(--warn-bg)' }}>
      <div className="resource-card-head">
        <div style={{ minWidth: 0 }}>
          <div className="resource-name">平台能力 MCP</div>
          <div className="cell-sub" style={{ maxWidth: 300 }}>让 AI 直接创建 API、连接器、认证插件与 MCP Server。</div>
        </div>
        <span className="chip signal">内置</span>
      </div>
      <div className="row" style={{ marginTop: 12 }}>
        <span className="chip">{toolCount} 个工具</span>
        <span className="chip mono">/mcp/platform</span>
      </div>
      <div className="resource-foot">
        <span className="row" style={{ gap: 6 }}>
          <CodeOutlined /> 规范与示例
        </span>
        <span style={{ marginLeft: 'auto' }}>auth_platform</span>
      </div>
    </div>
  );
}

export default function McpServers() {
  const navigate = useNavigate();
  const list = useApi(() => api.get('/platform/v1/mcp-servers'), []);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;

  return (
    <div className="page">
      <PageHeader
        title="MCP Server"
        description="每个 Server 绑定一组 API，通过一个 Streamable HTTP 端点暴露成一组 MCP 工具。认证同样走 SPI 脚本。"
        actions={<AddButton onClick={() => navigate('/servers/new')}>新建 MCP Server</AddButton>}
      />

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-body" style={{ padding: '13px 16px' }}>
          <div className="row-between">
            <span className="hint">
              端点格式 <code>{baseUrl}/mcp/&lt;slug&gt;</code> · 无状态 Streamable HTTP · 工具调用直接复用 API 执行引擎
            </span>
            <a className="link-arrow" href={appPath('/p/mcp-guide')} target="_blank" rel="noreferrer">
              接入说明
            </a>
          </div>
        </div>
      </div>

      {list.loading ? (
        <LoadingBlock />
      ) : list.error ? (
        <EmptyState title="加载失败" desc={list.error} action={<Button onClick={() => list.reload()}>重试</Button>} />
      ) : (
        <div className="card-grid">
          <PlatformCard
            onClick={() => navigate('/platform')}
            toolCount={meta.data?.counts?.platformTools || 19}
          />

          {(list.data || []).map((server) => {
            const endpoint = `${baseUrl}/mcp/${server.slug}`;
            const toolCount = server.tools?.length || 0;
            return (
              <div
                className="resource-card"
                key={server.id}
                onClick={() => navigate(`/servers/${server.id}`)}
                role="button"
                tabIndex={0}
              >
                <div className="resource-card-head">
                  <div style={{ minWidth: 0 }}>
                    <div className="resource-name">{server.name}</div>
                    <div className="cell-sub" style={{ maxWidth: 300 }}>{server.description || '未填写描述'}</div>
                  </div>
                  <span className={`chip ${server.enabled === false ? '' : 'ok'}`}>
                    <span className={`status-dot ${server.enabled === false ? 'warn' : 'ok'}`} />
                    {server.enabled === false ? '停用' : '启用'}
                  </span>
                </div>

                <div className="row" style={{ marginTop: 12 }}>
                  <span className="chip signal">{toolCount} 个工具</span>
                  {server.system && <span className="chip">平台预置</span>}
                  {server.platformEndpointIds?.length ? (
                    <span className="chip">平台 API {server.platformEndpointIds.length}</span>
                  ) : null}
                  <span className="chip">{server.authPlugin || '公开访问'}</span>
                  <span className="chip mono">/mcp/{server.slug}</span>
                </div>

                <div className="resource-foot">
                  <span className="mono" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 210 }}>
                    {endpoint}
                  </span>
                  <span style={{ marginLeft: 'auto' }}>
                    <CopyButton text={endpoint} type="icon" />
                  </span>
                </div>
              </div>
            );
          })}

          {!list.data?.length && (
            <div
              className="resource-card"
              style={{ borderStyle: 'dashed', justifyContent: 'center', alignItems: 'center', textAlign: 'center' }}
              onClick={() => navigate('/servers/new')}
              role="button"
              tabIndex={0}
            >
              <PlusOutlined style={{ fontSize: 20, color: 'var(--faint)' }} />
              <div className="resource-name" style={{ marginTop: 10 }}>新建 MCP Server</div>
              <div className="hint">勾选一组 API，生成一个端点。</div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
