import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Button, Dropdown, Segmented } from 'antd';
import { DownOutlined, PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { EmptyState, LoadingBlock, PageHeader, RelativeTime } from '../components/index.jsx';

export default function AuthPlugins() {
  const navigate = useNavigate();
  const [type, setType] = useState('全部');
  const list = useApi(() => api.get('/platform/v1/auth-plugins'), []);

  const rows = useMemo(() => {
    const items = Array.isArray(list.data) ? list.data : [];
    if (type === 'API 认证') return items.filter((p) => p.type === 'api');
    if (type === 'MCP 认证') return items.filter((p) => p.type === 'mcp');
    return items;
  }, [list.data, type]);

  const createMenu = {
    items: [
      { key: 'api', label: 'API 认证插件' },
      { key: 'mcp', label: 'MCP 认证插件' },
    ],
    onClick: ({ key }) => navigate(`/auth/new?type=${key}`),
  };

  return (
    <div className="page">
      <PageHeader
        title="认证 SPI"
        description="认证被抽象成在线脚本：实现 authenticate(ctx) 即可。API 与 MCP 分别选择插件，切换认证方式不影响其他接口。"
        actions={
          <Dropdown menu={createMenu} trigger={['click']}>
            <Button type="primary" icon={<PlusOutlined />}>
              新建插件 <DownOutlined style={{ fontSize: 10 }} />
            </Button>
          </Dropdown>
        }
      />

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-body" style={{ padding: '14px 16px' }}>
          <div className="row-between">
            <div className="toolbar">
              <Segmented value={type} onChange={setType} options={['全部', 'API 认证', 'MCP 认证']} />
              <span className="faint small">{rows.length} 个插件</span>
            </div>
            <span className="hint">
              契约：<code>authenticate(ctx)</code> → <code>{'{ ok: true, identity }'}</code> 或 <code>{'{ ok: false, status, message }'}</code>
            </span>
          </div>
        </div>
      </div>

      {list.loading ? (
        <LoadingBlock />
      ) : list.error ? (
        <EmptyState title="加载失败" desc={list.error} action={<Button onClick={() => list.reload()}>重试</Button>} />
      ) : rows.length === 0 ? (
        <div className="panel">
          <EmptyState
            title="没有匹配的认证插件"
            desc="新建一个插件，或到设置里切换筛选条件。"
            action={<Button type="primary" onClick={() => navigate('/auth/new?type=api')}>新建 API 认证</Button>}
          />
        </div>
      ) : (
        <div className="card-grid">
          {rows.map((plugin) => {
            const usedCount = (plugin.usedByApis?.length || 0) + (plugin.usedByMcp?.length || 0);
            return (
              <div
                className="resource-card"
                key={plugin.id}
                onClick={() => navigate(`/auth/${plugin.id}`)}
                role="button"
                tabIndex={0}
              >
                <div className="resource-card-head">
                  <div className="row" style={{ gap: 8 }}>
                    <SafetyCertificateOutlined style={{ color: 'var(--warn)', fontSize: 16 }} />
                    <span className="resource-name">{plugin.name}</span>
                  </div>
                  <span className={`chip ${plugin.type === 'mcp' ? 'signal' : ''}`}>
                    {plugin.type === 'mcp' ? 'MCP 认证' : 'API 认证'}
                  </span>
                </div>
                <div className="resource-desc">{plugin.description || '未填写描述'}</div>
                <div className="row" style={{ marginTop: 12 }}>
                  <span className={`chip ${plugin.enabled === false ? '' : 'ok'}`}>
                    <span className={`status-dot ${plugin.enabled === false ? 'warn' : 'ok'}`} />
                    {plugin.enabled === false ? '停用' : '启用'}
                  </span>
                  {plugin.system && <span className="chip signal">内置</span>}
                  <span className="chip mono">{Object.keys(plugin.defaultConfig || {}).length} 项默认配置</span>
                </div>
                <div className="resource-foot">
                  <span>{usedCount ? `被 ${usedCount} 处引用` : '尚未被引用'}</span>
                  <span style={{ marginLeft: 'auto' }}>
                    更新于 <RelativeTime value={plugin.updatedAt} />
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
