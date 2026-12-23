import vm from 'node:vm';

const CONTRACTS = {
  script: 'handle',
  connector: 'buildRequest',
  auth: 'authenticate',
};

const FORBIDDEN = [
  { pattern: /\brequire\s*\(/, message: '脚本不能使用 require()' },
  { pattern: /\bimport\s+(?:[*(]|[A-Za-z_$])/, message: '脚本不能使用 import' },
  { pattern: /\bprocess\./, message: '脚本不能访问 process' },
  { pattern: /\bchild_process\b/, message: '脚本不能使用 child_process' },
  { pattern: /\b(?:fs|node:fs)\b/, message: '脚本不能访问文件系统' },
];

function hasEntry(code, name) {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(
    `(?:async\\s+)?function\\s+${escaped}\\s*\\(|(?:const|let|var)\\s+${escaped}\\s*=`
  ).test(code);
}

export function validateScript(code, kind = 'script') {
  const source = String(code || '');
  const entry = CONTRACTS[kind] || 'handle';
  const errors = [];
  if (!source.trim()) {
    return { ok: false, entry, errors: [{ code: 'EMPTY_SCRIPT', message: '脚本内容不能为空' }] };
  }
  try {
    new vm.Script(source, { filename: `${kind}-validator.js` });
  } catch (err) {
    errors.push({ code: 'SCRIPT_SYNTAX_ERROR', message: err.message });
  }
  if (!hasEntry(source, entry)) {
    errors.push({
      code: 'SCRIPT_ENTRY_MISSING',
      message: `脚本必须实现 ${entry}(${entry === 'authenticate' ? 'ctx' : 'ctx'}) 函数`,
    });
  }
  for (const rule of FORBIDDEN) {
    if (rule.pattern.test(source)) {
      errors.push({ code: 'SCRIPT_FORBIDDEN_API', message: rule.message });
    }
  }
  return {
    ok: errors.length === 0,
    entry,
    errors,
    checks: ['syntax', 'entry', 'forbidden-api'],
  };
}

export function assertValidScript(code, kind = 'script') {
  const result = validateScript(code, kind);
  if (!result.ok) {
    const err = new Error(result.errors.map((item) => item.message).join('；'));
    err.status = 422;
    err.code = 'SCRIPT_VALIDATION_FAILED';
    err.detail = result;
    throw err;
  }
  return result;
}
