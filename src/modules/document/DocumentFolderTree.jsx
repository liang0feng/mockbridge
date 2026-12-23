import React, { useMemo } from 'react';
import { Button, Dropdown, Tree } from 'antd';
import {
  DeleteOutlined,
  EditOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  InboxOutlined,
  LockOutlined,
  MoreOutlined,
  PoweroffOutlined,
} from '@ant-design/icons';

function buildTree(folders) {
  const byParent = new Map();
  for (const folder of folders) {
    const parentId = folder.parentId || 'root';
    if (!byParent.has(parentId)) byParent.set(parentId, []);
    byParent.get(parentId).push(folder);
  }
  const build = (parentId) =>
    (byParent.get(parentId) || []).map((folder) => ({
      key: folder.id,
      folder,
      children: build(folder.id),
    }));
  return build('root');
}

export default function DocumentFolderTree({
  folders,
  totalCount,
  unfiledCount,
  selectedKey,
  onSelect,
  onCreate,
  onEdit,
  onDelete,
  onToggleDisabled,
  onPermissions,
}) {
  const treeData = useMemo(() => [
    {
      key: 'all',
      title: '全部文档',
      icon: <FolderOpenOutlined />,
      count: totalCount,
    },
    {
      key: 'root',
      title: '未归档',
      icon: <InboxOutlined />,
      count: unfiledCount,
    },
    ...buildTree(folders),
  ], [folders, totalCount, unfiledCount]);

  const renderTitle = (node) => {
    if (!node.folder) {
      return (
        <div className="doc-tree-static">
          <span className="doc-tree-label">
            {node.icon}
            <span>{node.title}</span>
          </span>
          {node.count ? <span className="doc-tree-count">{node.count}</span> : null}
        </div>
      );
    }

    const folder = node.folder;
    const menu = {
      items: [
        { key: 'new', icon: <FolderAddOutlined />, label: '新建子文件夹' },
        { key: 'edit', icon: <EditOutlined />, label: '修改文件夹' },
        { key: 'permissions', icon: <LockOutlined />, label: '配置权限' },
        { type: 'divider' },
        {
          key: 'toggle',
          icon: <PoweroffOutlined />,
          label: folder.disabled ? '启用文件夹' : '停用文件夹',
        },
        { key: 'delete', icon: <DeleteOutlined />, label: '删除文件夹', danger: true },
      ],
      onClick: ({ key, domEvent }) => {
        domEvent?.stopPropagation();
        if (key === 'new') onCreate(folder);
        if (key === 'edit') onEdit(folder);
        if (key === 'permissions') onPermissions(folder);
        if (key === 'toggle') onToggleDisabled(folder);
        if (key === 'delete') onDelete(folder);
      },
    };

    return (
      <div className={`doc-tree-row ${folder.effectiveDisabled ? 'is-disabled' : ''}`}>
        <span className="doc-tree-label">
          <FolderOpenOutlined />
          <span className="doc-tree-name">{folder.name}</span>
          {folder.effectiveDisabled && <span className="doc-tree-badge">停用</span>}
        </span>
        <span className="doc-tree-tools">
          {folder.docCount > 0 && <span className="doc-tree-count">{folder.docCount}</span>}
          <Dropdown trigger={['click']} menu={menu}>
            <Button
              type="text"
              size="small"
              icon={<MoreOutlined />}
              onClick={(event) => event.stopPropagation()}
            />
          </Dropdown>
        </span>
      </div>
    );
  };

  return (
    <Tree
      blockNode
      showIcon={false}
      treeData={treeData}
      selectedKeys={[selectedKey]}
      titleRender={renderTitle}
      onSelect={(keys) => {
        if (keys[0]) onSelect(String(keys[0]));
      }}
    />
  );
}
