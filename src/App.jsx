import React, { useEffect, useMemo, useState } from 'react';
import { Routes, Route, useLocation, useNavigate, Link } from 'react-router-dom';
import { Avatar, Button, Dropdown, Menu, Tooltip } from 'antd';
import {
  ApiOutlined,
  BookOutlined,
  CloseOutlined,
  CodeOutlined,
  DashboardOutlined,
  DownOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  LogoutOutlined,
  MenuOutlined,
  MoreOutlined,
  PlusOutlined,
  SettingOutlined,
  SafetyCertificateOutlined,
  TeamOutlined,
} from '@ant-design/icons';
import { api } from './api.js';
import { useApi } from './hooks.js';
import { AuthLoading, useAuth } from './auth.jsx';
import { BrandMark, CopyButton, ThemeToggle } from './components/index.jsx';
import { useThemeMode } from './theme-context.jsx';
import { appPath, PUBLIC_BASE_URL } from './base-path.js';
import Overview from './pages/Overview.jsx';
import ApiList from './pages/ApiList.jsx';
import ApiEditor from './pages/ApiEditor.jsx';
import ApiDetail from './modules/api/ApiDetail.jsx';
import Connectors from './pages/Connectors.jsx';
import ConnectorEditor from './pages/ConnectorEditor.jsx';
import AuthPlugins from './pages/AuthPlugins.jsx';
import AuthEditor from './pages/AuthEditor.jsx';
import McpServers from './pages/McpServers.jsx';
import McpEditor from './pages/McpEditor.jsx';
import DocsList from './pages/DocsList.jsx';
import DocEditor from './pages/DocEditor.jsx';
import PublicDoc from './pages/PublicDoc.jsx';
import Settings from './pages/Settings.jsx';
import Platform from './pages/Platform.jsx';
import Studio from './pages/Studio.jsx';
import Skills from './pages/Skills.jsx';
import Logs from './pages/Logs.jsx';
import AccessUsers from './platform/access/AccessUsers.jsx';
import AccessRoles from './platform/access/AccessRoles.jsx';

const NAV = [
  { key: '/', icon: <DashboardOutlined />, label: '概览' },
  {
    key: 'group-build',
    icon: <ApiOutlined />,
    label: '接口与集成',
    children: [
      { key: '/apis', label: 'API 管理' },
      { key: '/connectors', label: '连接器' },
      { key: '/auth', label: '认证 SPI' },
      { key: '/servers', label: 'MCP Server' },
    ],
  },
  {
    key: 'group-ai',
    icon: <ExperimentOutlined />,
    label: 'AI 生成',
    children: [
      { key: '/studio', label: '资源生成' },
      { key: '/skills', label: '技能库' },
    ],
  },
  {
    key: 'group-platform',
    icon: <CodeOutlined />,
    label: '平台运维',
    children: [
      { key: '/platform', label: '开放能力' },
      { key: '/logs', label: '调用日志' },
    ],
  },
  {
    key: 'group-access',
    icon: <SafetyCertificateOutlined />,
    label: '权限管理',
    children: [
      { key: '/access/users', icon: <TeamOutlined />, label: '用户管理' },
      { key: '/access/roles', icon: <SafetyCertificateOutlined />, label: '角色权限' },
    ],
  },
  { key: '/docs', icon: <FileTextOutlined />, label: '文档中心' },
  { key: '/settings', icon: <SettingOutlined />, label: '配置中心' },
];

const GROUP_OF = {
  '/apis': 'group-build',
  '/connectors': 'group-build',
  '/auth': 'group-build',
  '/servers': 'group-build',
  '/studio': 'group-ai',
  '/skills': 'group-ai',
  '/platform': 'group-platform',
  '/logs': 'group-platform',
  '/access/users': 'group-access',
  '/access/roles': 'group-access',
};

const NAV_PERMISSION = {
  '/': 'overview:read',
  '/apis': 'api:read',
  '/connectors': 'connector:read',
  '/auth': 'auth-plugin:read',
  '/servers': 'mcp-server:read',
  '/studio': 'session:read',
  '/skills': 'skill:read',
  '/platform': 'overview:read',
  '/logs': 'log:read',
  '/docs': 'doc:read',
  '/settings': 'setting:read',
  '/access/users': 'user:read',
  '/access/roles': 'role:read',
};

