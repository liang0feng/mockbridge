import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { App as AntApp, Button, Collapse, Spin, Table, Tag, Tooltip } from 'antd';
import {
  ArrowLeftOutlined,
  CheckOutlined,
  CopyOutlined,
  LoadingOutlined,
  MoonOutlined,
  PlusOutlined,
  RightOutlined,
  SunOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { copyToClipboard, formatTime } from '../api.js';
import { useThemeMode } from '../theme-context.jsx';

export function BrandMark({ size = 22 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 18V7M19 18V7M5 10.5c3.5-3.5 10.5-3.5 14 0" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="5" cy="18" r="2" fill="currentColor" />
      <circle cx="19" cy="18" r="2" fill="currentColor" />
    </svg>
  );
}

export function ThemeToggle({ className = '' }) {
  const { isDark, toggleMode } = useThemeMode();
  return (
    <Tooltip title={isDark ? '切换到浅色主题' : '切换到深色主题'}>
      <Button
        type="text"
        className={`theme-toggle ${className}`}
        icon={isDark ? <SunOutlined /> : <MoonOutlined />}
        aria-label={isDark ? '切换到浅色主题' : '切换到深色主题'}
        onClick={toggleMode}
      />
    </Tooltip>
  );
}

export function PageHeader({ title, description, actions, backTo, backLabel = '返回' }) {
  return (
    <div className="page-head">
      <div style={{ minWidth: 0 }}>
        {backTo && (
          <Link to={backTo} className="back-link">
            <ArrowLeftOutlined /> {backLabel}
          </Link>
        )}
        <h1 className="page-title">{title}</h1>
        {description && <p className="page-desc">{description}</p>}
      </div>
      {actions && <div className="page-actions">{actions}</div>}
    </div>
  );
}

const TABLE_PAGE_SIZE_OPTIONS = ['20', '50', '100', '200'];

function applyColumnEllipsis(columns = []) {
  return columns.map((column) => {
    const hasChildren = Array.isArray(column.children) && column.children.length > 0;
    const isActionColumn = column.key === 'actions' || column.title === '' || column.title === undefined;
    return {
      ...column,
      ellipsis:
        column.ellipsis === false || isActionColumn
          ? column.ellipsis
          : column.ellipsis || { showTitle: true },
      children: hasChildren ? applyColumnEllipsis(column.children) : column.children,
    };
  });
}

export function DataTable({ columns, pagination, scroll, className = '', tableLayout = 'fixed', ...rest }) {
  const safeColumns = useMemo(() => applyColumnEllipsis(columns), [columns]);
  const safePagination = useMemo(() => {
    const configured = pagination && typeof pagination === 'object' ? pagination : {};
    const { pageSize, defaultPageSize, ...restPagination } = configured;
    return {
      ...restPagination,
      defaultPageSize: pageSize ?? defaultPageSize ?? 50,
      pageSizeOptions: configured.pageSizeOptions || TABLE_PAGE_SIZE_OPTIONS,
      showSizeChanger: configured.showSizeChanger !== false,
      showTotal: configured.showTotal || ((total, range) => `${range[0]}-${range[1]} / 共 ${total} 条`),
    };
  }, [pagination]);
  const safeScroll = useMemo(() => {
    if (!scroll) return undefined;
    const { x, ...verticalScroll } = scroll;
    return Object.keys(verticalScroll).length ? verticalScroll : undefined;
  }, [scroll]);

  return (
    <Table
      {...rest}
      className={`data-table ${className}`.trim()}
      columns={safeColumns}
      pagination={safePagination}
      scroll={safeScroll}
      tableLayout={tableLayout}
    />
  );
}

export function BasicInfoCollapse({
  title = '基本信息',
  summary,
  meta,
  tags = [],
  children,
  defaultOpen = false,
  className = '',
}) {
  return (
    <Collapse
      className={`compact-basic-collapse ${className}`.trim()}
      defaultActiveKey={defaultOpen ? ['basic'] : []}
      items={[
        {
          key: 'basic',
          forceRender: true,
          label: (
            <div className="compact-basic-head">
              <span className="compact-basic-kicker">{title}</span>
              {summary && <span className="compact-basic-summary">{summary}</span>}
              {meta && <span className="compact-basic-meta">{meta}</span>}
              {tags.length > 0 && (
                <span className="compact-basic-tags">
                  {tags.slice(0, 4).map((tag) => (
                    <Tag key={tag.key || tag.label} color={tag.color} bordered={false}>
                      {tag.label}
                    </Tag>
                  ))}
                  {tags.length > 4 && <span className="faint small">+{tags.length - 4}</span>}
                </span>
              )}
            </div>
          ),
          children,
        },
      ]}
    />
  );
}

export function FormGrid({ columns = 2, className = '', children }) {
  return <div className={`form-grid form-grid-${columns} ${className}`.trim()}>{children}</div>;
}

export function Panel({ title, sub, extra, children, flush = false, actions, className = '', style }) {
  return (
    <section className={`panel ${className}`} style={style}>
      {(title || extra || actions) && (
        <div className="panel-head">
          <div>
            <div className="panel-title">
              {title}
              {sub && <span className="panel-sub">{sub}</span>}
            </div>
          </div>
          <div className="toolbar">
            {extra}
            {actions}
          </div>
        </div>
      )}
      <div className={`panel-body ${flush ? 'flush' : ''}`}>{children}</div>
    </section>
  );
}

export function MethodBadge({ method = 'GET' }) {
  const m = String(method || 'GET').toUpperCase();
  return <span className={`method method-${m}`}>{m}</span>;
}

export function StatusDot({ status }) {
  const s = Number(status);
  const cls = Number.isFinite(s) ? (s < 400 ? 'ok' : s < 500 ? 'warn' : 'err') : status ? 'ok' : '';
  return <span className={`status-dot ${cls}`} />;
}

export function HttpStatus({ status }) {
  return (
    <span className="chip mono">
      <StatusDot status={status} />
      {status}
    </span>
  );
}

export function CopyButton({ text, label, className = '', type = 'text' }) {
  const { message } = AntApp.useApp();
  const [done, setDone] = useState(false);

  const onCopy = async (e) => {
    e?.stopPropagation?.();
    const ok = await copyToClipboard(text ?? '');
    if (ok) {
      setDone(true);
      message.success('已复制');
      setTimeout(() => setDone(false), 1400);
    } else {
      message.error('复制失败，请手动选择文本');
    }
  };

  if (type === 'icon') {
    return (
      <Tooltip title="复制">
        <button type="button" className={`copy-btn ${className}`} onClick={onCopy} aria-label="复制">
          {done ? <CheckOutlined /> : <CopyOutlined />}
        </button>
      </Tooltip>
    );
  }

  return (
    <Button size="small" icon={done ? <CheckOutlined /> : <CopyOutlined />} onClick={onCopy} className={className}>
      {label || '复制'}
    </Button>
  );
}

export function CopyBlock({ code, label = 'bash', extra }) {
  return (
    <div className="code-block">
      <div className="code-head">
        <span>{label}</span>
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
          {extra}
          <CopyButton text={code} type="icon" />
        </span>
      </div>
      <pre className="code-body">{code}</pre>
    </div>
  );
}

export function EmptyState({ title, desc, action, icon }) {
  return (
    <div className="empty-state">
      {icon}
      <div className="title">{title}</div>
      {desc && <div className="desc">{desc}</div>}
      {action}
    </div>
  );
}

export function JsonPreview({ value, empty = '暂无内容' }) {
  if (value === undefined || value === null) return <div className="hint">{empty}</div>;
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2);
  return <pre className="json-preview">{text}</pre>;
}

