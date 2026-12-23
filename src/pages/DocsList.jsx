import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Alert,
  App as AntApp,
  Button,
  Dropdown,
  Input,
  Modal,
  Select,
  Switch,
  Tag,
  Tooltip,
  Upload,
} from 'antd';
import {
  ClearOutlined,
  DeleteOutlined,
  EditOutlined,
  EyeOutlined,
  FileZipOutlined,
  FilterOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  InboxOutlined,
  LinkOutlined,
  LockOutlined,
  MoreOutlined,
  RocketOutlined,
  TagsOutlined,
} from '@ant-design/icons';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import { useAuth } from '../auth.jsx';
import { appPath } from '../base-path.js';
import {
  AddButton,
  CopyButton,
  DataTable,
  EmptyState,
  LoadingBlock,
  PageHeader,
  RelativeTime,
} from '../components/index.jsx';
import DocPreview from '../modules/document/DocPreview.jsx';
import DocumentFolderTree from '../modules/document/DocumentFolderTree.jsx';
import DocumentPermissionModal from '../modules/document/DocumentPermissionModal.jsx';

const TAG_COLORS = ['#4f6b8a', '#1f7a5a', '#b26a00', '#a33b45', '#6952a8', '#2f6f9f', '#7a5b3c', '#4e6e5d'];

function buildFolderPath(folder, folderMap) {
  if (!folder) return '';
  const parts = [];
  const seen = new Set();
  let current = folder;
  while (current && !seen.has(current.id)) {
    seen.add(current.id);
    parts.unshift(current.name);
    current = current.parentId ? folderMap.get(current.parentId) : null;
  }
  return parts.join(' / ');
}

