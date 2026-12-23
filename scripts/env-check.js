#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadProjectEnv } from '../server/env.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mockbridge-env-check-'));
const keys = [
  'ENV_BASE',
  'ENV_LOCAL',
  'ENV_MODE',
  'ENV_MODE_LOCAL',
  'ENV_OVERRIDE',
  'ENV_QUOTED',
  'ENV_COMMENT',
  'ENV_EXTERNAL',
];

for (const key of keys) delete process.env[key];

try {
  fs.writeFileSync(
    path.join(root, '.env'),
    [
      'ENV_BASE=base',
      'ENV_OVERRIDE=base',
      'ENV_QUOTED="hello world"',
      'ENV_COMMENT=value # ignored',
    ].join('\n')
  );
  fs.writeFileSync(path.join(root, '.env.local'), 'ENV_LOCAL=local\nENV_OVERRIDE=local\n');
  fs.writeFileSync(
    path.join(root, '.env.development'),
    'ENV_MODE=development\nENV_OVERRIDE=mode\n'
  );
  fs.writeFileSync(
    path.join(root, '.env.development.local'),
    'ENV_MODE_LOCAL=development-local\nENV_OVERRIDE=dev-local\n'
  );
  fs.writeFileSync(path.join(root, '.env.production'), 'ENV_MODE=production\n');
  process.env.ENV_EXTERNAL = 'external';

  const info = loadProjectEnv({ root, mode: 'development', force: true });
  const checks = [
    ['基础文件加载', process.env.ENV_BASE === 'base'],
    ['本地覆盖文件加载', process.env.ENV_LOCAL === 'local'],
    ['环境文件加载', process.env.ENV_MODE === 'development'],
    ['环境本地覆盖文件加载', process.env.ENV_MODE_LOCAL === 'development-local'],
    ['高优先级文件覆盖', process.env.ENV_OVERRIDE === 'dev-local'],
    ['双引号值解析', process.env.ENV_QUOTED === 'hello world'],
    ['未引号内联注释移除', process.env.ENV_COMMENT === 'value'],
    ['进程环境变量优先', process.env.ENV_EXTERNAL === 'external'],
    ['只加载当前环境', !info.files.some((file) => file.endsWith('.env.production'))],
  ];

  let passed = 0;
  for (const [name, ok] of checks) {
    if (ok) passed += 1;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}`);
  }
  if (passed !== checks.length) process.exitCode = 1;
  console.log(`\n${passed}/${checks.length} checks passed`);
} finally {
  for (const key of keys) delete process.env[key];
  fs.rmSync(root, { recursive: true, force: true });
}
