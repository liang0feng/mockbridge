import React, { useEffect, useMemo, useState } from 'react';
import { App as AntApp, Button, Modal, Select, Switch, Tag } from 'antd';
import { DeleteOutlined, PlusOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { api } from '../../api.js';
import { DataTable } from '../../components/index.jsx';

const ACCESS_OPTIONS = [
  { value: 'read', label: '查看' },
  { value: 'write', label: '编辑' },
  { value: 'manage', label: '管理' },
];

function subjectKey(subjectType, subjectId) {
  return `${subjectType}:${subjectId}`;
}

function parseSubjectKey(value) {
  const [subjectType, ...rest] = String(value).split(':');
  return { subjectType, subjectId: rest.join(':') };
}

export default function DocumentPermissionModal({
  open,
  onCancel,
  resourceType,
  resource,
  onSaved,
}) {
  const { message } = AntApp.useApp();
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [subjects, setSubjects] = useState({ users: [], roles: [] });
  const [rules, setRules] = useState([]);
  const [includeDescendants, setIncludeDescendants] = useState(false);
  const [newSubjects, setNewSubjects] = useState([]);
  const [newAccess, setNewAccess] = useState('read');

  useEffect(() => {
    if (!open || !resourceType || !resource?.id) return undefined;
    let cancelled = false;
    setLoading(true);
    Promise.all([
      api.get('/platform/v1/doc-permissions/subjects'),
      api.get(`/platform/v1/doc-permissions/${resourceType}/${resource.id}`),
    ])
      .then(([subjectData, config]) => {
        if (cancelled) return;
        setSubjects(subjectData || { users: [], roles: [] });
        setRules(config?.rules || []);
        setIncludeDescendants(Boolean(config?.includeDescendants));
      })
      .catch((err) => {
        if (!cancelled) message.error(err.message);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, resourceType, resource?.id]);

  useEffect(() => {
    if (open) return;
    setNewSubjects([]);
    setNewAccess('read');
    setRules([]);
    setIncludeDescendants(false);
  }, [open]);

  const subjectOptions = useMemo(() => [
    {
      label: '用户',
      options: (subjects.users || []).map((user) => ({
        value: subjectKey('user', user.id),
        label: [user.displayName, user.phone].filter(Boolean).join(' · ') || user.id,
      })),
    },
    {
      label: '角色',
      options: (subjects.roles || []).map((role) => ({
        value: subjectKey('role', role.id),
        label: role.name || role.key || role.id,
      })),
    },
  ], [subjects]);

  const addRules = () => {
    if (!newSubjects.length) {
      message.warning('请选择用户或角色');
      return;
    }
    setRules((current) => {
      const existing = new Set(current.map((rule) => subjectKey(rule.subjectType, rule.subjectId)));
      const additions = newSubjects
        .filter((key) => !existing.has(key))
        .map((key) => {
          const subject = parseSubjectKey(key);
          const source =
            subject.subjectType === 'user'
              ? subjects.users.find((item) => item.id === subject.subjectId)
              : subjects.roles.find((item) => item.id === subject.subjectId);
          return {
            ...subject,
            permission: newAccess,
            subjectName:
              subject.subjectType === 'user'
                ? source?.displayName || source?.username || subject.subjectId
                : source?.name || subject.subjectId,
          };
        });
      return [...current, ...additions];
    });
    setNewSubjects([]);
  };

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.put(`/platform/v1/doc-permissions/${resourceType}/${resource.id}`, {
        includeDescendants,
        rules: rules.map((rule) => ({
          subjectType: rule.subjectType,
          subjectId: rule.subjectId,
          permission: rule.permission,
        })),
      });
      message.success('文档权限已保存');
      onSaved?.(saved);
      onCancel();
    } catch (err) {
      message.error(err.message);
    } finally {
      setSaving(false);
    }
  };

  const columns = [
    {
      title: '授权对象',
      key: 'subject',
      render: (_, rule) => (
        <span className="row">
          <Tag bordered={false}>{rule.subjectType === 'user' ? '用户' : '角色'}</Tag>
          <strong>{rule.subjectName || rule.subjectId}</strong>
        </span>
      ),
    },
    {
      title: '权限',
      key: 'permission',
      width: 130,
      render: (_, rule) => (
        <Select
          size="small"
          value={rule.permission}
          options={ACCESS_OPTIONS}
          onChange={(permission) =>
            setRules((current) =>
              current.map((item) =>
                item.subjectType === rule.subjectType && item.subjectId === rule.subjectId
                  ? { ...item, permission }
                  : item
              )
            )
          }
        />
      ),
    },
    {
      title: '',
      key: 'actions',
      width: 48,
      render: (_, rule) => (
        <Button
          type="text"
          danger
          size="small"
          icon={<DeleteOutlined />}
          onClick={() =>
            setRules((current) =>
              current.filter(
                (item) => !(
                  item.subjectType === rule.subjectType &&
                  item.subjectId === rule.subjectId
                )
              )
            )
          }
        />
      ),
    },
  ];

  return (
    <Modal
      title={
        <span className="row">
          <SafetyCertificateOutlined />
          文档权限 · {resource?.name || resource?.title || '未命名'}
        </span>
      }
      open={open}
      onCancel={onCancel}
      footer={[
        <Button key="cancel" onClick={onCancel}>取消</Button>,
        <Button key="save" type="primary" loading={saving} onClick={save}>保存权限</Button>,
      ]}
      width={720}
      destroyOnHidden
    >
      {resourceType === 'folder' && (
        <div className="doc-permission-switch">
          <div>
            <strong>包含下级</strong>
            <div className="cell-sub">权限同时应用到子文件夹及其文档。</div>
          </div>
          <Switch checked={includeDescendants} onChange={setIncludeDescendants} />
        </div>
      )}
      <div className="doc-permission-add">
        <Select
          mode="multiple"
          value={newSubjects}
          onChange={setNewSubjects}
          options={subjectOptions}
          placeholder="选择用户或角色"
          style={{ flex: 1 }}
        />
        <Select
          value={newAccess}
          onChange={setNewAccess}
          options={ACCESS_OPTIONS}
          style={{ width: 110 }}
        />
        <Button icon={<PlusOutlined />} onClick={addRules}>添加</Button>
      </div>
      <DataTable
        dataSource={rules}
        columns={columns}
        rowKey={(rule) => subjectKey(rule.subjectType, rule.subjectId)}
        loading={loading}
        size="small"
        locale={{ emptyText: '未配置资源级权限，将沿用角色权限' }}
      />
    </Modal>
  );
}
