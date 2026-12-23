import React, { useEffect } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Button, Spin } from 'antd';
import { api, formatTime } from '../api.js';
import { useApi } from '../hooks.js';
import { MarkdownPreview } from '../components/Markdown.jsx';
import { BrandMark, ThemeToggle } from '../components/index.jsx';
import DocPreview from '../modules/document/DocPreview.jsx';

function Shell({ children, docs = [], activeSlug }) {
  const meta = useApi(() => api.get('/public/meta'), []);
  return (
    <div className="doc-shell">
      <header className="doc-topbar">
        <Link to="/" className="doc-brand">
          <span className="mark">
            <BrandMark size={15} />
          </span>
          {meta.data?.siteName || 'MockBridge'}
        </Link>
        <span className="faint small">文档中心</span>
        <div style={{ flex: 1 }} />
        <ThemeToggle />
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
        {data.editMode === 'preview-only' ? (
          data.allowPublicPreview ? (
            <DocPreview doc={data} height={760} />
          ) : (
            <div className="callout">该复杂格式文档未开启公开预览，请联系文档维护人员。</div>
          )
        ) : data.format === 'md' ? (
          <MarkdownPreview content={data.content} />
        ) : (
          <pre className="json-preview" style={{ whiteSpace: 'pre-wrap' }}>{data.content}</pre>
        )}
      </article>
    </Shell>
  );
}
