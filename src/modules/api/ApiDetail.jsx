import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Alert, App as AntApp, Button, Empty, Segmented, Select } from 'antd';
import { EditOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { api, formatTime } from '../../api.js';
import { useApi } from '../../hooks.js';
import { PUBLIC_BASE_URL } from '../../base-path.js';
import {
  BasicInfoCollapse,
  CopyBlock,
  EmptyState,
  FormGrid,
  HttpStatus,
  JsonPreview,
  LoadingBlock,
  PageHeader,
  Panel,
} from '../../components/index.jsx';
import { buildCurl } from './curl.js';

export default function ApiDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { message } = AntApp.useApp();
  const apiState = useApi(() => api.get(`/platform/v1/apis/${id}`), [id]);
  const examplesState = useApi(() => api.get(`/platform/v1/apis/${id}/examples`), [id]);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const [selectedId, setSelectedId] = useState(null);
  const [shell, setShell] = useState('bash');
  const [running, setRunning] = useState(false);

  const examples = examplesState.data || [];
  const selected = useMemo(
    () => examples.find((item) => item.id === selectedId) || examples.find((item) => item.isDefault) || examples[0],
    [examples, selectedId]
  );
  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;
  const curl = apiState.data && selected
    ? buildCurl({
        api: apiState.data,
        baseUrl,
        request: selected.request,
        shell,
      })
    : '';

  const runExample = async () => {
    if (!selected) return;
    setRunning(true);
    try {
      const result = await api.post(`/platform/v1/apis/${id}/examples/${selected.id}/run`);
      message.success(`执行完成：HTTP ${result.result.status}`);
      await examplesState.reload(true).catch(() => {});
    } catch (err) {
      message.error(err.message);
    } finally {
      setRunning(false);
    }
  };

  if (apiState.loading || examplesState.loading) return <div className="page"><LoadingBlock /></div>;
  if (apiState.error) {
    return (
      <div className="page">
        <PageHeader backTo="/apis" title="接口详情" />
        <EmptyState title="无法加载接口" desc={apiState.error} />
      </div>
    );
  }

  const current = apiState.data;

  return (
    <div className="page">
      <PageHeader
        backTo="/apis"
        backLabel="返回 API 列表"
        title={current.name}
        description={current.description || '接口详情、测试用例与 curl 调用示例'}
        actions={
          <>
            <Button icon={<EditOutlined />} onClick={() => navigate(`/apis/${id}`)}>编辑接口</Button>
            <Button type="primary" icon={<PlayCircleOutlined />} disabled={!selected} loading={running} onClick={runExample}>
              重新执行
            </Button>
          </>
        }
      />

      <BasicInfoCollapse
        summary={`${current.method} ${current.path}`}
        meta={current.description}
        tags={[
          { key: 'type', label: current.type },
          { key: 'status', label: current.enabled === false ? '已停用' : '运行中' },
          { key: 'auth', label: current.authPlugin || '公开访问' },
        ]}
      >
        <FormGrid columns={4}>
          <div className="detail-field">
            <span>请求方法</span>
            <strong>{current.method}</strong>
          </div>
          <div className="detail-field">
            <span>接口路径</span>
            <strong>{`${baseUrl}/gw${current.path}`}</strong>
          </div>
          <div className="detail-field">
            <span>接口类型</span>
            <strong>{current.type}</strong>
          </div>
          <div className="detail-field">
            <span>运行状态</span>
            <strong>{current.enabled === false ? '已停用' : '运行中'}</strong>
          </div>
          <div className="detail-field">
            <span>入站认证</span>
            <strong>{current.authPlugin || '公开访问'}</strong>
          </div>
          <div className="detail-field">
            <span>标签</span>
            <strong>{current.tags?.length ? current.tags.join('、') : '—'}</strong>
          </div>
          <div className="detail-field">
            <span>创建时间</span>
            <strong>{current.createdAt ? formatTime(current.createdAt) : '—'}</strong>
          </div>
          <div className="detail-field">
            <span>更新时间</span>
            <strong>{current.updatedAt ? formatTime(current.updatedAt) : '—'}</strong>
          </div>
        </FormGrid>
      </BasicInfoCollapse>

      <div style={{ height: 16 }} />

      <Panel
        title="测试用例"
        extra={
          <Select
            style={{ width: 260 }}
            value={selected?.id}
            placeholder="选择测试用例"
            onChange={setSelectedId}
            options={examples.map((item) => ({
              value: item.id,
              label: `${item.name}${item.isDefault ? ' · 默认' : ''}`,
            }))}
          />
        }
      >
        {!selected ? (
          <Empty description="暂无测试用例。请先进入接口调试页，发送请求后保存为测试用例。" />
        ) : (
          <div className="grid-2" style={{ alignItems: 'start' }}>
            <div>
              <div className="section-label">请求头</div>
              <JsonPreview value={selected.request?.headers} empty="无请求头" />
            </div>
            <div>
              <div className="section-label">请求体</div>
              <JsonPreview value={selected.request?.body} empty="无请求体" />
            </div>
            <div>
              <div className="row" style={{ marginBottom: 8 }}>
                <span className="section-label" style={{ marginBottom: 0 }}>响应</span>
                <HttpStatus status={selected.response?.status} />
                {selected.response?.duration !== undefined && (
                  <span className="faint small">{selected.response.duration}ms</span>
                )}
              </div>
              <div className="section-label">响应头</div>
              <JsonPreview value={selected.response?.headers} empty="无响应头" />
            </div>
            <div>
              <div className="section-label">响应体</div>
              <JsonPreview value={selected.response?.body} empty="无响应体" />
            </div>
          </div>
        )}
        {selected && (
          <div className="hint" style={{ marginTop: 12 }}>
            保存于 {formatTime(selected.updatedAt || selected.createdAt)}
            {selected.response?.traceId ? ` · traceId ${selected.response.traceId}` : ''}
          </div>
        )}
      </Panel>

      <div style={{ height: 16 }} />

      <Panel
        title="curl 命令"
        extra={<Segmented value={shell} onChange={setShell} options={[{ value: 'bash', label: 'Bash' }, { value: 'powershell', label: 'PowerShell' }]} />}
      >
        {curl ? (
          <>
            <Alert
              type="info"
              showIcon
              style={{ marginBottom: 12 }}
              message="敏感请求头使用占位符，请替换后再执行。"
            />
            <CopyBlock code={curl} label={shell === 'powershell' ? 'powershell' : 'bash'} />
          </>
        ) : (
          <Empty description="保存测试用例后生成 curl" />
        )}
      </Panel>
    </div>
  );
}
