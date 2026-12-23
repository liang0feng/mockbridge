function shQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

function psQuote(value) {
  return `'${String(value).replace(/'/g, "''")}'`;
}

function buildUrl(baseUrl, api, query = {}, pathParams = {}) {
  let path = String(api.path || '/');
  for (const [key, value] of Object.entries(pathParams || {})) {
    path = path.replace(`:${key}`, encodeURIComponent(String(value)));
    path = path.replace(`{${key}}`, encodeURIComponent(String(value)));
  }
  const url = new URL(String(baseUrl).replace(/\/+$/, '') + '/gw' + path);
  for (const [key, value] of Object.entries(query || {})) {
    if (value === undefined || value === null || value === '') continue;
    if (Array.isArray(value)) value.forEach((item) => url.searchParams.append(key, String(item)));
    else url.searchParams.set(key, String(value));
  }
  return url.toString();
}

export function buildCurl({ api, baseUrl, request = {}, shell = 'bash', maxLength = 16000 }) {
  const method = String(api?.method || 'GET').toUpperCase();
  const url = buildUrl(baseUrl, api, request.query || {}, request.pathParams || {});
  const headers = Object.entries(request.headers || {}).filter(([, value]) => value !== undefined && value !== null);
  const hasBody = !['GET', 'HEAD'].includes(method) && request.body !== undefined && request.body !== null;
  const quote = shell === 'powershell' ? psQuote : shQuote;
  const lines = [];

  if (shell === 'powershell') {
    lines.push('curl.exe -X ' + method + ' ' + quote(url));
    headers.forEach(([key, value]) => lines.push(`  -H ${quote(`${key}: ${value}`)}`));
    if (hasBody) {
      const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
      lines.push(`  --data-raw ${quote(body)}`);
    }
  } else {
    lines.push(`curl -X ${method} ${quote(url)}`);
    headers.forEach(([key, value]) => lines.push(`  -H ${quote(`${key}: ${value}`)}`));
    if (hasBody) {
      const body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
      lines.push(`  --data-raw ${quote(body)}`);
    }
  }

  const result = lines.join(shell === 'powershell' ? ' `\n' : ' \\\n');
  return result.length > maxLength ? result.slice(0, maxLength) + '\n# command truncated' : result;
}
