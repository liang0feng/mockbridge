import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  App as AntApp,
  Button,
  Dropdown,
  Form,
  Input,
  Modal,
} from 'antd';
import {
  DeleteOutlined,
  EyeOutlined,
  LinkOutlined,
  MoreOutlined,
  RocketOutlined,
  SaveOutlined,
} from '@ant-design/icons';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import {
  CopyButton,
  EmptyState,
  LoadingBlock,
  PageHeader,
  Panel,
} from '../components/index.jsx';
import { MarkdownEditor, MarkdownPreview } from '../components/Markdown.jsx';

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
  const isNew = !id;
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const [form] = Form.useForm();

  const state = useApi(() => (isNew ? Promise.resolve(null) : api.get(`/platform/v1/docs/${id}`)), [id]);
  const [content, setContent] = useState(DEFAULT_CONTENT);
  const [saving, setSaving] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [doc, setDoc] = useState(null);

  const loadedRef = useRef(null);
  const title = Form.useWatch('title', form);
  const slugValue = Form.useWatch('slug', form);

  useEffect(() => {
    if (!isNew) return;
    form.setFieldsValue({ title: '', slug: '', summary: '' });
  }, [isNew, form]);

  useEffect(() => {
    const data = state.data;
    if (!data || loadedRef.current === data.id) return;
    loadedRef.current = data.id;
    setDoc(data);
    form.setFieldsValue({ title: data.title, slug: data.slug, summary: data.summary });
    setContent(data.content || '');
  }, [state.data, form]);

  const persist = async (silent = false) => {
    try {
      const values = await form.validateFields();
      if (!content.trim()) throw new Error('文档正文不能为空');
      const payload = {
        title: values.title,
        slug: values.slug || undefined,
        summary: values.summary || '',
        content,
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
  const publicUrl = doc ? `${window.location.origin}/p/${doc.slug}` : '';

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
            <Button icon={<EyeOutlined />} onClick={() => setPreviewOpen(true)}>
              预览
            </Button>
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
        <Panel style={{ marginBottom: 20 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.6fr) minmax(0, 1fr)', gap: 16 }}>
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
          <Form.Item name="summary" label="摘要" style={{ marginBottom: 0 }}>
            <Input placeholder="一句话说明这篇文档解决什么问题" maxLength={200} />
          </Form.Item>
        </Panel>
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
            <span className="panel-sub">Markdown · 支持 Mermaid 流程图与表格</span>
          </div>
          <span className="hint">保存不会改变上线状态</span>
        </div>
        <div className="panel-body" style={{ padding: 14 }}>
          <div key={doc?.id || 'new'} className="doc-editor-shell">
            {(doc || isNew) && (
              <MarkdownEditor value={content} onChange={setContent} height="calc(100vh - 430px)" />
            )}
          </div>
        </div>
      </div>

      <Modal
        open={previewOpen}
        onCancel={() => setPreviewOpen(false)}
        footer={null}
        width={980}
        title={title || '文档预览'}
        styles={{ body: { maxHeight: '72vh', overflow: 'auto', paddingRight: 8 } }}
      >
        <MarkdownPreview content={content} />
      </Modal>
    </div>
  );
}