export function ResultConsole({ result, error, loading, title = '运行结果', emptyText = '还没有运行记录，点击上方按钮试一次。' }) {
  if (loading) {
    return (
      <div className="console">
        <div className="console-head">
          <span>{title}</span>
          <span className="console-status">
            <LoadingOutlined /> 执行中
          </span>
        </div>
        <div className="console-empty">正在执行脚本 / 调用接口…</div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="console">
        <div className="console-head">
          <span>{title}</span>
          <span className="console-status" style={{ color: 'var(--err)' }}>
            请求失败
          </span>
        </div>
        <pre className="console-pre" style={{ color: 'var(--err)' }}>
          {error}
        </pre>
      </div>
    );
  }

  if (!result) {
    return (
      <div className="console">
        <div className="console-head">
          <span>{title}</span>
          <span className="console-status">待运行</span>
        </div>
        <div className="console-empty">{emptyText}</div>
      </div>
    );
  }

  const status = result.status ?? (result.ok === false ? 500 : 200);
  const logs = Array.isArray(result.logs) ? result.logs : [];
  const hasBody = Object.prototype.hasOwnProperty.call(result, 'body');
  const payload = hasBody
    ? result.body
    : result.identity !== undefined
      ? { identity: result.identity, message: result.message || '认证通过' }
      : result;
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);

  return (
    <div className="console">
      <div className="console-head">
        <span>{title}</span>
        <span className="console-status">
          <StatusDot status={status} />
          <span>{status}</span>
          {result.ms !== undefined && <span style={{ color: 'var(--ink-400)' }}>{result.ms}ms</span>}
          {result.upstreamStatus !== undefined && (
            <span style={{ color: 'var(--ink-400)' }}>上游 {result.upstreamStatus}</span>
          )}
          {result.ok === false && <span style={{ color: 'var(--err)' }}>失败</span>}
        </span>
      </div>
      {(result.message || result.error) && (
        <div style={{ padding: '8px 12px', color: 'var(--err)', fontSize: 12, borderBottom: '1px solid var(--line)' }}>
          {result.message || result.error}
        </div>
      )}
      {logs.length > 0 && (
        <ul className="console-logs">
          {logs.map((line, i) => (
            <li key={i}>{String(line)}</li>
          ))}
        </ul>
      )}
      <pre className="console-pre">{text}</pre>
    </div>
  );
}

export function StatStrip({ items }) {
  return (
    <div className="stat-strip">
      {items.map((item) => (
        <div className="stat" key={item.label}>
          <div className="stat-value">{item.value}</div>
          <div className="stat-label">
            {item.label}
            {item.hint && <span className="faint">{item.hint}</span>}
          </div>
          {item.foot && <div className="stat-foot">{item.foot}</div>}
        </div>
      ))}
    </div>
  );
}

export function RelativeTime({ value }) {
  if (!value) return <span className="faint">—</span>;
  return (
    <Tooltip title={formatTime(value)}>
      <span>{dayjs(value).fromNow()}</span>
    </Tooltip>
  );
}

export function LoadingBlock({ text = '加载中…' }) {
  return (
    <div style={{ display: 'grid', placeItems: 'center', padding: '80px 0', color: 'var(--faint)', gap: 12 }}>
      <Spin />
      <span style={{ fontSize: 12 }}>{text}</span>
    </div>
  );
}

export function AddButton({ children, ...rest }) {
  return (
    <Button type="primary" icon={<PlusOutlined />} {...rest}>
      {children}
    </Button>
  );
}

export function ArrowLink({ to, children }) {
  return (
    <Link to={to} className="link-arrow">
      {children} <RightOutlined style={{ fontSize: 10 }} />
    </Link>
  );
}
