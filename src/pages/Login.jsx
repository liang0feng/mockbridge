import React from 'react';
import { Alert, Button, Tag } from 'antd';
import { LoginOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { Navigate, useLocation } from 'react-router-dom';
import { normalizeReturnTo, useAuth } from '../auth.jsx';
import { BrandMark, ThemeToggle } from '../components/index.jsx';

const ERROR_TEXT = {
  access_denied: '你取消了灵基账号授权。',
  invalid_state: '登录请求已失效，请重新发起登录。',
  missing_code: '授权回调缺少必要参数，请重新登录。',
  oauth_not_configured: '服务端尚未完成灵基 OAuth 配置。',
  oauth_failed: '灵基账号认证未完成，请稍后重试。',
};

export default function Login() {
  const auth = useAuth();
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const returnTo = normalizeReturnTo(
    params.get('returnTo') ||
      (location.pathname === '/login'
        ? '/'
        : `${location.pathname}${location.search}${location.hash}`)
  );
  const errorCode = params.get('error');
  const errorText =
    params.get('error_description') ||
    ERROR_TEXT[errorCode] ||
    (errorCode ? '登录失败，请重新尝试。' : '');
  const requestError = auth.error && !errorText ? auth.error : '';

  if (auth.authenticated) return <Navigate to={returnTo} replace />;

  return (
    <div className="login-page">
      <header className="login-header">
        <div className="login-brand">
          <span className="login-brand-mark">
            <BrandMark size={24} />
          </span>
          <div>
            <div className="login-brand-name">{auth.siteName || 'IaaS Mock Studio'}</div>
            <div className="login-brand-sub">集成 Mock 工具平台</div>
          </div>
        </div>
        <div className="login-header-actions">
          <ThemeToggle />
          <Tag bordered={false} className="login-product-tag">
            管理控制台
          </Tag>
        </div>
      </header>

      <main className="login-main">
        <section className="login-intro">
          <div className="login-kicker">IDENTITY CHECK</div>
          <h1>验证身份后进入工作台</h1>
          <p>
            管理页面、配置与平台管理 API 使用灵基 OAuth 2.0 登录。API 网关和 MCP
            开放端点继续使用各自原有的认证插件。
          </p>
          <div className="login-facts">
            <div>
              <SafetyCertificateOutlined />
              <span>服务端授权码模式</span>
            </div>
            <div>
              <span className="login-fact-index">01</span>
              <span>Cookie 会话不暴露访问令牌</span>
            </div>
            <div>
              <span className="login-fact-index">02</span>
              <span>退出登录仅清理当前平台会话</span>
            </div>
          </div>
        </section>

        <section className="login-panel" aria-labelledby="login-title">
          <div className="login-panel-head">
            <span className="login-panel-icon">
              <SafetyCertificateOutlined />
            </span>
            <div>
              <h2 id="login-title">登录管理台</h2>
              <p>使用灵基统一账号完成身份验证</p>
            </div>
          </div>

          {(errorText || requestError) && (
            <Alert
              type="error"
              showIcon
              message={errorText || requestError}
              className="login-alert"
            />
          )}

          {!auth.configured && (
            <Alert
              type="warning"
              showIcon
              className="login-alert"
              message="服务端认证未配置"
              description={
                auth.missingConfig.length
                  ? `缺少环境变量：${auth.missingConfig.join('、')}`
                  : '请检查灵基 OAuth 环境变量和服务端启动日志。'
              }
            />
          )}

          <Button
            type="primary"
            size="large"
            icon={<LoginOutlined />}
            block
            disabled={!auth.configured}
            onClick={() => auth.login({ returnTo })}
            className="login-submit"
          >
            使用灵基账号登录
          </Button>

          <div className="login-panel-foot">
            <span>授权完成后自动返回当前页面</span>
            <span className="login-lock">OAuth 2.0</span>
          </div>
        </section>
      </main>

      <footer className="login-footer">
        <span>{auth.siteName || 'IaaS Mock Studio'}</span>
        <span>管理入口 · 统一身份认证</span>
      </footer>
    </div>
  );
}
