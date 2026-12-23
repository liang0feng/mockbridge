import React, { useMemo, useState } from 'react';
import {
  App as AntApp,
  Button,
  Drawer,
  Input,
  Select,
  Spin,
} from 'antd';
import {
  DeleteOutlined,
  ReloadOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import {
  CopyButton,
  DataTable,
  EmptyState,
  HttpStatus,
  JsonPreview,
  LoadingBlock,
  MethodBadge,
  PageHeader,
  Panel,
  StatStrip,
} from '../components/index.jsx';

const KIND_LABEL = {
  api: '网关',
  platform: '平台 API',
  mcp: 'MCP',
  agent: 'Agent',
  studio: '会话',
  script: '脚本日志',
  audit: '审计',
};

const KIND_OPTIONS = [
  { value: '', label: '全部类型' },
  { value: 'api', label: '网关' },
  { value: 'platform', label: '平台 API' },
  { value: 'mcp', label: 'MCP' },
  { value: 'agent', label: 'Agent 工具' },
  { value: 'studio', label: '生成会话' },
  { value: 'script', label: '脚本日志' },
  { value: 'audit', label: '审计日志' },
];

const STATUS_OPTIONS = [
  { value: '', label: '全部状态' },
  { value: 'ok', label: '成功（<400）' },
  { value: 'error', label: '失败（≥400）' },
];

const EMPTY = { traceId: '', kind: '', status: '', path: '' };

export default function Logs() {
  const { message, modal } = AntApp.useApp();
  const [filters, setFilters] = useState(EMPTY);
  const [query, setQuery] = useState({ ...EMPTY, limit: 150 });
  const [selected, setSelected] = useState(null);
  const [trace, setTrace] = useState(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value !== '' && value !== undefined && value !== null) params.set(key, String(value));
    }
    return params.toString();
  }, [query]);

  const logs = useApi(() => api.get(`/platform/v1/logs?${queryString}`), [queryString]);
  const stats = useApi(() => api.get('/platform/v1/logs/stats'), []);

  const openLog = async (row) => {
    setDrawerOpen(true);
    setDetailLoading(true);
    setSelected(null);
    setTrace(null);
    try {
      const [log, traceData] = await Promise.all([
        api.get(`/platform/v1/logs/${row.id}`),
        row.traceId
          ? api.get(`/platform/v1/traces/${encodeURIComponent(row.traceId)}`).catch(() => null)
          : Promise.resolve(null),
      ]);
      setSelected(log);
      setTrace(traceData);
    } catch (err) {
      message.error(err.message);
    } finally {
      setDetailLoading(false);
    }
  };

  const clearLogs = () => {
    modal.confirm({
      title: '清空全部调用日志？',
      content: '日志会从磁盘删除，无法恢复；资源本身不受影响。',
      okText: '清空',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del('/platform/v1/logs');
        message.success('日志已清空');
        logs.reload(true).catch(() => {});
        stats.reload(true).catch(() => {});
      },
    });
  };

  const columns = [
    {
      title: '时间',
      dataIndex: 'at',
      width: 128,
      render: (value) => (
        <span className="small muted" title={formatTime(value)}>
          {dayjs(value).format('MM-DD HH:mm:ss')}
        </span>
      ),
    },
    {
      title: 'traceId',
      dataIndex: 'traceId',
      width: 150,
      render: (value) =>
        value ? (
          <span className="row" style={{ gap: 2 }} onClick={(e) => e.stopPropagation()}>
            <span className="mono" style={{ fontSize: 10.5 }}>{value.slice(0, 14)}</span>
            <CopyButton text={value} type="icon" />
          </span>
        ) : (
          <span className="faint small">—</span>
        ),
    },
    {
      title: '类型',
      dataIndex: 'kind',
      width: 92,
      render: (kind) => <span className="chip mono">{KIND_LABEL[kind] || kind || '—'}</span>,
    },
    {
      title: '请求',
      key: 'request',
      render: (_, row) => (
        <div className="method-cell">
          {row.method && <MethodBadge method={row.method} />}
          <span className="path" style={{ fontSize: 11.5 }}>{row.path || row.toolName || '—'}</span>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 88,
      render: (status) => (status !== undefined ? <HttpStatus status={status} /> : <span className="faint">—</span>),
    },
    {
      title: '耗时',
      dataIndex: 'duration',
      width: 80,
      render: (value) => (value !== undefined ? <span className="mono small">{value} ms</span> : '—'),
    },
    {
      title: '主体 / 说明',
      key: 'note',
      width: 210,
      render: (_, row) => (
        <div>
          <div className="small" style={{ color: 'var(--muted)' }}>
            {row.apiName || row.toolName || row.skillName || row.subject || '—'}
          </div>
          {(row.note || row.authError) && (
            <div className="cell-sub" style={{ color: 'var(--err)', maxWidth: 210 }}>
              {row.note || row.authError}
            </div>
          )}
        </div>
      ),
    },
  ];

  const traceLogs = trace?.logs || [];

  return (
    <div className="page">
      <PageHeader
        title="调用日志"
        description="所有网关、平台 API、MCP 工具、Agent 工具与会话执行共享 traceId；请求与响应参数持久化保存，已脱敏和截断。"
        actions={
          <>
            <Button icon={<ReloadOutlined />} onClick={() => { logs.reload(true); stats.reload(true); }}>
              刷新
            </Button>
            <Button danger icon={<DeleteOutlined />} onClick={clearLogs}>
              清空
            </Button>
          </>
        }
      />

      <StatStrip
        items={[
          { label: '日志总量', value: stats.data?.total ?? '—', foot: `保留最近 1000 条` },
          { label: '24 小时调用', value: stats.data?.last24h ?? '—', foot: `trace ${stats.data?.traceCount ?? 0} 个` },
          { label: '24 小时错误', value: stats.data?.errors24h ?? '—', foot: `累计错误 ${stats.data?.errors ?? 0}` },
          {
            label: '类型分布',
            value: Object.keys(stats.data?.byKind || {}).length,
            foot: Object.entries(stats.data?.byKind || {}).map(([k, v]) => `${KIND_LABEL[k] || k} ${v}`).join(' · ') || '暂无',
          },
        ]}
      />

      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-body" style={{ padding: '13px 16px' }}>
          <div className="row-between">
            <div className="toolbar">
              <Input
                allowClear
                prefix={<SearchOutlined style={{ color: 'var(--ink-400)' }} />}
                placeholder="traceId"
                style={{ width: 240 }}
                value={filters.traceId}
                onChange={(e) => setFilters((f) => ({ ...f, traceId: e.target.value }))}
                onPressEnter={() => setQuery({ ...filters, limit: 150 })}
              />
              <Select
                style={{ width: 140 }}
                value={filters.kind}
                options={KIND_OPTIONS}
                onChange={(value) => setFilters((f) => ({ ...f, kind: value || '' }))}
              />
              <Select
                style={{ width: 150 }}
                value={filters.status}
                options={STATUS_OPTIONS}
                onChange={(value) => setFilters((f) => ({ ...f, status: value || '' }))}
              />
              <Input
                allowClear
                placeholder="路径包含"
                style={{ width: 190 }}
                value={filters.path}
                onChange={(e) => setFilters((f) => ({ ...f, path: e.target.value }))}
                onPressEnter={() => setQuery({ ...filters, limit: 150 })}
              />
              <Button type="primary" onClick={() => setQuery({ ...filters, limit: 150 })}>
                查询
              </Button>
              <Button
                onClick={() => {
                  setFilters(EMPTY);
                  setQuery({ ...EMPTY, limit: 150 });
                }}
              >
                重置
              </Button>
            </div>
            <span className="hint">响应头 <code>x-trace-id</code> 可直接定位链路</span>
          </div>
        </div>
      </div>

      <div className="panel">
        {logs.loading ? (
          <LoadingBlock text="加载调用日志…" />
        ) : logs.error ? (
          <EmptyState title="加载失败" desc={logs.error} action={<Button onClick={() => logs.reload()}>重试</Button>} />
        ) : !logs.data?.length ? (
          <EmptyState
            title="没有匹配的调用日志"
            desc="发起一次网关、平台 API 或 MCP 调用后，这里会出现完整记录。"
          />
        ) : (
          <DataTable
            dataSource={logs.data}
            columns={columns}
            rowKey="id"
            size="middle"
            onRow={(row) => ({
              onClick: () => openLog(row),
              className: 'clickable-row',
            })}
          />
        )}
      </div>

      <Drawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        width={880}
        title={
          <span className="row" style={{ gap: 10 }}>
            调用详情
            {selected?.traceId && (
              <span className="mono small" style={{ color: 'var(--muted)' }}>
                {selected.traceId}
              </span>
            )}
          </span>
        }
        destroyOnHidden
      >
        {detailLoading ? (
          <div style={{ padding: 60, textAlign: 'center' }}>
            <Spin />
          </div>
        ) : selected ? (
          <div className="stack" style={{ gap: 16 }}>
            <div className="row" style={{ flexWrap: 'wrap' }}>
              <span className="chip mono">{KIND_LABEL[selected.kind] || selected.kind || '—'}</span>
              <HttpStatus status={selected.status} />
              <span className="mono small">{selected.duration} ms</span>
              {selected.subject && <span className="chip">{selected.subject}</span>}
              <span className="faint small">{formatTime(selected.at)}</span>
              {selected.traceId && <CopyButton text={selected.traceId} label="复制 traceId" />}
            </div>

            {(selected.note || selected.authError) && (
              <div className="callout" style={{ color: 'var(--err)' }}>
                {selected.note || selected.authError}
              </div>
            )}

            {selected.message && (
              <div>
                <div className="section-label">业务日志</div>
                <pre className="json-preview">{selected.message}</pre>
              </div>
            )}

            {traceLogs.length > 1 && (
              <div>
                <div className="section-label">完整链路（{traceLogs.length} 条）</div>
                <div className="trace-timeline">
                  {traceLogs.map((log) => (
                    <button
                      type="button"
                      key={log.id}
                      className={`trace-item ${selected.id === log.id ? 'active' : ''}`}
                      onClick={() => setSelected(log)}
                    >
                      <span className={`status-dot ${Number(log.status) >= 400 ? 'err' : 'ok'}`} />
                      <span className="mono" style={{ fontSize: 10.5 }}>{dayjs(log.at).format('HH:mm:ss.SSS')}</span>
                      <span className="chip mono">{KIND_LABEL[log.kind] || log.kind}</span>
                      <span className="trace-path">{log.toolName || `${log.method || ''} ${log.path || ''}`}</span>
                      <span className="mono small">{log.status}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="grid-2" style={{ alignItems: 'start' }}>
              <div>
                <div className="section-label">请求</div>
                <JsonPreview value={selected.request} empty="无请求参数" />
              </div>
              <div>
                <div className="section-label">响应</div>
                <JsonPreview value={selected.response} empty="无响应记录" />
              </div>
            </div>

            {selected.upstreamLogs && (
              <div>
                <div className="section-label">上游 / 脚本日志</div>
                <JsonPreview value={selected.upstreamLogs} />
              </div>
            )}
            {selected.data !== undefined && (
              <div>
                <div className="section-label">结构化数据</div>
                <JsonPreview value={selected.data} />
              </div>
            )}
          </div>
        ) : (
          <EmptyState title="日志不存在" desc="可能已被清理，请刷新列表。" />
        )}
      </Drawer>
    </div>
  );
}
