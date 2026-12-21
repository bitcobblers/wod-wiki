import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

if (process.env.TSUP_RUNTIME_ONLY === '1') {
  process.exit(0);
}

const pkgRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(pkgRoot, '../..');
const viteBin = resolve(repoRoot, 'node_modules/.bin/vite');

const res = spawnSync(
  viteBin,
  ['build', '--config', resolve(pkgRoot, 'vite.app.config.ts')],
  {
    cwd: pkgRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_STORAGE: 'api',
      VITE_CAST_PRELOAD: 'false',
    },
  },
);

process.exit(res.status ?? 1);