function currentPage(pathname) {
  if (pathname === '/') return { key: '/', title: '概览', crumb: '运行状态与最近调用' };
  if (pathname === '/apis/new') return { key: '/apis', title: '新建接口', crumb: 'API 管理' };
  if (/^\/apis\/[^/]+\/detail$/.test(pathname)) return { key: '/apis', title: '接口详情', crumb: 'API 管理 / 详情与示例' };
  if (pathname.startsWith('/apis/')) return { key: '/apis', title: '接口配置', crumb: 'API 管理 / 编辑' };
  if (pathname === '/apis') return { key: '/apis', title: 'API 管理', crumb: 'Mock、脚本与连接器接口' };
  if (pathname === '/connectors/new') return { key: '/connectors', title: '新建连接器', crumb: '连接器' };
  if (pathname.startsWith('/connectors/')) return { key: '/connectors', title: '连接器脚本', crumb: '连接器 / 在线调试' };
  if (pathname === '/connectors') return { key: '/connectors', title: '连接器', crumb: '把任意 HTTP 接口接进来' };
  if (pathname === '/auth/new') return { key: '/auth', title: '新建认证插件', crumb: '认证 SPI' };
  if (pathname.startsWith('/auth/')) return { key: '/auth', title: '认证插件', crumb: '认证 SPI / 在线调试' };
  if (pathname === '/auth') return { key: '/auth', title: '认证 SPI', crumb: '统一认证，可插拔脚本' };
  if (pathname === '/servers/new') return { key: '/servers', title: '新建 MCP Server', crumb: 'MCP' };
  if (pathname.startsWith('/servers/')) return { key: '/servers', title: 'MCP Server 配置', crumb: 'MCP / 工具与认证' };
  if (pathname === '/servers') return { key: '/servers', title: 'MCP Server', crumb: '一个端点，一组工具' };
  if (pathname === '/studio') return { key: '/studio', title: '资源生成', crumb: '技能驱动的 AI 生成与历史会话' };
  if (pathname === '/skills') return { key: '/skills', title: '技能库', crumb: '内置与自定义技能、版本历史' };
  if (pathname === '/platform') return { key: '/platform', title: '开放能力', crumb: '平台 API 与 MCP 规范' };
  if (pathname === '/logs') return { key: '/logs', title: '调用日志', crumb: 'traceId 链路与出入参' };
  if (pathname === '/access/users') return { key: '/access/users', title: '用户管理', crumb: 'OAuth 用户与角色分配' };
  if (pathname === '/access/roles') return { key: '/access/roles', title: '角色权限', crumb: '角色与权限项配置' };
  if (pathname === '/docs/new') return { key: '/docs', title: '新建文档', crumb: '文档中心' };
  if (pathname.startsWith('/docs/')) return { key: '/docs', title: '文档编辑', crumb: '文档中心 / 在线编辑' };
  if (pathname === '/docs') return { key: '/docs', title: '文档中心', crumb: 'Markdown 预览、编辑与发布' };
  if (pathname === '/settings') return { key: '/settings', title: '配置中心', crumb: '全局配置与 Agent Loop 参数' };
  return { key: '', title: 'MockBridge', crumb: '' };
}

const OPENABLE_PAGES = NAV.flatMap((item) =>
  item.children
    ? item.children
        .filter((child) => String(child.key).startsWith('/'))
        .map((child) => ({ key: child.key, label: child.label }))
    : String(item.key).startsWith('/')
      ? [{ key: item.key, label: item.label }]
      : []
);

function tabLabelForPath(pathname) {
  const page = currentPage(pathname);
  const tail = pathname.split('/').filter(Boolean).pop() || '';
  if (/^\/apis\/[^/]+$/.test(pathname)) return `接口配置 · ${tail.slice(-6)}`;
  if (/^\/connectors\/[^/]+$/.test(pathname)) return tail === 'new' ? '新建连接器' : `连接器 · ${tail.slice(-6)}`;
  if (/^\/auth\/[^/]+$/.test(pathname)) return tail === 'new' ? '新建认证插件' : `认证 SPI · ${tail.slice(-6)}`;
  if (/^\/servers\/[^/]+$/.test(pathname)) return tail === 'new' ? '新建 MCP Server' : `MCP · ${tail.slice(-6)}`;
  if (/^\/docs\/[^/]+$/.test(pathname)) return tail === 'new' ? '新建文档' : `文档 · ${tail.slice(-6)}`;
  return page.title;
}

function tabInfoForPath(pathname) {
  return {
    key: pathname,
    path: pathname,
    label: tabLabelForPath(pathname),
  };
}

