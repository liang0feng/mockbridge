function env(name, fallback = '') {
  const value = process.env[name];
  return value === undefined || value === null ? fallback : String(value).trim();
}

function numberEnv(name, fallback, min, max) {
  const raw = env(name);
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

function boolEnv(name, fallback = false) {
  const raw = env(name).toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(raw)) return true;
  if (['0', 'false', 'no', 'off'].includes(raw)) return false;
  return fallback;
}

export function normalizePhone(value) {
  let phone = String(value || '').trim();
  if (!phone) return '';
  phone = phone.replace(/[\s()-]/g, '');
  if (phone.startsWith('00')) phone = '+' + phone.slice(2);
  return phone;
}

export function superAdminPhones() {
  return env('MOCKBRIDGE_SUPER_ADMIN_PHONE')
    .split(',')
    .map(normalizePhone)
    .filter(Boolean);
}

export function getPhase2Config() {
  return {
    defaultUserRole: env('MOCKBRIDGE_DEFAULT_USER_ROLE', 'viewer') || 'viewer',
    superAdminPhones: superAdminPhones(),
    docs: {
      filesDir: env('MOCKBRIDGE_DOC_FILES_DIR'),
      maxFileMb: numberEnv('MOCKBRIDGE_DOC_MAX_FILE_MB', 50, 1, 500),
      maxVersions: numberEnv('MOCKBRIDGE_DOC_MAX_VERSIONS', 100, 1, 1000),
      allowPublicPreview: boolEnv('MOCKBRIDGE_DOC_ALLOW_PUBLIC_PREVIEW', false),
      pptxPreviewMode: ['client', 'hybrid'].includes(env('MOCKBRIDGE_PPTX_PREVIEW_MODE', 'client'))
        ? env('MOCKBRIDGE_PPTX_PREVIEW_MODE', 'client')
        : 'client',
    },
    logs: {
      maxBodyBytes: numberEnv('MOCKBRIDGE_LOG_MAX_BODY_BYTES', 65536, 1024, 1048576),
      scriptRetention: numberEnv('MOCKBRIDGE_LOG_SCRIPT_RETENTION', 2000, 100, 50000),
      auditRetention: numberEnv('MOCKBRIDGE_LOG_AUDIT_RETENTION', 10000, 1000, 100000),
    },
    apiExamples: {
      maxPerApi: numberEnv('MOCKBRIDGE_API_EXAMPLE_MAX_PER_API', 20, 1, 100),
    },
    ai: {
      contextMaxChars: numberEnv('MOCKBRIDGE_AI_CONTEXT_MAX_CHARS', 24000, 4000, 100000),
      validateTimeoutMs: numberEnv('MOCKBRIDGE_AI_VALIDATE_TIMEOUT_MS', 1500, 500, 10000),
    },
  };
}
