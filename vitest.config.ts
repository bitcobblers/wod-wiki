import { configDefaults, defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

// Workspace unit-test runner (`bun run test:package`). Mirrors the original
// vitest.workspace.ts scope: all five packages plus the contract suite under
// tests/contract. The playground and storybook apps run their own runners.
//
// Cross-package imports alias to SOURCE (engine→core, ui→lang…) so tests
// never depend on a prior tsup build and never test a stale dist. Projects
// are declared explicitly (string-form globs don't inherit these aliases in
// Vitest 4); ui keeps its own config for jsdom + testing-library setup.
const workspaceAliases = {
  '@wod-wiki/lang-harness': resolve(import.meta.dirname, 'packages/lang/tests/harness'),
  '@bitcobblers/wod-wiki-core/testing': resolve(import.meta.dirname, 'packages/core/src/testing.ts'),
  '@bitcobblers/wod-wiki-core': resolve(import.meta.dirname, 'packages/core/src'),
  '@bitcobblers/wod-wiki-storage/access': resolve(import.meta.dirname, 'packages/storage/src/access/index.ts'),
  '@bitcobblers/wod-wiki-storage/sql': resolve(import.meta.dirname, 'packages/storage/src/sql/index.ts'),
  '@bitcobblers/wod-wiki-storage/idb': resolve(import.meta.dirname, 'packages/storage/src/idb/index.ts'),
  '@bitcobblers/wod-wiki-storage': resolve(import.meta.dirname, 'packages/storage/src'),
  '@bitcobblers/wod-wiki-lang': resolve(import.meta.dirname, 'packages/lang/src'),
  '@bitcobblers/wod-wiki-wql': resolve(import.meta.dirname, 'packages/wql/src'),
  '@bitcobblers/wod-wiki-engine/agent': resolve(import.meta.dirname, 'packages/engine/src/agent/index.ts'),
  '@bitcobblers/wod-wiki-engine': resolve(import.meta.dirname, 'packages/engine/src'),
  '@bitcobblers/wod-wiki-tools/server': resolve(import.meta.dirname, 'packages/tools/src/server/app.ts'),
  '@bitcobblers/wod-wiki-tools': resolve(import.meta.dirname, 'packages/tools/src'),
  '@bitcobblers/wod-wiki-ui': resolve(import.meta.dirname, 'packages/ui/src'),
  '@bitcobblers/wod-wiki-workspace/stream': resolve(import.meta.dirname, 'packages/workspace/src/stream.tsx'),
  '@bitcobblers/wod-wiki-workspace/editor': resolve(import.meta.dirname, 'packages/workspace/src/editor.tsx'),
  '@bitcobblers/wod-wiki-workspace/timer': resolve(import.meta.dirname, 'packages/workspace/src/timer.tsx'),
  '@bitcobblers/wod-wiki-workspace/analytics': resolve(import.meta.dirname, 'packages/workspace/src/analytics.tsx'),
  '@bitcobblers/wod-wiki-workspace': resolve(import.meta.dirname, 'packages/workspace/src/index.ts'),
};

const REGRESSION_EXCLUDE = [...configDefaults.exclude, '**/regression/**', '**/*.regression.test.{ts,tsx}'];

const sourceProject = (name: string, dir: string, pool: 'threads' | 'forks' = 'threads') => ({
  test: {
    name,
    include: [`${dir}/tests/**/*.test.ts`],
    exclude: REGRESSION_EXCLUDE,
    globals: true,
    environment: 'node',
    pool,
    testTimeout: 20000,
    hookTimeout: 20000,
  },
  resolve: { alias: workspaceAliases },
});

export default defineConfig({
  test: {
    testTimeout: 20000,
    hookTimeout: 20000,
    projects: [
      sourceProject('core', 'packages/core'),
      sourceProject('lang', 'packages/lang'),
      sourceProject('storage', 'packages/storage'),
      sourceProject('wql', 'packages/wql'),
      sourceProject('engine', 'packages/engine'),
      sourceProject('tools', 'packages/tools', 'forks'),
      'packages/ui',
      'packages/workspace',
    ],
  },
});
