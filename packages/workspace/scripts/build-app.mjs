import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

if (process.env.TSUP_RUNTIME_ONLY === '1') {
  process.exit(0);
}

const pkgRoot = resolve(import.meta.dirname, '..');
const repoRoot = resolve(pkgRoot, '../..');
const playgroundRoot = resolve(repoRoot, 'apps/playground');
const viteBin = resolve(repoRoot, 'node_modules/.bin/vite');

const res = spawnSync(
  viteBin,
  ['build', '--config', resolve(pkgRoot, 'vite.app.config.ts')],
  {
    // Run from apps/playground so @tailwindcss/postcss resolves its default
    // content base against apps/playground/app/** and apps/playground/src/**
    // identically to the standalone Playground build.
    cwd: playgroundRoot,
    stdio: 'inherit',
    env: {
      ...process.env,
      VITE_STORAGE: 'api',
      VITE_CAST_PRELOAD: 'false',
    },
  },
);

if ((res.status ?? 1) !== 0) {
  process.exit(res.status ?? 1);
}

// Sanity guard: verify Playground's desktop/mobile shell layout utilities were
// actually emitted into dist/app/style.css (prevents silent CWD regressions).
const cssPath = resolve(pkgRoot, 'dist/app/style.css');
const css = readFileSync(cssPath, 'utf-8');
const requiredSelectors = [
  'lg\\:flex-row',
  'max-lg\\:flex-col',
  'lg\\:flex{',
  'lg\\:hidden',
  'w-60',
  'h-svh',
  'xl\\:max-w-\\[984px\\]',
];
const missing = requiredSelectors.filter((sel) => !css.includes(sel));
if (missing.length > 0) {
  console.error(
    `[workspace:build-app] dist/app/style.css is missing required Playground layout utilities: ${missing.join(', ')}`,
  );
  process.exit(1);
}

process.exit(0);
