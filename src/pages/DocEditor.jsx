import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  App as AntApp,
  Button,
  Collapse,
  Drawer,
  Dropdown,
  Form,
  Input,
  Modal,
  Select,
  Tag,
  Upload,
} from 'antd';
import {
  DeleteOutlined,
  DownloadOutlined,
  EyeOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  HistoryOutlined,
  LinkOutlined,
  MoreOutlined,
  RocketOutlined,
  SaveOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import { appPath } from '../base-path.js';
import {
  CopyButton,
  DataTable,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
} from '../components/index.jsx';
import { MarkdownEditor, MarkdownPreview } from '../components/Markdown.jsx';
import DocPreview from '../modules/document/DocPreview.jsx';
import JsonEditor from '../components/JsonEditor.jsx';

const DEFAULT_CONTENT = `# 新文档

从这里开始写。支持表格、代码块与 Mermaid 流程图：

\`\`\`mermaid
flowchart LR
  A[请求] --> B{认证}
  B -->|通过| C[业务处理]
  B -->|拒绝| D[401]
\`\`\`
`;

export default function DocEditor() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const initialFolderId = searchParams.get('folderId') || null;
  const isNew = !id;
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();

  const state = useApi(() => (isNew ? Promise.resolve(null) : api.get(`/platform/v1/docs/${id}`)), [id]);
  const tagState = useApi(() => api.get('/platform/v1/doc-tags'), []);
  const [content, setContent] = useState(DEFAULT_CONTENT);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [doc, setDoc] = useState(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [versions, setVersions] = useState([]);
  const [versionLoading, setVersionLoading] = useState(false);
  const [basicOpen, setBasicOpen] = useState(false);

  const loadedRef = useRef(null);
  const title = Form.useWatch('title', form);
  const slugValue = Form.useWatch('slug', form);
  const summaryValue = Form.useWatch('summary', form);
  const tagIds = Form.useWatch('tagIds', form) || [];
  const tagMap = new Map((tagState.data || []).map((tag) => [tag.id, tag]));
  const basicSummary =
    summaryValue?.trim() || (!basicOpen ? doc?.summary?.trim() : '') || '未填写摘要';
  const basicTitle =
    title?.trim() || (!basicOpen ? doc?.title : '') || '未命名文档';
  const basicSlug = slugValue || (!basicOpen ? doc?.slug : '') || '';
  const basicTagIds = basicOpen ? tagIds : tagIds.length ? tagIds : doc?.tagIds || [];

  useEffect(() => {
    if (!isNew) return;
    form.setFieldsValue({ title: '', slug: '', summary: '', tagIds: [] });
  }, [isNew, form]);

  useEffect(() => {
    const data = state.data;
    if (!data || loadedRef.current === data.id) return;
    loadedRef.current = data.id;
    setDoc(data);
    form.setFieldsValue({
      title: data.title,
      slug: data.slug,
      summary: data.summary,
      tagIds: data.tagIds || [],
    });
    setContent(data.content || '');
  }, [state.data, form]);

  const loadVersions = async () => {
    if (isNew) return;
    setVersionLoading(true);
    try {
      setVersions(await api.get(`/platform/v1/docs/${id}/versions`));
    } catch (err) {
      message.error(err.message);
    } finally {
      setVersionLoading(false);
    }
  };

  const openVersions = async () => {
    setVersionsOpen(true);
    await loadVersions();
  };

  const persist = async (silent = false) => {
    try {
      const values = await form.validateFields();
      const editable = isNew || doc?.editMode !== 'preview-only';
      if (editable && !content.trim()) throw new Error('文档正文不能为空');
      const payload = {
        title: values.title,
        slug: values.slug || undefined,
        summary: values.summary || '',
        tagIds: values.tagIds || [],
        ...(editable ? { content } : {}),
        ...(isNew ? { folderId: initialFolderId } : {}),
      };
      if (isNew) {
        const created = await api.post('/platform/v1/docs', payload);
        if (!silent) message.success('文档已创建');
        navigate(`/docs/${created.id}`, { replace: true });
        return created;
      }
      const updated = await api.put(`/platform/v1/docs/${id}`, payload);
      if (!silent) message.success('已保存');
      setDoc(updated);
      state.reload(true).catch(() => {});
      loadVersions().catch(() => {});
      return updated;
    } catch (err) {
      if (err?.errorFields) {
        message.warning('请先填写标题');
        return null;
      }
      message.error(err.message);
      return null;
    }
  };

  const save = async () => {
    setSaving(true);
    await persist();
    setSaving(false);
  };

  const publish = async () => {
    setSaving(true);
    const saved = await persist(true);
    if (saved) {
      try {
        await api.post(`/platform/v1/docs/${saved.id}/publish`);
        message.success('文档已上线');
        state.reload(true).catch(() => {});
        setDoc((prev) => ({ ...(prev || saved), status: 'published', publishedAt: new Date().toISOString() }));
      } catch (err) {
        message.error(err.message);
      }
    }
    setSaving(false);
  };

  const unpublish = async () => {
    try {
      await api.post(`/platform/v1/docs/${id}/unpublish`);
      message.success('已下线');
      state.reload(true).catch(() => {});
      setDoc((prev) => (prev ? { ...prev, status: 'draft', publishedAt: null } : prev));
    } catch (err) {
      message.error(err.message);
    }
  };

  const remove = () => {
    modal.confirm({
      title: '删除这篇文档？',
      content: '公开链接会立即失效，操作不可恢复。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/docs/${id}`);
        message.success('已删除');
        navigate('/docs');
      },
    });
  };

  const restoreVersion = (version) => {
    modal.confirm({
      title: `恢复历史版本 v${version.versionNo}？`,
      content: '恢复会创建一个新版本，不会删除历史记录。',
      okText: '恢复',
      onOk: async () => {
        const restored = await api.post(`/platform/v1/docs/${id}/versions/${version.id}/restore`);
        setDoc(restored);
        setContent(restored.content || content);
        form.setFieldsValue({
          title: restored.title,
          slug: restored.slug,
          summary: restored.summary,
          tagIds: restored.tagIds || [],
        });
        message.success(`已恢复 v${version.versionNo}`);
        await loadVersions();
        state.reload(true).catch(() => {});
      },
    });
  };

  const clearVersion = (version) => {
    modal.confirm({
      title: `清除历史版本 v${version.versionNo}？`,
      content: '清理后文件不可恢复；当前版本不可清除。',
      okText: '清除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/docs/${id}/versions/${version.id}`);
        message.success('历史版本已清除');
        await loadVersions();
      },
    });
  };

  const downloadVersion = async (version) => {
    try {
      const blob = await api.blob(`/platform/v1/docs/${id}/versions/${version.id}/download`);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = version.fileName || `version-${version.versionNo}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      message.error(err.message);
    }
  };

  const uploadVersion = async (file) => {
    try {
      const form = new FormData();
      form.append('file', file);
      await api.upload(`/platform/v1/docs/${id}/versions/upload`, form);
      message.success('新版本已上传');
      await state.reload(true).catch(() => {});
      await loadVersions();
    } catch (err) {
      message.error(err.message);
    }
    return false;
  };

  if (!isNew && state.loading) {
    return (
      <div className="page">
        <LoadingBlock text="正在加载文档…" />
      </div>
    );
  }

  if (!isNew && state.error) {
    return (
      <div className="page">
        <PageHeader backTo="/docs" backLabel="返回文档中心" title="文档不存在" />
        <EmptyState title="无法加载文档" desc={state.error} action={<Button onClick={() => navigate('/docs')}>返回列表</Button>} />
      </div>
    );
  }

  const status = doc?.status || 'draft';
  const publicUrl = doc ? `${window.location.origin}${appPath(`/p/${doc.slug}`)}` : '';
  const openPreview = (fullscreen = false) => {
    setPreviewFullscreen(fullscreen);
    setPreviewOpen(true);
  };

  return (
    <div className="page">
      <PageHeader
        backTo="/docs"
        backLabel="返回文档中心"
        title={isNew ? '新建文档' : title || '文档编辑'}
        description={
          isNew
            ? '文档默认保存为草稿，确认内容后点击上线。'
            : `最近更新 ${formatTime(doc?.updatedAt)} · 支持 Mermaid 流程图，编辑区工具栏可一键插入。`
        }
        actions={
          <>
            <span className={`chip ${status === 'published' ? 'ok' : ''}`}>
              <span className={`status-dot ${status === 'published' ? 'ok' : 'warn'}`} />
              {status === 'published' ? '已上线' : '草稿'}
            </span>
            <Button icon={<EyeOutlined />} onClick={() => openPreview(false)}>
              预览
            </Button>
            <Button icon={<FullscreenOutlined />} onClick={() => openPreview(true)}>
              全屏预览
            </Button>
            {!isNew && (
              <Button icon={<HistoryOutlined />} onClick={openVersions}>
                版本
              </Button>
            )}
            {!isNew && (
              <Upload
                accept=".md,.txt,.json,.yaml,.yml,.xml,.ini,.conf,.config,.properties,.csv,.pdf,.docx,.pptx,.html,.htm"
                showUploadList={false}
                beforeUpload={uploadVersion}
              >
                <Button icon={<UploadOutlined />}>上传新版本</Button>
              </Upload>
            )}
            <Button icon={<SaveOutlined />} loading={saving} onClick={save}>
              保存
            </Button>
            {status === 'published' ? (
              <Button onClick={unpublish}>下线</Button>
            ) : (
              <Button type="primary" icon={<RocketOutlined />} loading={saving} onClick={publish}>
                上线
              </Button>
            )}
            {!isNew && (
              <Dropdown
                trigger={['click']}
                menu={{
                  items: [
                    {
                      key: 'open',
                      icon: <LinkOutlined />,
                      label: '打开公开页',
                      disabled: status !== 'published',
                    },
                    { type: 'divider' },
                    { key: 'delete', icon: <DeleteOutlined />, label: '删除文档', danger: true },
                  ],
                  onClick: ({ key }) => {
                    if (key === 'open') window.open(publicUrl, '_blank');
                    if (key === 'delete') remove();
                  },
                }}
              >
                <Button icon={<MoreOutlined />} />
              </Dropdown>
            )}
          </>
        }
      />

      <Form form={form} layout="vertical" requiredMark={false}>
        <Collapse
          className="doc-basic-collapse"
          activeKey={basicOpen ? ['basic'] : []}
          onChange={(keys) => setBasicOpen(keys.includes('basic'))}
          items={[
            {
              key: 'basic',
              forceRender: true,
              label: (
                <div className="doc-basic-head">
                  <span className="doc-basic-kicker">基本信息</span>
                  <span className="doc-basic-summary">{basicSummary}</span>
                  <span className="doc-basic-meta">
                    {basicTitle}
                    {basicSlug ? ` · /p/${basicSlug}` : ''}
                  </span>
                  {basicTagIds.length > 0 && (
                    <span className="doc-basic-tags">
                      {basicTagIds.slice(0, 3).map((tagId) => {
                        const tag = tagMap.get(tagId);
                        return tag ? (
                          <Tag key={tagId} color={tag.color} bordered={false}>
                            {tag.name}
                          </Tag>
                        ) : null;
                      })}
                      {basicTagIds.length > 3 && <span className="faint small">+{basicTagIds.length - 3}</span>}
                    </span>
                  )}
                </div>
              ),
              children: (
                <>
                  <div className="doc-basic-grid">
                    <Form.Item name="title" label="标题" rules={[{ required: true, message: '请输入标题' }]}>
                      <Input placeholder="例如：快速开始" maxLength={80} />
                    </Form.Item>
                    <Form.Item
                      name="slug"
                      label="公开路径"
                      rules={[{ pattern: /^[a-z0-9-_]{1,60}$/, message: '仅小写字母、数字、- 和 _' }]}
                      extra={<span className="hint">公开地址：/p/{slugValue || '自动生成'}</span>}
                    >
                      <Input addonBefore="/p/" placeholder="quick-start" className="mono" />
                    </Form.Item>
                  </div>
                  <div className="doc-basic-grid">
                    <Form.Item name="summary" label="摘要" style={{ marginBottom: 0 }}>
                      <Input placeholder="一句话说明这篇文档解决什么问题" maxLength={200} />
                    </Form.Item>
                    <Form.Item name="tagIds" label="标签" style={{ marginBottom: 0 }}>
                      <Select
                        mode="multiple"
                        allowClear
                        placeholder="选择标签"
                        options={(tagState.data || []).map((tag) => ({
                          value: tag.id,
                          label: tag.name,
                        }))}
                      />
                    </Form.Item>
                  </div>
                </>
              ),
            },
          ]}
        />
      </Form>

      {!isNew && status === 'published' && (
        <div className="panel" style={{ marginBottom: 16 }}>
          <div className="panel-body" style={{ padding: '12px 16px' }}>
            <div className="row-between">
              <span className="row">
                <span className="faint small">公开链接</span>
                <span className="mono small">{publicUrl}</span>
              </span>
              <div className="row">
                <CopyButton text={publicUrl} label="复制链接" />
                <Button size="small" href={publicUrl} target="_blank" icon={<LinkOutlined />}>
                  打开
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="panel">
        <div className="panel-head">
          <div className="panel-title">
            正文
            <span className="panel-sub">
              {String(doc?.format || 'md').toUpperCase()} · {doc?.editMode === 'preview-only' ? '只读预览' : '在线编辑'}
            </span>
          </div>
          <span className="hint">保存不会改变上线状态</span>
        </div>
        <div className="panel-body" style={{ padding: 14 }}>
          <div
            key={`${doc?.id || 'new'}-${doc?.currentVersionId || doc?.updatedAt || 'new'}`}
            className="doc-editor-shell"
          >
            {doc && doc.editMode === 'preview-only' ? (
              <DocPreview doc={doc} height="calc(100vh - 430px)" />
            ) : (doc?.format || 'md') === 'md' ? (
              <MarkdownEditor value={content} onChange={setContent} height="calc(100vh - 430px)" />
            ) : (
              <JsonEditor
                value={content}
                onChange={setContent}
                language={(doc?.format || 'md') === 'json' ? 'json' : 'plaintext'}
                height={540}
                filename={`document.${doc?.format || 'txt'}`}
              />
            )}
          </div>
        </div>
      </div>

      <Modal
        wrapClassName={`doc-preview-modal ${previewFullscreen ? 'is-fullscreen' : ''}`}
        open={previewOpen}
        onCancel={() => {
          setPreviewOpen(false);
          setPreviewFullscreen(false);
        }}
        footer={null}
        width={previewFullscreen ? '100vw' : 980}
        centered={!previewFullscreen}
        title={
          <div className="doc-preview-title">
            <span>{title || '文档预览'}</span>
            <Button
              size="small"
              type="text"
              icon={previewFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              onClick={(event) => {
                event.stopPropagation();
                setPreviewFullscreen((value) => !value);
              }}
            >
              {previewFullscreen ? '退出全屏' : '全屏'}
            </Button>
          </div>
        }
        styles={{
          body: {
            maxHeight: previewFullscreen ? 'none' : '72vh',
            overflow: 'auto',
            paddingRight: previewFullscreen ? 20 : 8,
          },
        }}
      >
        {doc?.editMode === 'preview-only' && !isNew ? (
          <DocPreview
            doc={doc}
            height={previewFullscreen ? '100%' : 620}
          />
        ) : (doc?.format || 'md') === 'md' ? (
          <MarkdownPreview content={content} />
        ) : (
          <pre className="json-preview" style={{ whiteSpace: 'pre-wrap' }}>{content}</pre>
        )}
      </Modal>

      <Drawer
        title="历史版本"
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        width={760}
      >
        <DataTable
          dataSource={versions}
          loading={versionLoading}
          rowKey="id"
          size="small"
          columns={[
            {
              title: '版本',
              dataIndex: 'versionNo',
              width: 100,
              render: (value, row) => (
                <span className="row" style={{ gap: 6 }}>
                  <span className="mono">v{value}</span>
                  {doc?.currentVersionId === row.id && <span className="chip ok">当前</span>}
                </span>
              ),
            },
            { title: '操作', dataIndex: 'action', width: 90 },
            {
              title: '文件',
              dataIndex: 'fileName',
              ellipsis: true,
              render: (value, row) => value || (row.action === 'delete' ? '删除记录' : '—'),
            },
            {
              title: '时间',
              dataIndex: 'createdAt',
              width: 168,
              render: (value) => <span className="small muted">{formatTime(value)}</span>,
            },
            {
              title: '',
              key: 'actions',
              width: 190,
              render: (_, row) => (
                <div className="row" style={{ gap: 4 }}>
                  <Button size="small" icon={<DownloadOutlined />} disabled={!row.storageKey} onClick={() => downloadVersion(row)} />
                  <Button
                    size="small"
                    disabled={doc?.currentVersionId === row.id || row.action === 'delete'}
                    onClick={() => restoreVersion(row)}
                  >
                    恢复
                  </Button>
                  <Button
                    size="small"
                    danger
                    disabled={doc?.currentVersionId === row.id}
                    onClick={() => clearVersion(row)}
                  >
                    清除
                  </Button>
                </div>
              ),
            },
          ]}
        />
      </Drawer>
    </div>
  );
}
