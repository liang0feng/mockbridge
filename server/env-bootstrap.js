import { loadProjectEnv } from './env.js';

// Keep this dependency ahead of modules that read process.env during evaluation.
export const envInfo = loadProjectEnv();
