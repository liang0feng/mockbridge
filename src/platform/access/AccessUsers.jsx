import React, { useEffect, useState } from 'react';
import { App as AntApp, Button, Form, Input, Modal, Select, Switch } from 'antd';
import { EditOutlined, ReloadOutlined, SearchOutlined } from '@ant-design/icons';
import { api, formatTime } from '../../api.js';
import { useApi } from '../../hooks.js';
import { DataTable, EmptyState, LoadingBlock, PageHeader, RelativeTime } from '../../components/index.jsx';

export default function AccessUsers() {
  const { message } = AntApp.useApp();
  const users = useApi(() => api.get('/platform/v1/users'), []);
  const roles = useApi(() => api.get('/platform/v1/roles'), []);
  const [keyword, setKeyword] = useState('');
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  useEffect(() => {
    if (!editing) return;
    form.setFieldsValue({
      status: editing.status !== 'disabled',
      roleIds: editing.roleIds || [],
    });
  }, [editing, form]);

  const save = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      await api.patch(`/platform/v1/users/${editing.id}`, {
        status: values.status ? 'active' : 'disabled',
        roleIds: values.roleIds,
      });
      message.success('用户已更新');
      setEditing(null);
      users.reload(true);
    } catch (err) {
      message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const rows = (users.data || []).filter((user) => {
    const q = keyword.trim().toLowerCase();
    if (!q) return true;
    return [user.displayName, user.username, user.phone, user.email]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase().includes(q));
  });

  const columns = [
    {
      title: '用户',
      key: 'user',
      render: (_, user) => (
        <div>
          <div className="cell-title">{user.displayName || user.username || user.subject}</div>
          <div className="cell-sub">{user.username || user.subject}</div>
        </div>
      ),
    },
    { title: '手机号', dataIndex: 'phone', width: 150, render: (value) => <span className="mono small">{value || '—'}</span> },
    {
      title: '角色',
      dataIndex: 'roles',
      render: (items = []) => (
        <div className="row" style={{ flexWrap: 'wrap' }}>
          {items.map((role) => <span className="chip" key={role.id}>{role.name}</span>)}
          {!items.length && <span className="faint small">未分配</span>}
        </div>
      ),
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 100,
      render: (value) => (
        <span className={value === 'disabled' ? 'chip' : 'chip ok'}>
          {value === 'disabled' ? '停用' : '启用'}
        </span>
      ),
    },
    {
      title: '最后登录',
      dataIndex: 'lastLoginAt',
      width: 130,
      render: (value) => <span className="small muted" title={formatTime(value)}><RelativeTime value={value} /></span>,
    },
    {
      title: '',
      key: 'actions',
      width: 60,
      render: (_, user) => (
        <Button size="small" type="text" icon={<EditOutlined />} onClick={() => setEditing(user)} />
      ),
    },
  ];

  return (
    <div className="page">
      <PageHeader
        title="用户管理"
        description="用户由灵基 OAuth userinfo 自动创建与同步；手机号、用户名和显示名以 OAuth 返回为准。"
        actions={<Button icon={<ReloadOutlined />} onClick={() => users.reload(true)}>刷新</Button>}
      />
      <div className="panel" style={{ marginBottom: 16 }}>
        <div className="panel-body" style={{ padding: 14 }}>
          <Input
            allowClear
            prefix={<SearchOutlined />}
            placeholder="搜索姓名、用户名、手机号、邮箱"
            style={{ maxWidth: 360 }}
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
        </div>
      </div>
      <div className="panel">
        {users.loading ? <LoadingBlock /> : users.error ? (
          <EmptyState title="加载失败" desc={users.error} action={<Button onClick={() => users.reload()}>重试</Button>} />
        ) : (
          <DataTable dataSource={rows} columns={columns} rowKey="id" />
        )}
      </div>

      <Modal
        title={`编辑用户 · ${editing?.displayName || ''}`}
        open={Boolean(editing)}
        onCancel={() => setEditing(null)}
        onOk={save}
        confirmLoading={saving}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" requiredMark={false}>
          <Form.Item label="手机号">
            <Input value={editing?.phone || '未同步'} disabled />
          </Form.Item>
          <Form.Item label="用户名">
            <Input value={editing?.username || editing?.subject || ''} disabled />
          </Form.Item>
          <Form.Item name="roleIds" label="角色" rules={[{ required: true, message: '请选择至少一个角色' }]}>
            <Select
              mode="multiple"
              options={(roles.data || []).filter((role) => role.status !== 'disabled').map((role) => ({
                value: role.id,
                label: role.name,
              }))}
            />
          </Form.Item>
          <Form.Item name="status" label="启用" valuePropName="checked">
            <Switch />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
