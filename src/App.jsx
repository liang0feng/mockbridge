import React, { useEffect, useMemo, useState } from 'react';
import { Routes, Route, useLocation, useNavigate, Link } from 'react-router-dom';
import { Button, Menu, Tooltip } from 'antd';
import {
  ApiOutlined,
  BookOutlined,
  CodeOutlined,
  DashboardOutlined,
  ExperimentOutlined,
  FileTextOutlined,
  MenuOutlined,
  SettingOutlined,
} from '@ant-design/icons';
import { api } from './api.js';
import { useApi } from './hooks.js';
import { CopyButton } from './components/index.jsx';
import Overview from './pages/Overview.jsx';
import ApiList from './pages/ApiList.jsx';
import ApiEditor from './pages/ApiEditor.jsx';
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
};

function BrandMark() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 18V7M19 18V7M5 10.5c3.5-3.5 10.5-3.5 14 0" stroke="#FFC53D" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="5" cy="18" r="2" fill="#FFC53D" />
      <circle cx="19" cy="18" r="2" fill="#FFC53D" />
    </svg>
  );
}

function currentPage(pathname) {
  if (pathname === '/') return { key: '/', title: '概览', crumb: '运行状态与最近调用' };
  if (pathname === '/apis/new') return { key: '/apis', title: '新建接口', crumb: 'API 管理' };
  if (pathname.startsWith('/apis/')) return { key: '/apis', title: '接口配置', crumb: 'API 管理 / 编辑' };
  if (pathname === '/apis') return { key: '/apis', title: 'API 管理', crumb: 'Mock 与连接器接口' };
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
  if (pathname === '/docs/new') return { key: '/docs', title: '新建文档', crumb: '文档中心' };
  if (pathname.startsWith('/docs/')) return { key: '/docs', title: '文档编辑', crumb: '文档中心 / 在线编辑' };
  if (pathname === '/docs') return { key: '/docs', title: '文档中心', crumb: 'Markdown 预览、编辑与发布' };
  if (pathname === '/settings') return { key: '/settings', title: '配置中心', crumb: '全局配置与 Agent Loop 参数' };
  return { key: '', title: 'MockBridge', crumb: '' };
}

function AdminLayout({ children }) {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [openKeys, setOpenKeys] = useState([]);
  const meta = useApi(() => api.get('/platform/v1/meta'), []);
  const publicMeta = useApi(() => api.get('/public/meta'), []);

  const page = useMemo(() => currentPage(location.pathname), [location.pathname]);
  const skillCount = meta.data?.counts?.skills;
  const navItems = useMemo(
    () =>
      NAV.map((item) => {
        if (!item.children) return item;
        return {
          ...item,
          children: item.children.map((child) =>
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
                      <span className="nav-count">{skillCount ?? 6}</span>
                    </span>
                  ),
                }
              : child
          ),
        };
      }),
    [skillCount]
  );
  const baseUrl = meta.data?.directBaseUrl || 'http://localhost:8790';
  const port = meta.data?.port || 8790;
  const firstDoc = publicMeta.data?.docs?.[0]?.slug;

  useEffect(() => {
    setOpen(false);
    window.scrollTo({ top: 0, behavior: 'instant' });
    const group = GROUP_OF[page.key];
    setOpenKeys(group ? [group] : []);
  }, [location.pathname, page.key]);

  useEffect(() => {
    document.title = `${page.title} · MockBridge`;
  }, [page.title]);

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
          theme="dark"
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
            <span style={{ marginLeft: 'auto', fontSize: 10.5, color: '#7F90A6' }}>v{meta.data?.version || '1.0.0'}</span>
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
          <Button icon={<BookOutlined />} href={firstDoc ? `/p/${firstDoc}` : '/p/quick-start'} target="_blank" rel="noreferrer">
            公开文档
          </Button>
        </header>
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

  if (location.pathname === '/p' || location.pathname.startsWith('/p/')) {
    return (
      <Routes>
        <Route path="/p/:slug" element={<PublicDoc />} />
        <Route path="/p" element={<PublicDoc />} />
      </Routes>
    );
  }

  return (
    <AdminLayout>
      <Routes>
        <Route path="/" element={<Overview />} />
        <Route path="/apis" element={<ApiList />} />
        <Route path="/apis/new" element={<ApiEditor />} />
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
        <Route path="/docs" element={<DocsList />} />
        <Route path="/docs/new" element={<DocEditor />} />
        <Route path="/docs/:id" element={<DocEditor />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AdminLayout>
  );
}