function readStoredTabs(currentPath) {
  let stored = [];
  try {
    const parsed = JSON.parse(sessionStorage.getItem('mockbridge-workspace-tabs') || '[]');
    if (Array.isArray(parsed)) stored = parsed.filter((item) => item && item.path && item.label);
  } catch {
    stored = [];
  }
  if (!stored.some((item) => item.path === currentPath)) stored.push(tabInfoForPath(currentPath));
  return stored;
}

function AccountMenu() {
  const auth = useAuth();
  const user = auth.user || {};
  const name = user.displayName || user.username || user.sub || '已登录用户';
  const initial = Array.from(name.trim())[0]?.toUpperCase() || 'U';
  const items = [
    {
      key: 'identity',
      disabled: true,
      label: (
        <div className="account-menu-identity">
          <strong>{name}</strong>
          {user.username && <span>用户名：{user.username}</span>}
          <span>手机号：{user.phone || '—'}</span>
          <span>用户标识：{user.sub || '—'}</span>
          {user.tenantId && <span>租户：{user.tenantId}</span>}
          <span>{auth.authDisabled ? '本地认证已关闭' : '灵基 OAuth 已认证'}</span>
        </div>
      ),
    },
    { type: 'divider' },
    {
      key: 'logout',
      danger: true,
      icon: <LogoutOutlined />,
      label: auth.loggingOut ? '正在退出…' : '退出登录',
      onClick: () => auth.logout(),
    },
  ];

  return (
    <Dropdown menu={{ items }} trigger={['click']} placement="bottomRight">
      <button type="button" className="account-chip" aria-label="账号信息与退出登录">
        <span className={`account-status-dot ${auth.authDisabled ? 'warn' : ''}`} />
        <Avatar size={28} className="account-avatar">
          {initial}
        </Avatar>
        <span className="account-copy">
          <span className="account-name">{name}</span>
          <span className="account-meta">{user.phone || (auth.authDisabled ? '认证已关闭' : '已登录')}</span>
        </span>
        <DownOutlined className="account-chevron" />
      </button>
    </Dropdown>
  );
}

function WorkspaceTabs({ tabs, activePath, onOpen, onClose, onReorder, onCloseMany }) {
  const createMenu = {
    items: OPENABLE_PAGES.map((entry) => ({ key: entry.key, label: entry.label })),
    onClick: ({ key }) => onOpen(key),
  };
  const batchMenu = {
    items: [
      { key: 'others', label: '关闭其他页签' },
      { key: 'left', label: '关闭左侧页签' },
      { key: 'right', label: '关闭右侧页签' },
      { type: 'divider' },
      { key: 'all', label: '关闭全部页签', danger: true },
    ],
    onClick: ({ key }) => onCloseMany(key),
  };

  return (
    <div className="workspace-tabs" aria-label="已打开页面">
      <div className="workspace-tab-list">
        {tabs.map((tab, index) => {
          const active = tab.path === activePath;
          return (
            <div
              className={`workspace-tab ${active ? 'active' : ''}`}
              key={tab.path}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = 'move';
                event.dataTransfer.setData('text/plain', tab.path);
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event) => {
                event.preventDefault();
                const sourcePath = event.dataTransfer.getData('text/plain');
                if (sourcePath && sourcePath !== tab.path) onReorder(sourcePath, tab.path);
              }}
              title={index === 0 ? '拖动可调整页签顺序' : tab.label}
            >
              <button type="button" className="workspace-tab-main" onClick={() => onOpen(tab.path)}>
                {tab.label}
              </button>
              <button
                type="button"
                className="workspace-tab-close"
                aria-label={`关闭 ${tab.label}`}
                onClick={(event) => {
                  event.stopPropagation();
                  onClose(tab.path);
                }}
              >
                <CloseOutlined />
              </button>
            </div>
          );
        })}
      </div>
      <Dropdown menu={createMenu} trigger={['click']} placement="bottomLeft">
        <Button
          type="text"
          size="small"
          className="workspace-tab-add"
          icon={<PlusOutlined />}
          aria-label="打开页面"
        />
      </Dropdown>
      <Dropdown menu={batchMenu} trigger={['click']} placement="bottomLeft">
        <Button
          type="text"
          size="small"
          className="workspace-tab-add"
          icon={<MoreOutlined />}
          aria-label="批量关闭页签"
        />
      </Dropdown>
    </div>
  );
}

