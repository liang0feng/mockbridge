import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { App as AntApp, Button, Dropdown, Modal, Table } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  LinkOutlined,
  MoreOutlined,
  RocketOutlined,
} from '@ant-design/icons';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import {
  AddButton,
  CopyButton,
  EmptyState,
  LoadingBlock,
  PageHeader,
  RelativeTime,
} from '../components/index.jsx';
import { MarkdownPreview } from '../components/Markdown.jsx';

export default function DocsList() {
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const list = useApi(() => api.get('/platform/v1/docs'), []);
  const [preview, setPreview] = useState(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  const openPreview = async (doc) => {
    setPreviewLoading(true);
    try {
      const full = await api.get(`/platform/v1/docs/${doc.id}`);
      setPreview(full);
    } catch (err) {
      message.error(err.message);
    } finally {
      setPreviewLoading(false);
    }
  };

  const togglePublish = async (doc) => {
    try {
      if (doc.status === 'published') {
        await api.post(`/platform/v1/docs/${doc.id}/unpublish`);
        message.success('已下线');
      } else {
        await api.post(`/platform/v1/docs/${doc.id}/publish`);
        message.success('已上线');
      }
      list.reload(true);
    } catch (err) {
      message.error(err.message);
    }
  };

  const remove = (doc) => {
    modal.confirm({
      title: `删除文档「${doc.title}」？`,
      content: '删除后公开链接会失效，操作不可恢复。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/docs/${doc.id}`);
        message.success('已删除');
        list.reload(true);
      },
    });
  };

  const columns = [
    {
      title: '文档',
      key: 'title',
      render: (_, doc) => (
        <div>
          <div className="cell-title">{doc.title}</div>
          <div className="cell-sub">{doc.summary || doc.excerpt || '未填写摘要'}</div>
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 110,
      render: (status) =>
        status === 'published' ? (
          <span className="chip ok">
            <span className="status-dot ok" />
            已上线
          </span>
        ) : (
          <span className="chip">
            <span className="status-dot warn" />
            草稿
          </span>
        ),
    },
    {
      title: '公开链接',
      dataIndex: 'slug',
      width: 220,
      render: (slug, doc) => (
        <span className="mono" style={{ fontSize: 11.5, color: doc.status === 'published' ? 'var(--muted)' : 'var(--faint)' }}>
          /p/{slug}
        </span>
      ),
    },
    {
      title: '更新',
      dataIndex: 'updatedAt',
      width: 120,
      render: (v) => (
        <span className="small muted">
          <RelativeTime value={v} />
        </span>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 230,
      render: (_, doc) => (
        <div className="row" onClick={(e) => e.stopPropagation()}>
          <Button size="small" icon={<EditOutlined />} onClick={() => navigate(`/docs/${doc.id}`)}>
            编辑
          </Button>
          <Button size="small" icon={<EyeOutlined />} loading={previewLoading} onClick={() => openPreview(doc)}>
            预览
          </Button>
          <Button
            size="small"
            type={doc.status === 'published' ? 'default' : 'primary'}
            icon={<RocketOutlined />}
            onClick={() => togglePublish(doc)}
          >
            {doc.status === 'published' ? '下线' : '上线'}
          </Button>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                { key: 'open', icon: <LinkOutlined />, label: '打开公开页', disabled: doc.status !== 'published' },
                { key: 'delete', icon: <DeleteOutlined />, label: '删除', danger: true },
              ],
              onClick: ({ key }) => {
                if (key === 'open') window.open(`/p/${doc.slug}`, '_blank');
                if (key === 'delete') remove(doc);
              },
            }}
          >
            <Button size="small" type="text" icon={<MoreOutlined />} />
          </Dropdown>
        </div>
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="文档中心"
        description="Markdown 写作，原生支持 Mermaid 流程图与表格。保存为草稿，确认后上线，公开页无需登录即可查看。"
        actions={<AddButton onClick={() => navigate('/docs/new')}>新建文档</AddButton>}
      />

      <div className="panel">
        {list.loading ? (
          <LoadingBlock />
        ) : list.error ? (
          <EmptyState title="加载失败" desc={list.error} action={<Button onClick={() => list.reload()}>重试</Button>} />
        ) : !list.data?.length ? (
          <EmptyState
            title="还没有文档"
            desc="写一篇快速开始，说明接口、认证与 MCP 的接入方式。"
            action={<AddButton onClick={() => navigate('/docs/new')}>新建文档</AddButton>}
          />
        ) : (
          <Table
            dataSource={list.data}
            columns={columns}
            rowKey="id"
            pagination={false}
            onRow={(doc) => ({
              onClick: () => navigate(`/docs/${doc.id}`),
              className: 'clickable-row',
            })}
          />
        )}
      </div>

      <Modal
        open={Boolean(preview)}
        onCancel={() => setPreview(null)}
        footer={null}
        width={980}
        title={preview ? preview.title : '预览'}
        styles={{ body: { maxHeight: '72vh', overflow: 'auto', paddingRight: 8 } }}
      >
        {preview && (
          <>
            <div className="row" style={{ marginBottom: 14 }}>
              <span className={preview.status === 'published' ? 'chip ok' : 'chip'}>
                {preview.status === 'published' ? '已上线' : '草稿'}
              </span>
              <span className="faint small">更新于 {formatTime(preview.updatedAt)}</span>
              {preview.status === 'published' && (
                <CopyButton text={`${window.location.origin}/p/${preview.slug}`} label="复制公开链接" />
              )}
            </div>
            <MarkdownPreview content={preview.content} />
          </>
        )}
      </Modal>
    </div>
  );
}