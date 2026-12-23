import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App as AntApp, Button, Dropdown, Input, Segmented, Tooltip } from 'antd';
import { CopyOutlined, DeleteOutlined, EditOutlined, EyeOutlined, MoreOutlined, SearchOutlined } from '@ant-design/icons';
import { api } from '../api.js';
import { useApi } from '../hooks.js';
import {
  AddButton,
  DataTable,
  EmptyState,
  LoadingBlock,
  MethodBadge,
  PageHeader,
  RelativeTime,
} from '../components/index.jsx';

export default function ApiList() {
  const navigate = useNavigate();
  const { modal, message } = AntApp.useApp();
  const [keyword, setKeyword] = useState('');
  const [type, setType] = useState('全部');
  const list = useApi(() => api.get('/platform/v1/apis'), []);

  const rows = useMemo(() => {
    const items = Array.isArray(list.data) ? list.data : [];
    const kw = keyword.trim().toLowerCase();
    return items.filter((item) => {
      if (type === 'Mock' && item.type !== 'mock') return false;
      if (type === '脚本' && item.type !== 'script') return false;
      if (type === '连接器' && item.type !== 'connector') return false;
      if (!kw) return true;
      return (
        item.name.toLowerCase().includes(kw) ||
        item.path.toLowerCase().includes(kw) ||
        (item.description || '').toLowerCase().includes(kw)
      );
    });
  }, [list.data, keyword, type]);

  const removeApi = (record) => {
    modal.confirm({
      title: `删除接口「${record.name}」？`,
      content: '删除后调用地址立即失效，已绑定的 MCP Server 会同步解绑。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        await api.del(`/platform/v1/apis/${record.id}`);
        message.success('接口已删除');
        list.reload(true);
      },
    });
  };

  const duplicate = async (record) => {
    const created = await api.post(`/platform/v1/apis/${record.id}/duplicate`);
    message.success('已创建副本');
    navigate(`/apis/${created.id}`);
  };

  const columns = [
    {
      title: '接口',
      key: 'name',
      render: (_, record) => (
        <div>
          <div className="cell-title">
            {record.name}
            {record.enabled === false && (
              <span className="chip" style={{ marginLeft: 8 }}>
                停用
              </span>
            )}
          </div>
          <div className="cell-sub">{record.description || '未填写描述'}</div>
        </div>
      ),
    },
    {
      title: '调用地址',
      key: 'path',
      width: 280,
      render: (_, record) => (
        <div className="method-cell">
          <MethodBadge method={record.method} />
          <span className="path">
            <span className="prefix">/gw</span>
            {record.path}
          </span>
        </div>
      ),
    },
    {
      title: '数据源',
      key: 'source',
      width: 190,
      render: (_, record) =>
        record.type === 'connector' ? (
          <div>
            <span className="chip">连接器</span>
            <div className="cell-sub" style={{ marginTop: 5 }}>
              {record.connector || '未绑定'}
            </div>
          </div>
        ) : record.type === 'script' ? (
          <div>
            <span className="chip signal">脚本</span>
            <div className="cell-sub" style={{ marginTop: 5 }}>
              {record.scriptMeta?.lines ?? 0} 行 · {(record.scriptMeta?.bytes ?? 0) >= 1024
                ? `${Math.round((record.scriptMeta?.bytes || 0) / 1024)} KB`
                : `${record.scriptMeta?.bytes ?? 0} B`}
            </div>
          </div>
        ) : (
          <div>
            <span className="chip signal">Mock</span>
            <span className="faint small" style={{ marginLeft: 8 }}>
              {record.mockMeta?.records ?? 0} 条
            </span>
          </div>
        ),
    },
    {
      title: '认证',
      key: 'auth',
      width: 150,
      render: (_, record) =>
        record.authPlugin ? (
          <span className="chip">
            <span className="status-dot ok" />
            {record.authPlugin}
          </span>
        ) : (
          <span className="faint small">公开访问</span>
        ),
    },
    {
      title: 'MCP',
      key: 'mcp',
      width: 120,
      render: (_, record) =>
        record.usedInMcp?.length ? (
          <Tooltip title={record.usedInMcp.join('、')}>
            <span className="chip ok">{record.usedInMcp.length} 个 Server</span>
          </Tooltip>
        ) : (
          <span className="faint small">—</span>
        ),
    },
    {
      title: '更新',
      dataIndex: 'updatedAt',
      width: 100,
      render: (v) => (
        <span className="small muted">
          <RelativeTime value={v} />
        </span>
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 52,
      render: (_, record) => (
        <Dropdown
          trigger={['click']}
          menu={{
            items: [
              { key: 'edit', icon: <EditOutlined />, label: '编辑' },
              { key: 'detail', icon: <EyeOutlined />, label: '详情与示例' },
              { key: 'copy', icon: <CopyOutlined />, label: '复制一份' },
              { type: 'divider' },
              { key: 'delete', icon: <DeleteOutlined />, label: '删除', danger: true },
            ],
            onClick: ({ key, domEvent }) => {
              domEvent.stopPropagation();
              if (key === 'edit') navigate(`/apis/${record.id}`);
              if (key === 'detail') navigate(`/apis/${record.id}/detail`);
              if (key === 'copy') duplicate(record);
              if (key === 'delete') removeApi(record);
            },
          }}
        >
          <Button size="small" type="text" icon={<MoreOutlined />} onClick={(e) => e.stopPropagation()} />
        </Dropdown>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="API 管理"
        description="Mock、在线脚本与外部连接器共用同一套 API 管理。按接口选择类型，并独立配置认证、响应与 MCP 工具定义。"
        actions={
          <AddButton onClick={() => navigate('/apis/new')}>新建接口</AddButton>
        }
      />

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-body" style={{ padding: '14px 16px' }}>
          <div className="row-between">
            <div className="toolbar">
              <Input
                allowClear
                prefix={<SearchOutlined style={{ color: 'var(--ink-400)' }} />}
                placeholder="搜索名称、路径或描述"
                style={{ width: 280 }}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              <Segmented value={type} onChange={setType} options={['全部', 'Mock', '脚本', '连接器']} />
            </div>
            <span className="faint small">{rows.length} 个接口</span>
          </div>
        </div>
      </div>

      <div className="panel">
        {list.loading ? (
          <LoadingBlock />
        ) : list.error ? (
          <EmptyState title="加载失败" desc={list.error} action={<Button onClick={() => list.reload()}>重试</Button>} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={list.data?.length ? '没有匹配的接口' : '还没有接口'}
            desc={list.data?.length ? '换个关键词，或切换筛选条件。' : '新建 Mock、脚本或连接器接口，几十秒就能对外提供访问。'}
            action={<AddButton onClick={() => navigate('/apis/new')}>新建接口</AddButton>}
          />
        ) : (
          <DataTable
            dataSource={rows}
            columns={columns}
            rowKey="id"
            onRow={(record) => ({
              onClick: () => navigate(`/apis/${record.id}`),
              className: 'clickable-row',
            })}
          />
        )}
      </div>
    </div>
  );
}
