import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { App as AntApp, Button, Spin, Tooltip } from 'antd';
import {
  ArrowLeftOutlined,
  CheckOutlined,
  CopyOutlined,
  LoadingOutlined,
  PlusOutlined,
  RightOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { copyToClipboard, formatTime } from '../api.js';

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
          <span className="console-status" style={{ color: '#FFB4B4' }}>
            请求失败
          </span>
        </div>
        <pre className="console-pre" style={{ color: '#FFB4B4' }}>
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
          {result.ms !== undefined && <span style={{ color: '#7F90A6' }}>{result.ms}ms</span>}
          {result.upstreamStatus !== undefined && (
            <span style={{ color: '#7F90A6' }}>上游 {result.upstreamStatus}</span>
          )}
          {result.ok === false && <span style={{ color: '#FFB4B4' }}>失败</span>}
        </span>
      </div>
      {(result.message || result.error) && (
        <div style={{ padding: '9px 14px', color: '#FFB4B4', fontSize: 12, borderBottom: '1px solid #1E3149' }}>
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