function AdminLayout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const { isDark } = useThemeMode();
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [openKeys, setOpenKeys] = useState([]);
  const [tabs, setTabs] = useState(() => readStoredTabs(location.pathname));
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const publicMeta = useApi(() => api.get('/public/meta'), []);

  const page = useMemo(() => currentPage(location.pathname), [location.pathname]);
  const skillCount = meta.data?.counts?.skills;
  const navItems = useMemo(
    () =>
      NAV.map((item) => {
        if (!item.children) {
          return !NAV_PERMISSION[item.key] || auth.hasPermission(NAV_PERMISSION[item.key]) ? item : null;
        }
        const children = item.children
          .filter((child) => !NAV_PERMISSION[child.key] || auth.hasPermission(NAV_PERMISSION[child.key]))
          .map((child) =>
            child.key === '/skills'
              ? {
                  ...child,
                  label: (
                    <span
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        width: '100%',
                      }}
                    >
                      <span>{child.label}</span>
                      <span className="nav-count">{skillCount ?? 7}</span>
                    </span>
                  ),
                }
              : child
          );
        return children.length ? { ...item, children } : null;
      }).filter(Boolean),
    [skillCount, auth]
  );
  const baseUrl = meta.data?.directBaseUrl || PUBLIC_BASE_URL;
  const port = meta.data?.port || 28790;
  const firstDoc = publicMeta.data?.docs?.[0]?.slug;

  useEffect(() => {
    const next = tabInfoForPath(location.pathname);
    setTabs((current) => {
      const existing = current.findIndex((tab) => tab.path === next.path);
      if (existing >= 0) {
        if (current[existing].label === next.label) return current;
        const copy = current.slice();
        copy[existing] = next;
        return copy;
      }
      return [...current, next];
    });
  }, [location.pathname]);

  useEffect(() => {
    try {
      sessionStorage.setItem('mockbridge-workspace-tabs', JSON.stringify(tabs));
    } catch {
      /* ignore unavailable storage */
    }
  }, [tabs]);

  useEffect(() => {
    setOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
    const group = GROUP_OF[page.key];
    setOpenKeys(group ? [group] : []);
  }, [location.pathname, page.key]);

  useEffect(() => {
    document.title = `${page.title} · MockBridge`;
  }, [page.title]);

  const closeWorkspaceTab = (path) => {
    const index = tabs.findIndex((tab) => tab.path === path);
    const remaining = tabs.filter((tab) => tab.path !== path);
    if (path === location.pathname) {
      const fallback = remaining[Math.max(0, index - 1)] || remaining[0];
      navigate(fallback?.path || '/');
    }
    setTabs(remaining);
  };

  const reorderWorkspaceTabs = (sourcePath, targetPath) => {
    setTabs((current) => {
      const sourceIndex = current.findIndex((tab) => tab.path === sourcePath);
      const targetIndex = current.findIndex((tab) => tab.path === targetPath);
      if (sourceIndex < 0 || targetIndex < 0 || sourceIndex === targetIndex) return current;
      const next = current.slice();
      const [moved] = next.splice(sourceIndex, 1);
      next.splice(targetIndex, 0, moved);
      return next;
    });
  };

  const closeManyWorkspaceTabs = (mode) => {
    const activeIndex = tabs.findIndex((tab) => tab.path === location.pathname);
    let next = tabs;
    if (mode === 'others') {
      next = tabs.filter((tab) => tab.path === location.pathname);
    } else if (mode === 'left') {
      next = activeIndex < 0 ? tabs : tabs.slice(activeIndex);
    } else if (mode === 'right') {
      next = activeIndex < 0 ? tabs : tabs.slice(0, activeIndex + 1);
    } else if (mode === 'all') {
      next = [];
    }
    if (!next.length) {
      navigate('/');
      setTabs([tabInfoForPath('/')]);
      return;
    }
    if (!next.some((tab) => tab.path === location.pathname)) navigate(next[0].path);
    setTabs(next);
  };

  return (
    <div className="app-shell">
      <aside className={`sider ${open ? 'open' : ''}`}>
        <div className="sider-brand">
          <span className="brand-mark">
            <BrandMark />
          </span>
          <div>
            <div className="brand-name">MockBridge</div>
            <div className="brand-sub">集成 Mock 工具平台</div>
          </div>
        </div>
        <div className="sider-caption">工作台</div>
        <Menu
          theme={isDark ? 'dark' : 'light'}
          mode="inline"
          selectedKeys={[page.key]}
          openKeys={openKeys}
          onOpenChange={setOpenKeys}
          items={navItems}
          onClick={({ key }) => {
            if (String(key).startsWith('/')) navigate(key);
          }}
          style={{ flex: 1, overflowY: 'auto' }}
        />
        <div className="runtime-card">
          <div className="runtime-line">
            <span className="pulse-dot" />
            <span>网关运行中</span>
            <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ink-400)' }}>v{meta.data?.version || '1.0.0'}</span>
          </div>
          <div className="runtime-meta">
            {baseUrl}
            <br />
            端口 {port} · 脚本沙箱就绪
          </div>
        </div>
      </aside>

      <div className={`sider-scrim ${open ? 'show' : ''}`} onClick={() => setOpen(false)} role="presentation" />

      <div className="main">
        <header className="topbar">
          <button type="button" className="mobile-toggle" onClick={() => setOpen((v) => !v)} aria-label="打开导航">
            <MenuOutlined />
          </button>
          <span className="topbar-title">{page.title}</span>
          <span className="topbar-sep">/</span>
          <span className="topbar-crumb">{page.crumb}</span>
          <div className="topbar-spacer" />
          <Tooltip title="网关地址，派生自当前环境">
            <span className="endpoint-pill">
              <span className="dot" />
              <code>{baseUrl}</code>
              <CopyButton text={baseUrl} type="icon" />
            </span>
          </Tooltip>
          <ThemeToggle />
          <Button
            className="public-doc-button"
            icon={<BookOutlined />}
            href={firstDoc ? appPath(`/p/${firstDoc}`) : appPath('/p/quick-start')}
            target="_blank"
            rel="noreferrer"
          >
            公开文档
          </Button>
          <AccountMenu />
        </header>
        <WorkspaceTabs
          tabs={tabs}
          activePath={location.pathname}
          onOpen={(path) => navigate(path)}
          onClose={closeWorkspaceTab}
          onReorder={reorderWorkspaceTabs}
          onCloseMany={closeManyWorkspaceTabs}
        />
        {children}
      </div>
    </div>
  );
}