export default function DocsList() {
  const navigate = useNavigate();
  const { message, modal } = AntApp.useApp();
  const auth = useAuth();
  const list = useApi(() => api.get('/platform/v1/docs'), []);
  const [folders, setFolders] = useState([]);
  const [tags, setTags] = useState([]);
  const [taxonomyLoading, setTaxonomyLoading] = useState(false);
  const [selectedRowKeys, setSelectedRowKeys] = useState([]);
  const [folderFilter, setFolderFilter] = useState('all');
  const [tagFilter, setTagFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [formatFilter, setFormatFilter] = useState('all');
  const [keyword, setKeyword] = useState('');
  const [preview, setPreview] = useState(null);
  const [previewFullscreen, setPreviewFullscreen] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [uploadOpen, setUploadOpen] = useState(false);
  const [uploadFile, setUploadFile] = useState(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadSummary, setUploadSummary] = useState('');
  const [uploadFolderId, setUploadFolderId] = useState('root');
  const [uploadTagIds, setUploadTagIds] = useState([]);
  const [uploading, setUploading] = useState(false);
  const [zipOpen, setZipOpen] = useState(false);
  const [zipFile, setZipFile] = useState(null);
  const [zipFolderId, setZipFolderId] = useState('root');
  const [zipTagIds, setZipTagIds] = useState([]);
  const [zipPreserveFolders, setZipPreserveFolders] = useState(true);
  const [zipImporting, setZipImporting] = useState(false);
  const [zipResult, setZipResult] = useState(null);

  const [folderManagerOpen, setFolderManagerOpen] = useState(false);
  const [editingFolder, setEditingFolder] = useState(null);
  const [folderDraft, setFolderDraft] = useState({ name: '', parentId: 'root', disabled: false });
  const [folderSaving, setFolderSaving] = useState(false);
  const [permissionTarget, setPermissionTarget] = useState(null);
  const [permissionType, setPermissionType] = useState('folder');

  const [tagManagerOpen, setTagManagerOpen] = useState(false);
  const [editingTag, setEditingTag] = useState(null);
  const [tagDraft, setTagDraft] = useState({ name: '', color: TAG_COLORS[0] });
  const [tagSaving, setTagSaving] = useState(false);

  const [moveOpen, setMoveOpen] = useState(false);
  const [moveFolderId, setMoveFolderId] = useState('root');
  const [batchTagOpen, setBatchTagOpen] = useState(false);
  const [batchTagIds, setBatchTagIds] = useState([]);
  const [batchTagMode, setBatchTagMode] = useState('add');
  const [batchSaving, setBatchSaving] = useState(false);

  const folderMap = useMemo(() => new Map(folders.map((folder) => [folder.id, folder])), [folders]);
  const tagMap = useMemo(() => new Map(tags.map((tag) => [tag.id, tag])), [tags]);
  const folderOptions = useMemo(
    () => folders.filter((folder) => !folder.effectiveDisabled).map((folder) => ({
      value: folder.id,
      label: buildFolderPath(folder, folderMap),
    })),
    [folders, folderMap]
  );
  const selectedFolder = folderFilter !== 'all' && folderFilter !== 'root'
    ? folderMap.get(folderFilter)
    : null;
  const selectedFolderDisabled = Boolean(selectedFolder?.effectiveDisabled);
  const isSuperAdmin =
    auth.user?.id === 'local-dev-user' ||
    (auth.user?.roles || []).some((role) => role.key === 'super-admin');
  const unfiledCount = useMemo(
    () => (list.data || []).filter((doc) => !doc.folderId).length,
    [list.data]
  );
  const formatOptions = useMemo(
    () =>
      [...new Set((list.data || []).map((doc) => String(doc.format || 'md').toLowerCase()))]
        .sort()
        .map((format) => ({ value: format, label: format.toUpperCase() })),
    [list.data]
  );
  const hasActiveFilters =
    folderFilter !== 'all' ||
    tagFilter !== 'all' ||
    statusFilter !== 'all' ||
    formatFilter !== 'all' ||
    Boolean(keyword.trim());

  const loadTaxonomy = async (silent = false) => {
    if (!silent) setTaxonomyLoading(true);
    try {
      const [folderData, tagData] = await Promise.all([
        api.get('/platform/v1/doc-folders'),
        api.get('/platform/v1/doc-tags'),
      ]);
      setFolders(folderData || []);
      setTags(tagData || []);
    } catch (err) {
      message.error(err.message);
    } finally {
      if (!silent) setTaxonomyLoading(false);
    }
  };

  useEffect(() => {
    loadTaxonomy();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const reloadAll = async () => {
    setSelectedRowKeys([]);
    await Promise.all([list.reload(true), loadTaxonomy(true)]);
  };

  const filteredDocs = useMemo(() => {
    const rows = list.data || [];
    const search = keyword.trim().toLowerCase();
    return rows.filter((doc) => {
      const folderId = doc.folderId || null;
      if (folderFilter === 'root' && folderId) return false;
      if (folderFilter !== 'all' && folderFilter !== 'root' && folderId !== folderFilter) return false;
      if (tagFilter !== 'all' && !(doc.tagIds || []).includes(tagFilter)) return false;
      if (statusFilter !== 'all' && doc.status !== statusFilter) return false;
      if (formatFilter !== 'all' && String(doc.format || 'md').toLowerCase() !== formatFilter) return false;
      if (!search) return true;
      const folderPath = folderId ? buildFolderPath(folderMap.get(folderId), folderMap) : '未归档';
      return [doc.title, doc.slug, doc.summary, doc.excerpt, folderPath]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(search));
    });
  }, [list.data, folderFilter, tagFilter, statusFilter, formatFilter, keyword, folderMap]);

  const clearFilters = () => {
    setFolderFilter('all');
    setTagFilter('all');
    setStatusFilter('all');
    setFormatFilter('all');
    setKeyword('');
  };

  const openPreview = async (doc) => {
    setPreviewFullscreen(false);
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
      await reloadAll();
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
        await reloadAll();
      },
    });
  };

  const upload = async () => {
    if (!uploadFile) {
      message.warning('请选择要上传的文件');
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.append('file', uploadFile);
      form.append('title', uploadTitle.trim() || uploadFile.name);
      form.append('summary', uploadSummary);
      form.append('folderId', uploadFolderId === 'root' ? '' : uploadFolderId);
      form.append('tagIds', JSON.stringify(uploadTagIds));
      await api.upload('/platform/v1/docs/upload', form);
      message.success('文档已上传');
      setUploadOpen(false);
      setUploadFile(null);
      setUploadTitle('');
      setUploadSummary('');
      setUploadFolderId('root');
      setUploadTagIds([]);
      await reloadAll();
    } catch (err) {
      message.error(err.message);
    } finally {
      setUploading(false);
    }
  };

  const openZipImport = () => {
    if (selectedFolderDisabled) {
      message.warning('当前文件夹已停用，不能导入文档');
      return;
    }
    setZipFolderId(selectedFolder?.id || 'root');
    setZipFile(null);
    setZipTagIds([]);
    setZipPreserveFolders(true);
    setZipResult(null);
    setZipOpen(true);
  };

  const importZip = async () => {
    if (zipResult) {
      setZipOpen(false);
      return;
    }
    if (!zipFile) {
      message.warning('请选择 ZIP 压缩包');
      return;
    }
    setZipImporting(true);
    try {
      const form = new FormData();
      form.append('file', zipFile);
      form.append('folderId', zipFolderId === 'root' ? '' : zipFolderId);
      form.append('tagIds', JSON.stringify(zipTagIds));
      form.append('preserveFolders', zipPreserveFolders ? 'true' : 'false');
      const result = await api.upload('/platform/v1/docs/import-zip', form);
      setZipResult(result);
      message.success(`已导入 ${result.imported} 篇文档`);
      await reloadAll();
    } catch (err) {
      message.error(err.message);
    } finally {
      setZipImporting(false);
    }
  };

  const batchDeleteSelected = () => {
    if (!isSuperAdmin) {
      message.error('仅超级管理员可批量删除文档');
      return;
    }
    const docs = (list.data || []).filter((doc) => selectedRowKeys.includes(doc.id));
    if (!docs.length) {
      message.warning('请选择要删除的文档');
      return;
    }
    modal.confirm({
      title: `批量删除 ${docs.length} 篇文档？`,
      content: (
        <div className="stack" style={{ gap: 8 }}>
          <div>将删除：{docs.slice(0, 6).map((doc) => doc.title).join('、')}{docs.length > 6 ? ' 等' : ''}</div>
          <div>文档公开链接会立即失效，删除不可恢复。</div>
        </div>
      ),
      okText: '确认批量删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        try {
          const result = await api.post('/platform/v1/docs/batch-delete', { docIds: selectedRowKeys });
          message.success(`已删除 ${result.deleted} 篇文档`);
          setSelectedRowKeys([]);
          await reloadAll();
        } catch (err) {
          message.error(err.message);
          throw err;
        }
      },
    });
  };

  const openUploadModal = () => {
    if (selectedFolderDisabled) {
      message.warning('当前文件夹已停用，不能上传文档');
      return;
    }
    setUploadFolderId(selectedFolder?.id || 'root');
    setUploadOpen(true);
  };

  const openNewDocument = () => {
    if (selectedFolderDisabled) {
      message.warning('当前文件夹已停用，不能新建文档');
      return;
    }
    const query = selectedFolder?.id ? `?folderId=${encodeURIComponent(selectedFolder.id)}` : '';
    navigate(`/docs/new${query}`);
  };

  const resetFolderDraft = () => {
    setEditingFolder(null);
    setFolderDraft({ name: '', parentId: 'root', disabled: false });
  };

  const openCreateFolder = (parentFolder = null) => {
    const parentId =
      parentFolder?.id ||
      (folderFilter !== 'all' && folderFilter !== 'root' ? folderFilter : 'root');
    setEditingFolder(null);
    setFolderDraft({ name: '', parentId, disabled: false });
    setFolderManagerOpen(true);
  };

  const saveFolder = async () => {
    const name = folderDraft.name.trim();
    if (!name) {
      message.warning('请输入文件夹名称');
      return;
    }
    setFolderSaving(true);
    try {
      const payload = {
        name,
        parentId: folderDraft.parentId === 'root' ? null : folderDraft.parentId,
        disabled: Boolean(folderDraft.disabled),
      };
      if (editingFolder) {
        await api.put(`/platform/v1/doc-folders/${editingFolder.id}`, payload);
        message.success('文件夹已更新');
      } else {
        await api.post('/platform/v1/doc-folders', payload);
        message.success('文件夹已创建');
      }
      resetFolderDraft();
      await loadTaxonomy(true);
    } catch (err) {
      message.error(err.message);
    } finally {
      setFolderSaving(false);
    }
  };

  const editFolder = (folder) => {
    setEditingFolder(folder);
    setFolderDraft({
      name: folder.name,
      parentId: folder.parentId || 'root',
      disabled: Boolean(folder.disabled),
    });
    setFolderManagerOpen(true);
  };

  const removeFolder = (folder) => {
    modal.confirm({
      title: `删除文件夹「${folder.name}」？`,
      content: '仅空文件夹可以删除；存在子文件夹、文档或权限规则时会阻止操作。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/doc-folders/${folder.id}`);
        message.success('文件夹已删除');
        if (editingFolder?.id === folder.id) resetFolderDraft();
        if (folderFilter === folder.id) setFolderFilter('all');
        await reloadAll();
      },
    });
  };

  const toggleFolderDisabled = async (folder) => {
    try {
      await api.put(`/platform/v1/doc-folders/${folder.id}`, {
        name: folder.name,
        parentId: folder.parentId || null,
        disabled: !folder.disabled,
      });
      message.success(folder.disabled ? '文件夹已启用' : '文件夹已停用');
      await reloadAll();
    } catch (err) {
      message.error(err.message);
    }
  };

  const openFolderPermissions = (folder) => {
    setPermissionType('folder');
    setPermissionTarget(folder);
  };

  const openDocumentPermissions = (doc) => {
    setPermissionType('document');
    setPermissionTarget(doc);
  };

  const resetTagDraft = () => {
    setEditingTag(null);
    setTagDraft({ name: '', color: TAG_COLORS[0] });
  };

  const saveTag = async () => {
    const name = tagDraft.name.trim();
    if (!name) {
      message.warning('请输入标签名称');
      return;
    }
    setTagSaving(true);
    try {
      if (editingTag) {
        await api.put(`/platform/v1/doc-tags/${editingTag.id}`, { name, color: tagDraft.color });
        message.success('标签已更新');
      } else {
        await api.post('/platform/v1/doc-tags', { name, color: tagDraft.color });
        message.success('标签已创建');
      }
      resetTagDraft();
      await reloadAll();
    } catch (err) {
      message.error(err.message);
    } finally {
      setTagSaving(false);
    }
  };

  const editTag = (tag) => {
    setEditingTag(tag);
    setTagDraft({ name: tag.name, color: tag.color || TAG_COLORS[0] });
  };

  const removeTag = (tag) => {
    modal.confirm({
      title: `删除标签「${tag.name}」？`,
      content: '文档上的该标签会同步移除。',
      okText: '删除',
      okButtonProps: { danger: true },
      onOk: async () => {
        await api.del(`/platform/v1/doc-tags/${tag.id}`);
        message.success('标签已删除');
        if (editingTag?.id === tag.id) resetTagDraft();
        if (tagFilter === tag.id) setTagFilter('all');
        await reloadAll();
      },
    });
  };

  const moveSelected = async () => {
    setBatchSaving(true);
    try {
      await api.patch('/platform/v1/docs/batch', {
        docIds: selectedRowKeys,
        folderId: moveFolderId === 'root' ? null : moveFolderId,
      });
      message.success(`已移动 ${selectedRowKeys.length} 篇文档`);
      setMoveOpen(false);
      await reloadAll();
    } catch (err) {
      message.error(err.message);
    } finally {
      setBatchSaving(false);
    }
  };

  const tagSelected = async () => {
    if (!batchTagIds.length && batchTagMode !== 'remove') {
      message.warning('请选择标签');
      return;
    }
    setBatchSaving(true);
    try {
      await api.patch('/platform/v1/docs/batch', {
        docIds: selectedRowKeys,
        tagIds: batchTagIds,
        tagMode: batchTagMode,
      });
      message.success(`已更新 ${selectedRowKeys.length} 篇文档的标签`);
      setBatchTagOpen(false);
      setBatchTagIds([]);
      setBatchTagMode('add');
      await reloadAll();
    } catch (err) {
      message.error(err.message);
    } finally {
      setBatchSaving(false);
    }
  };

  const columns = [
    {
      title: '文档',
      key: 'title',
      ellipsis: true,
      render: (_, doc) => (
        <div className="doc-title-cell">
          <button type="button" className="doc-title-button" onClick={() => navigate(`/docs/${doc.id}`)}>
            {doc.title}
          </button>
          <div className="cell-sub">{doc.summary || doc.excerpt || '未填写摘要'}</div>
        </div>
      ),
    },
    {
      title: '文件夹',
      dataIndex: 'folderId',
      width: 96,
      ellipsis: true,
      render: (folderId) => {
        const folder = folderId ? folderMap.get(folderId) : null;
        return folder ? (
          <span className="doc-folder-cell">
            <FolderOpenOutlined />
            <span title={buildFolderPath(folder, folderMap)}>{buildFolderPath(folder, folderMap)}</span>
          </span>
        ) : (
          <span className="faint">未归档</span>
        );
      },
    },
    {
      title: '标签',
      dataIndex: 'tagIds',
      width: 104,
      render: (tagIds = []) => (
        <div className="doc-tag-list">
          {tagIds.slice(0, 2).map((id) => {
            const tag = tagMap.get(id);
            return tag ? (
              <Tag key={id} color={tag.color} bordered={false}>
                {tag.name}
              </Tag>
            ) : null;
          })}
          {tagIds.length > 2 && <span className="faint small">+{tagIds.length - 2}</span>}
          {!tagIds.length && <span className="faint">—</span>}
        </div>
      ),
    },
    {
      title: '格式',
      dataIndex: 'format',
      width: 56,
      render: (value) => <span className="chip mono">{(value || 'md').toUpperCase()}</span>,
    },
    {
      title: '状态',
      dataIndex: 'status',
      width: 76,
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
      title: '更新',
      dataIndex: 'updatedAt',
      width: 88,
      render: (v) => (
        <span className="small muted">
          <RelativeTime value={v} />
        </span>
      ),
    },
    {
      title: '操作',
      key: 'actions',
      width: 92,
      render: (_, doc) => (
        <div className="row" onClick={(e) => e.stopPropagation()}>
          <Tooltip title="编辑">
            <Button
              size="small"
              type="text"
              icon={<EditOutlined />}
              aria-label={`编辑 ${doc.title}`}
              onClick={() => navigate(`/docs/${doc.id}`)}
            />
          </Tooltip>
          <Tooltip title="预览">
            <Button
              size="small"
              type="text"
              icon={<EyeOutlined />}
              loading={previewLoading}
              aria-label={`预览 ${doc.title}`}
              onClick={() => openPreview(doc)}
            />
          </Tooltip>
          <Dropdown
            trigger={['click']}
            menu={{
              items: [
                {
                  key: 'publish',
                  icon: <RocketOutlined />,
                  label: doc.status === 'published' ? '下线' : '上线',
                },
                { key: 'open', icon: <LinkOutlined />, label: '打开公开页', disabled: doc.status !== 'published' },
                { key: 'permissions', icon: <LockOutlined />, label: '配置权限' },
                { type: 'divider' },
                { key: 'delete', icon: <DeleteOutlined />, label: '删除', danger: true },
              ],
              onClick: ({ key }) => {
                if (key === 'publish') togglePublish(doc);
                if (key === 'open') window.open(appPath(`/p/${doc.slug}`), '_blank');
                if (key === 'permissions') openDocumentPermissions(doc);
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
    <div className="page docs-page">
      <PageHeader
        title="文档中心"
        description="Markdown 写作，原生支持 Mermaid 流程图与表格。用文件夹和标签组织已有文档。"
        actions={
          <>
            <Button icon={<TagsOutlined />} onClick={() => setTagManagerOpen(true)}>
              标签
            </Button>
            <Button
              icon={<FileZipOutlined />}
              disabled={selectedFolderDisabled}
              onClick={openZipImport}
            >
              导入 ZIP
            </Button>
            <Button
              icon={<InboxOutlined />}
              disabled={selectedFolderDisabled}
              onClick={openUploadModal}
            >
              上传文档
            </Button>
            <AddButton disabled={selectedFolderDisabled} onClick={openNewDocument}>新建文档</AddButton>
          </>
        }
      />

      <div className="docs-workspace">
        <aside className="panel docs-folder-panel">
          <div className="docs-folder-head">
            <div>
              <strong>文件夹</strong>
              <span>{folders.length} 个</span>
            </div>
            <Button
              type="text"
              size="small"
              icon={<FolderAddOutlined />}
              onClick={() => openCreateFolder()}
            />
          </div>
          <DocumentFolderTree
            folders={folders}
            totalCount={list.data?.length || 0}
            unfiledCount={unfiledCount}
            selectedKey={folderFilter}
            onSelect={(key) => {
              setFolderFilter(key);
              setSelectedRowKeys([]);
            }}
            onCreate={openCreateFolder}
            onEdit={editFolder}
            onDelete={removeFolder}
            onToggleDisabled={toggleFolderDisabled}
            onPermissions={openFolderPermissions}
          />
        </aside>

        <main className="docs-main">
          <div className="panel docs-filter-panel" style={{ marginBottom: 16 }}>
            <div className="panel-body">
              <div className="docs-filterbar">
                <div className="docs-folder-context">
                  <FilterOutlined className="faint" />
                  <span className="faint small">当前节点</span>
                  <strong>
                    {selectedFolder
                      ? buildFolderPath(selectedFolder, folderMap)
                      : folderFilter === 'root'
                        ? '未归档'
                        : '全部文档'}
                  </strong>
                  {selectedFolderDisabled && <span className="chip">已停用</span>}
                </div>
                <Select
                  value={statusFilter}
                  onChange={setStatusFilter}
                  style={{ width: 116 }}
                  options={[
                    { value: 'all', label: '全部状态' },
                    { value: 'published', label: '已上线' },
                    { value: 'draft', label: '草稿' },
                  ]}
                />
                <Select
                  value={formatFilter}
                  onChange={setFormatFilter}
                  style={{ width: 116 }}
                  options={[{ value: 'all', label: '全部格式' }, ...formatOptions]}
                />
                <Select
                  value={tagFilter}
                  onChange={setTagFilter}
                  style={{ width: 160 }}
                  popupMatchSelectWidth={false}
                  options={[
                    { value: 'all', label: '全部标签' },
                    ...tags.map((tag) => ({ value: tag.id, label: tag.name })),
                  ]}
                />
                <Input
                  allowClear
                  value={keyword}
                  onChange={(event) => setKeyword(event.target.value)}
                  placeholder="搜索标题、摘要或路径"
                  style={{ width: 240 }}
                />
                <span className="faint small">{filteredDocs.length} 篇</span>
                {hasActiveFilters && (
                  <Button size="small" type="text" icon={<ClearOutlined />} onClick={clearFilters}>
                    清空筛选
                  </Button>
                )}
              </div>
              {selectedRowKeys.length > 0 && (
                <div className="docs-batchbar">
                  <strong>已选 {selectedRowKeys.length} 篇</strong>
                  <Button size="small" icon={<FolderOpenOutlined />} onClick={() => setMoveOpen(true)}>
                    移动到文件夹
                  </Button>
                  <Button size="small" icon={<TagsOutlined />} onClick={() => setBatchTagOpen(true)}>
                    批量打标签
                  </Button>
                  {isSuperAdmin && (
                    <Button size="small" danger icon={<DeleteOutlined />} onClick={batchDeleteSelected}>
                      批量删除
                    </Button>
                  )}
                  <Button size="small" type="text" icon={<ClearOutlined />} onClick={() => setSelectedRowKeys([])}>
                    清空选择
                  </Button>
                </div>
              )}
            </div>
          </div>

          <div className="panel">
            {list.loading || taxonomyLoading ? (
              <LoadingBlock />
            ) : list.error ? (
              <EmptyState title="加载失败" desc={list.error} action={<Button onClick={() => reloadAll()}>重试</Button>} />
            ) : !list.data?.length ? (
              <EmptyState
                title="还没有文档"
                desc="写一篇快速开始，说明接口、认证与 MCP 的接入方式。"
                action={<AddButton disabled={selectedFolderDisabled} onClick={openNewDocument}>新建文档</AddButton>}
              />
            ) : !filteredDocs.length ? (
              <EmptyState
                title="当前筛选下没有文档"
                desc="调整文件夹、标签或搜索条件后再试。"
                action={<Button onClick={clearFilters}>清空筛选</Button>}
              />
            ) : (
              <DataTable
                className="docs-table"
                dataSource={filteredDocs}
                columns={columns}
                rowKey="id"
                tableLayout="fixed"
                rowSelection={{
                  selectedRowKeys,
                  preserveSelectedRowKeys: true,
                  onChange: setSelectedRowKeys,
                }}
              />
            )}
          </div>
        </main>
      </div>

      <Modal
        wrapClassName={`doc-preview-modal ${previewFullscreen ? 'is-fullscreen' : ''}`}
        open={Boolean(preview)}
        onCancel={() => {
          setPreview(null);
          setPreviewFullscreen(false);
        }}
        footer={null}
        width={previewFullscreen ? '100vw' : 980}
        centered={!previewFullscreen}
        title={
          <div className="doc-preview-title">
            <span>{preview ? preview.title : '预览'}</span>
            <Button
              size="small"
              type="text"
              icon={previewFullscreen ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
              onClick={() => setPreviewFullscreen((value) => !value)}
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
        {preview && (
          <>
            <div className={`doc-preview-meta row ${previewFullscreen ? 'is-hidden' : ''}`} style={{ marginBottom: 14 }}>
              <span className={preview.status === 'published' ? 'chip ok' : 'chip'}>
                {preview.status === 'published' ? '已上线' : '草稿'}
              </span>
              <span className="faint small">更新于 {formatTime(preview.updatedAt)}</span>
              {preview.status === 'published' && (
                <CopyButton text={`${window.location.origin}${appPath(`/p/${preview.slug}`)}`} label="复制公开链接" />
              )}
            </div>
            <DocPreview
              doc={preview}
              height={previewFullscreen ? '100%' : 'calc(72vh - 54px)'}
            />
          </>
        )}
      </Modal>

      <Modal
        title="上传文档"
        open={uploadOpen}
        onCancel={() => setUploadOpen(false)}
        onOk={upload}
        okText="上传"
        confirmLoading={uploading}
        destroyOnHidden
      >
        <div className="stack" style={{ gap: 12 }}>
          <div>
            <div className="section-label">标题</div>
            <Input value={uploadTitle} onChange={(e) => setUploadTitle(e.target.value)} placeholder="留空时使用文件名" />
          </div>
          <div>
            <div className="section-label">摘要</div>
            <Input.TextArea rows={2} value={uploadSummary} onChange={(e) => setUploadSummary(e.target.value)} />
          </div>
          <div className="split" style={{ gap: 12 }}>
            <div>
              <div className="section-label">文件夹</div>
              <Select
                value={uploadFolderId}
                onChange={setUploadFolderId}
                style={{ width: '100%' }}
                options={[{ value: 'root', label: '未归档' }, ...folderOptions]}
              />
            </div>
            <div>
              <div className="section-label">标签</div>
              <Select
                mode="multiple"
                value={uploadTagIds}
                onChange={setUploadTagIds}
                style={{ width: '100%' }}
                options={tags.map((tag) => ({ value: tag.id, label: tag.name }))}
              />
            </div>
          </div>
          <Upload.Dragger
            accept=".md,.txt,.json,.yaml,.yml,.xml,.ini,.conf,.config,.properties,.csv,.pdf,.docx,.pptx,.html,.htm"
            maxCount={1}
            beforeUpload={(file) => {
              setUploadFile(file);
              if (!uploadTitle.trim()) setUploadTitle(file.name.replace(/\.[^.]+$/, ''));
              return false;
            }}
            onRemove={() => setUploadFile(null)}
          >
            <p className="ant-upload-drag-icon"><InboxOutlined /></p>
            <p className="ant-upload-text">选择或拖入文档文件</p>
            <p className="ant-upload-hint">支持文本、PDF、DOCX、PPTX、HTML；旧格式 doc/ppt 请先转换</p>
          </Upload.Dragger>
        </div>
      </Modal>

      <Modal
        title="导入 ZIP 文档包"
        open={zipOpen}
        onCancel={() => setZipOpen(false)}
        onOk={importZip}
        okText={zipResult ? '完成' : '开始导入'}
        confirmLoading={zipImporting}
        width={620}
        destroyOnHidden
      >
        {zipResult ? (
          <div className="stack" style={{ gap: 12 }}>
            <Alert
              type={zipResult.imported ? 'success' : 'warning'}
              showIcon
              message={`导入完成：${zipResult.imported} 篇，跳过 ${zipResult.skipped} 个文件`}
              description={`新建文件夹 ${zipResult.foldersCreated} 个。不支持格式、隐藏文件与异常路径会按规则跳过。`}
            />
            {zipResult.skippedFiles?.length > 0 && (
              <div className="doc-zip-skipped">
                {zipResult.skippedFiles.map((item) => (
                  <div key={`${item.name}-${item.reason}`}>
                    <span className="mono">{item.name}</span>
                    <span className="faint">{item.reason}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="stack" style={{ gap: 12 }}>
            <Alert
              type="info"
              showIcon
              message="按压缩包目录还原层级"
              description="开启后会在目标文件夹下按 ZIP 内目录创建子文件夹；关闭后所有文档直接导入目标文件夹。"
            />
            <div className="split" style={{ gap: 12 }}>
              <div>
                <div className="section-label">目标文件夹</div>
                <Select
                  value={zipFolderId}
                  onChange={setZipFolderId}
                  style={{ width: '100%' }}
                  options={[{ value: 'root', label: '未归档' }, ...folderOptions]}
                />
              </div>
              <div>
                <div className="section-label">附加标签</div>
                <Select
                  mode="multiple"
                  value={zipTagIds}
                  onChange={setZipTagIds}
                  style={{ width: '100%' }}
                  options={tags.map((tag) => ({ value: tag.id, label: tag.name }))}
                />
              </div>
            </div>
            <div className="row-between">
              <div>
                <strong>保留 ZIP 文件夹层级</strong>
                <div className="cell-sub">最多支持 8 层目录，超出层级或非法路径会跳过。</div>
              </div>
              <Switch checked={zipPreserveFolders} onChange={setZipPreserveFolders} />
            </div>
            <Upload.Dragger
              accept=".zip"
              maxCount={1}
              beforeUpload={(file) => {
                setZipFile(file);
                return false;
              }}
              onRemove={() => setZipFile(null)}
            >
              <p className="ant-upload-drag-icon"><FileZipOutlined /></p>
              <p className="ant-upload-text">选择或拖入 ZIP 压缩包</p>
              <p className="ant-upload-hint">自动解压并批量导入支持的文档，单个文件仍受文档大小限制</p>
            </Upload.Dragger>
          </div>
        )}
      </Modal>

      <Modal
        title={editingFolder ? '修改文件夹' : '新建文件夹'}
        open={folderManagerOpen}
        onCancel={() => {
          setFolderManagerOpen(false);
          resetFolderDraft();
        }}
        onOk={saveFolder}
        okText={editingFolder ? '保存' : '新建'}
        confirmLoading={folderSaving}
        width={520}
      >
        <div className="stack" style={{ gap: 14 }}>
          <div>
            <div className="section-label">文件夹名称</div>
            <Input
              value={folderDraft.name}
              onChange={(event) => setFolderDraft((draft) => ({ ...draft, name: event.target.value }))}
              placeholder="文件夹名称"
              maxLength={60}
            />
          </div>
          <div>
            <div className="section-label">上级文件夹</div>
            <Select
              value={folderDraft.parentId}
              onChange={(parentId) => setFolderDraft((draft) => ({ ...draft, parentId }))}
              style={{ width: '100%' }}
              options={[
                { value: 'root', label: '顶级文件夹' },
                ...folderOptions.filter((option) => option.value !== editingFolder?.id),
              ]}
            />
          </div>
          <div className="row-between">
            <div>
              <strong>启用文件夹</strong>
              <div className="cell-sub">停用后不能在该文件夹新建或移动文档，已有内容仍保留。</div>
            </div>
            <Switch
              checked={!folderDraft.disabled}
              onChange={(checked) => setFolderDraft((draft) => ({ ...draft, disabled: !checked }))}
            />
          </div>
        </div>
      </Modal>

      <Modal
        title="标签维护"
        open={tagManagerOpen}
        onCancel={() => {
          setTagManagerOpen(false);
          resetTagDraft();
        }}
        footer={null}
        width={720}
      >
        <div className="taxonomy-editor">
          <div className="taxonomy-form-row">
            <Input
              value={tagDraft.name}
              onChange={(event) => setTagDraft((draft) => ({ ...draft, name: event.target.value }))}
              placeholder="标签名称"
              maxLength={60}
            />
            <Select
              value={tagDraft.color}
              onChange={(color) => setTagDraft((draft) => ({ ...draft, color }))}
              style={{ width: 180 }}
              options={TAG_COLORS.map((color) => ({
                value: color,
                label: <span className="chips-option"><span className="color-swatch" style={{ background: color }} />{color}</span>,
              }))}
            />
            <Button type="primary" loading={tagSaving} onClick={saveTag}>
              {editingTag ? '保存' : '新建'}
            </Button>
            {editingTag && <Button onClick={resetTagDraft}>取消</Button>}
          </div>
          <div className="taxonomy-list">
            {tags.map((tag) => (
              <div className="taxonomy-row" key={tag.id}>
                <div>
                  <Tag color={tag.color} bordered={false}>{tag.name}</Tag>
                  <span className="cell-sub">{tag.docCount} 篇文档</span>
                </div>
                <div className="row">
                  <Button size="small" onClick={() => editTag(tag)}>编辑</Button>
                  <Button size="small" danger onClick={() => removeTag(tag)}>删除</Button>
                </div>
              </div>
            ))}
            {!tags.length && <EmptyState title="还没有标签" desc="先创建一个标签，再批量标记文档。" />}
          </div>
        </div>
      </Modal>

      <Modal
        title={`移动 ${selectedRowKeys.length} 篇文档`}
        open={moveOpen}
        onCancel={() => setMoveOpen(false)}
        onOk={moveSelected}
        okText="移动"
        confirmLoading={batchSaving}
      >
        <div className="section-label">目标文件夹</div>
        <Select
          value={moveFolderId}
          onChange={setMoveFolderId}
          style={{ width: '100%' }}
          options={[{ value: 'root', label: '未归档' }, ...folderOptions]}
        />
      </Modal>

      <Modal
        title={`批量打标签（${selectedRowKeys.length} 篇）`}
        open={batchTagOpen}
        onCancel={() => setBatchTagOpen(false)}
        onOk={tagSelected}
        okText="应用"
        confirmLoading={batchSaving}
      >
        <div className="stack" style={{ gap: 12 }}>
          <div>
            <div className="section-label">处理方式</div>
            <Select
              value={batchTagMode}
              onChange={setBatchTagMode}
              style={{ width: '100%' }}
              options={[
                { value: 'add', label: '追加标签' },
                { value: 'replace', label: '覆盖为所选标签' },
                { value: 'remove', label: '移除所选标签' },
              ]}
            />
          </div>
          <div>
            <div className="section-label">标签</div>
            <Select
              mode="multiple"
              value={batchTagIds}
              onChange={setBatchTagIds}
              style={{ width: '100%' }}
              options={tags.map((tag) => ({ value: tag.id, label: tag.name }))}
            />
          </div>
        </div>
      </Modal>

      <DocumentPermissionModal
        open={Boolean(permissionTarget)}
        onCancel={() => setPermissionTarget(null)}
        resourceType={permissionType}
        resource={permissionTarget}
        onSaved={() => loadTaxonomy(true)}
      />
    </div>
  );
}
