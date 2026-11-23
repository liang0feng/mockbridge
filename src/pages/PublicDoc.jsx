import React, { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Spin } from 'antd';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import { MarkdownPreview } from '../components/Markdown.jsx';

function Mark() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 18V7M19 18V7M5 10.5c3.5-3.5 10.5-3.5 14 0" stroke="#FFC53D" strokeWidth="1.9" strokeLinecap="round" />
      <circle cx="5" cy="18" r="2" fill="#FFC53D" />
      <circle cx="19" cy="18" r="2" fill="#FFC53D" />
    </svg>
  );
}

function Shell({ children, docs = [], activeSlug }) {
  const meta = useApi(() => api.get('/public/meta'), []);
  return (
    <div className="doc-shell">
      <header className="doc-topbar">
        <Link to="/" className="doc-brand">
          <span className="mark">
            <Mark />
          </span>
          {meta.data?.siteName || 'MockBridge'}
        </Link>
        <span className="faint small">文档中心</span>
        <div style={{ flex: 1 }} />
        <Button size="small" href="/" type="text">
          返回管理台
        </Button>
      </header>
      <div className="doc-layout">
        <aside className="doc-nav">
          <div className="doc-nav-title">已上线文档</div>
          <div className="doc-nav-list">
            {docs.map((doc) => (
              <Link key={doc.slug} to={`/p/${doc.slug}`} className={doc.slug === activeSlug ? 'active' : ''}>
                {doc.title}
              </Link>
            ))}
            {!docs.length && <span className="hint">暂无已发布文档</span>}
          </div>
        </aside>
        {children}
      </div>
    </div>
  );
}

export default function PublicDoc() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const meta = useApi(() => api.get('/public/meta'), []);
  const doc = useApi(() => (slug ? api.get(`/public/docs/${slug}`) : Promise.resolve(null)), [slug]);

  useEffect(() => {
    if (!slug && meta.data?.docs?.length) {
      navigate(`/p/${meta.data.docs[0].slug}`, { replace: true });
    }
  }, [slug, meta.data, navigate]);

  useEffect(() => {
    if (doc.data?.title) document.title = `${doc.data.title} · ${doc.data.siteName || 'MockBridge'}`;
  }, [doc.data]);

  if (!slug) {
    return (
      <Shell docs={meta.data?.docs || []}>
        <div className="doc-article">
          <div className="doc-reader-empty">
            {meta.loading ? <Spin /> : '还没有已上线文档，去管理台发布一篇。'}
          </div>
        </div>
      </Shell>
    );
  }

  if (doc.loading) {
    return (
      <Shell docs={meta.data?.docs || []} activeSlug={slug}>
        <div className="doc-article">
          <div className="doc-reader-empty">
            <Spin />
          </div>
        </div>
      </Shell>
    );
  }

  if (doc.error || !doc.data) {
    return (
      <Shell docs={meta.data?.docs || []} activeSlug={slug}>
        <div className="doc-article">
          <div className="doc-reader-empty">
            <div style={{ fontSize: 18, fontWeight: 600, color: 'var(--text)', marginBottom: 8 }}>
              文档不存在或尚未上线
            </div>
            <div style={{ marginBottom: 20 }}>{doc.error || '请确认链接是否正确，或先在管理台发布文档。'}</div>
            <div className="row" style={{ justifyContent: 'center' }}>
              <Button type="primary" onClick={() => navigate('/docs')}>
                去文档中心
              </Button>
              <Button onClick={() => navigate('/')}>回到概览</Button>
            </div>
          </div>
        </div>
      </Shell>
    );
  }

  const data = doc.data;

  return (
    <Shell docs={meta.data?.docs || []} activeSlug={slug}>
      <article className="doc-article">
        <div className="doc-article-head">
          <h1 className="doc-article-title">{data.title}</h1>
          {data.summary && <p className="page-desc" style={{ maxWidth: 640 }}>{data.summary}</p>}
          <div className="doc-article-meta">
            <span>发布于 {formatTime(data.publishedAt || data.updatedAt)}</span>
            <span>·</span>
            <span>更新于 {formatTime(data.updatedAt)}</span>
            <span>·</span>
            <span>{data.siteName || 'MockBridge'}</span>
          </div>
        </div>
        <MarkdownPreview content={data.content} />
      </article>
    </Shell>
  );
}