function NotFound() {
  return (
    <div className="page">
      <div className="empty-state">
        <div className="title">页面不存在</div>
        <div className="desc">这个地址没有对应的管理页面。</div>
        <Link to="/">
          <Button type="primary">回到概览</Button>
        </Link>
      </div>
    </div>
  );
}

export default function App() {
  const location = useLocation();
  const auth = useAuth();

  useEffect(() => {
    if (!auth.loading && !auth.authenticated) {
      window.location.replace(appPath('/login.html'));
    }
  }, [auth.loading, auth.authenticated]);

  if (location.pathname === '/p' || location.pathname.startsWith('/p/')) {
    return (
      <Routes>
        <Route path="/p/:slug" element={<PublicDoc />} />
        <Route path="/p" element={<PublicDoc />} />
      </Routes>
    );
  }

  if (auth.loading) return <AuthLoading />;

  if (!auth.authenticated) {
    return <AuthLoading />;
  }

  return (
    <AdminLayout>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/apis" element={<ApiList />} />
        <Route path="/apis/new" element={<ApiEditor />} />
        <Route path="/apis/:id/detail" element={<ApiDetail />} />
        <Route path="/apis/:id" element={<ApiEditor />} />
        <Route path="/connectors" element={<Connectors />} />
        <Route path="/connectors/new" element={<ConnectorEditor />} />
        <Route path="/connectors/:id" element={<ConnectorEditor />} />
        <Route path="/auth" element={<AuthPlugins />} />
        <Route path="/auth/new" element={<AuthEditor />} />
        <Route path="/auth/:id" element={<AuthEditor />} />
        <Route path="/servers" element={<McpServers />} />
        <Route path="/servers/new" element={<McpEditor />} />
        <Route path="/servers/:id" element={<McpEditor />} />
        <Route path="/studio" element={<Studio />} />
        <Route path="/skills" element={<Skills />} />
        <Route path="/platform" element={<Platform />} />
        <Route path="/logs" element={<Logs />} />
        <Route path="/access/users" element={<AccessUsers />} />
        <Route path="/access/roles" element={<AccessRoles />} />
        <Route path="/docs" element={<DocsList />} />
        <Route path="/docs/new" element={<DocEditor />} />
        <Route path="/docs/:id" element={<DocEditor />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AdminLayout>
  );
}
