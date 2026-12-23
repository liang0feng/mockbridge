import React, { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, Checkbox, Form, Input, Modal, Tag } from 'antd';
import { EditOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { api } from '../../api.js';
import { useApi } from '../../hooks.js';
import { AddButton, DataTable, EmptyState, LoadingBlock, PageHeader } from '../../components/index.jsx';

export default function AccessRoles() {
  const { message, modal } = AntApp.useApp();
  const roles = useApi(() => api.get('/platform/v1/roles'), []);
  const permissions = useApi(() => api.get('/platform/v1/permissions'), []);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [form] = Form.useForm();

  const groups = useMemo(() => {
    const map = new Map();
    for (const item of permissions.data || []) {
      if (!map.has(item.group)) map.set(item.group, []);
      map.get(item.group).push(item);
    }
    return [...map.entries()];
  }, [permissions.data]);

  useEffect(() => {
    if (!editing) return;
    form.setFieldsValue({
      name: editing.name,
      key: editing.key,
      description: editing.description,
      permissions: editing.key === 'super-admin' ? (permissions.data || []).map((item) => item.key) : editing.permissions || [],
    });
  }, [editing, form, permissions.data]);

  const openNew = () => setEditing({ id: null, key: '', name: '', description: '', permissions: [] });

  const save = async () => {
    const values = await form.validateFields();
    setSaving(true);
    try {
      if (editing.id) {
        await api.put(`/platform/v1/roles/${editing.id}`, values);
      } else {
        await api.post('/platform/v1/roles', values);
      }
      message.success('角色已保存');
      setEditing(null);
      roles.reload(true);
    } catch (err) {
      message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const remove = (role) => {
    modal.confirm({
      title: `删除角色「${role.name}」？`,
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          await api.del(`/platform/v1/roles/${role.id}`);
          message.success('角色已删除');
          roles.reload(true);
        } catch (err) {
          message.error(err.message);
          throw err;
        }
      },
    });
  };

  return (
    <div className="page">
      <PageHeader
        title="角色权限"
        description="角色由平台内置权限目录组成；超级管理员固定拥有全部权限。"
        actions={
          <>
            <Button icon={<ReloadOutlined />} onClick={() => roles.reload(true)}>刷新</Button>
            <AddButton onClick={openNew}>新建角色</AddButton>
          </>
        }
      />
      <div className="panel">
        {roles.loading ? <LoadingBlock /> : roles.error ? (
          <EmptyState title="加载失败" desc={roles.error} action={<Button onClick={() => roles.reload()}>重试</Button>} />
        ) : (
          <DataTable
            dataSource={roles.data || []}
            rowKey="id"
            columns={[
              {
                title: '角色',
                key: 'name',
                render: (_, role) => (
                  <div>
                    <div className="cell-title">{role.name}{role.system && <span className="chip" style={{ marginLeft: 8 }}>系统</span>}</div>
                    <div className="cell-sub mono">{role.key}</div>
                  </div>
                ),
              },
              { title: '说明', dataIndex: 'description', ellipsis: true },
              {
                title: '权限',
                dataIndex: 'permissionCount',
                width: 100,
                render: (value) => <Tag>{value}</Tag>,
              },
              {
                title: '用户',
                dataIndex: 'userCount',
                width: 90,
                render: (value) => <span className="mono">{value}</span>,
              },
              {
                title: '',
                key: 'actions',
                width: 150,
                render: (_, role) => (
                  <div className="row" style={{ gap: 4 }}>
                    <Button size="small" type="text" icon={<EditOutlined />} disabled={role.key === 'super-admin'} onClick={() => setEditing(role)} />
                    {!role.system && !role.userCount && (
                      <Button size="small" danger type="text" onClick={() => remove(role)}>删除</Button>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

      <Modal
        title={editing?.id ? '编辑角色' : '新建角色'}
        open={Boolean(editing)}
        onCancel={() => setEditing(null)}
        onOk={save}
        confirmLoading={saving}
        width={760}
        destroyOnHidden
      >
        <Form form={form} layout="vertical" requiredMark={false}>
          <div className="grid-2">
            <Form.Item name="name" label="角色名称" rules={[{ required: true }]}>
              <Input />
            </Form.Item>
            <Form.Item name="key" label="角色标识" rules={[{ required: true, pattern: /^[a-z0-9][a-z0-9-_]{1,40}$/ }]}>
              <Input disabled={Boolean(editing?.id)} className="mono" />
            </Form.Item>
          </div>
          <Form.Item name="description" label="说明">
            <Input.TextArea rows={2} />
          </Form.Item>
          <Form.Item name="permissions" label="权限项">
            <Checkbox.Group style={{ width: '100%' }} disabled={editing?.key === 'super-admin'}>
              <div className="stack" style={{ gap: 12 }}>
                {groups.map(([group, items]) => (
                  <div key={group}>
                    <div className="section-label">{group}</div>
                    <div className="row" style={{ flexWrap: 'wrap', gap: 8 }}>
                      {items.map((item) => (
                        <Checkbox value={item.key} key={item.key}>{item.label}</Checkbox>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </Checkbox.Group>
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
}
