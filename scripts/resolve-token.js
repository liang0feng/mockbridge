/**
 * 解析平台能力 MCP 的访问令牌：
 * 优先使用显式参数；否则从 auth_platform 插件读取（不打印令牌）。
 */
export async function resolvePlatformToken(explicit) {
  if (explicit) return explicit;
  const base = process.env.MOCKBRIDGE_URL || 'http://127.0.0.1:28790';
  try {
    const res = await fetch(`${base}/platform/v1/auth-plugins/auth_platform`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const plugin = await res.json();
    return plugin.defaultConfig?.token || 'platform-demo-token';
  } catch {
    return 'platform-demo-token';
  }
}