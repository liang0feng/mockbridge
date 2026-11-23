import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Button } from 'antd';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import { AddButton, EmptyState, LoadingBlock, PageHeader, RelativeTime } from '../components/index.jsx';

function functionsIn(code = '') {
  const list = [];
  if (/function\s+buildRequest/.test(code)) list.push('buildRequest');
  if (/function\s+fetchToken/.test(code)) list.push('fetchToken');
  if (/function\s+parseResponse/.test(code)) list.push('parseResponse');
  return list;
}

export default function Connectors() {
  const navigate = useNavigate();
  const list = useApi(() => api.get('/platform/v1/connectors'), []);

  return (
    <div className="page">
      <PageHeader
        title="连接器"
        description="把外部系统的 token、签名与字段映射收进一段脚本。接口层只关心调用，不关心对方怎么认证。"
        actions={<AddButton onClick={() => navigate('/connectors/new')}>新建连接器</AddButton>}
      />

      {list.loading ? (
        <LoadingBlock />
      ) : list.error ? (
        <EmptyState title="加载失败" desc={list.error} action={<Button onClick={() => list.reload()}>重试</Button>} />
      ) : !list.data?.length ? (
        <div className="panel">
          <EmptyState
            title="还没有连接器"
            desc="新建连接器，用脚本实现 buildRequest，把任意 HTTP 接口接进来。"
            action={<AddButton onClick={() => navigate('/connectors/new')}>新建连接器</AddButton>}
          />
        </div>
      ) : (
        <div className="card-grid">
          {list.data.map((conn) => (
            <div className="resource-card" key={conn.id} onClick={() => navigate(`/connectors/${conn.id}`)} role="button" tabIndex={0}>
              <div className="resource-card-head">
                <div style={{ minWidth: 0 }}>
                  <div className="resource-name">{conn.name}</div>
                  <div className="cell-sub" style={{ maxWidth: 300 }}>{conn.description || '未填写描述'}</div>
                </div>
                <span className={`chip ${conn.enabled === false ? '' : 'ok'}`}>
                  <span className={`status-dot ${conn.enabled === false ? 'warn' : 'ok'}`} />
                  {conn.enabled === false ? '停用' : '启用'}
                </span>
              </div>

              <div className="row" style={{ marginTop: 12 }}>
                {functionsIn(conn.code).map((fn) => (
                  <span key={fn} className="chip mono">
                    {fn}
                  </span>
                ))}
                {!functionsIn(conn.code).length && <span className="chip danger">缺少 buildRequest</span>}
              </div>

              <div className="resource-foot">
                <span>{conn.usedBy?.length ? `被 ${conn.usedBy.length} 个接口使用` : '尚未绑定接口'}</span>
                <span className="faint" style={{ marginLeft: 'auto' }}>
                  更新于 <RelativeTime value={conn.updatedAt} />
                </span>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}