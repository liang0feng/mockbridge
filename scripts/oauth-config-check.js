#!/usr/bin/env node
import { envInfo } from '../server/env-bootstrap.js';

const mainClientId = String(process.env.LINGEE_CLIENT_ID || '').trim();
const mainSecret = String(process.env.LINGEE_CLIENT_SECRET || '').trim();
const browserRedirect = String(process.env.LINGEE_REDIRECT_URI || '').trim();
const configuredWebviewClientId = String(process.env.LINGEE_WEBVIEW_CLIENT_ID || '').trim();
const configuredWebviewSecret = String(process.env.LINGEE_WEBVIEW_CLIENT_SECRET || '').trim();
const webviewClientId = configuredWebviewClientId || mainClientId;
const webviewSecret =
  webviewClientId === mainClientId ? configuredWebviewSecret || mainSecret : configuredWebviewSecret;
const webviewRedirect = String(
  process.env.LINGEE_WEBVIEW_REDIRECT_URI || process.env.MOCKBRIDGE_PUBLIC_BASE_URL || ''
).trim();

function line(label, value) {
  console.log(`${label.padEnd(24)} ${value || '(未配置)'}`);
}

console.log('=== MockBridge OAuth effective config ===');
line('mode', envInfo.mode);
line('files', envInfo.files.map((file) => file.split(/[\\/]/).pop()).join(', '));
line('browser client_id', mainClientId);
line('browser client_secret', mainSecret ? '已配置（不显示）' : '未配置');
line('browser redirect_uri', browserRedirect);
line('webview client_id', webviewClientId);
line('webview client_secret', webviewSecret ? '已配置（不显示）' : '未配置');
line('webview redirect_uri', webviewRedirect);
line('webview client mode', webviewClientId === mainClientId ? '与浏览器登录共用' : '独立客户端');

const problems = [];
const warnings = [];
if (!mainClientId) problems.push('缺少 LINGEE_CLIENT_ID');
if (!mainSecret) problems.push('缺少 LINGEE_CLIENT_SECRET');
if (!browserRedirect) problems.push('缺少 LINGEE_REDIRECT_URI');
if (!webviewClientId) problems.push('缺少 WebView client_id');
if (webviewClientId !== mainClientId && !webviewSecret) {
  warnings.push('WebView 使用独立 client_id，但未配置 LINGEE_WEBVIEW_CLIENT_SECRET；仅公共客户端可留空');
}

if (warnings.length) {
  console.warn('\n提示：');
  for (const warning of warnings) console.warn(`- ${warning}`);
}

if (problems.length) {
  console.error('\n问题：');
  for (const problem of problems) console.error(`- ${problem}`);
  process.exitCode = 1;
} else {
  console.log('\n配置检查通过。');
}
