import { resolve } from 'node:path';
import { configDefaults, defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

const rootDir = resolve(import.meta.dirname, '../..');

const sharedDefine = {
  __SEED_VERSIONS__: JSON.stringify({ core: 1 }),
  __GIT_SHA__: JSON.stringify('test-sha'),
  __BUILT_AT__: JSON.stringify('2026-01-01T00:00:00.000Z'),
};

const sharedAlias = [
  { find: 'bun:test', replacement: resolve(import.meta.dirname, 'src/testing/bun-test-shim.ts') },
  { find: /^@\/testing\/(.*)$/, replacement: `${resolve(import.meta.dirname, 'src/testing')}/$1` },
  { find: '@/testing', replacement: resolve(import.meta.dirname, 'src/testing/index.ts') },
  { find: /^@wod-wiki\/lang-harness\/(.*)$/, replacement: `${resolve(rootDir, 'packages/lang/tests/harness')}/$1` },
  { find: '@wod-wiki/lang-harness', replacement: resolve(rootDir, 'packages/lang/tests/harness/index.ts') },
  { find: '@bitcobblers/wod-wiki-core/testing', replacement: resolve(rootDir, 'packages/core/src/testing.ts') },
  { find: '@bitcobblers/wod-wiki-core', replacement: resolve(rootDir, 'packages/core/src/index.ts') },
  { find: '@bitcobblers/wod-wiki-lang/react', replacement: resolve(rootDir, 'packages/lang/src/react.ts') },
  { find: '@bitcobblers/wod-wiki-lang', replacement: resolve(rootDir, 'packages/lang/src/index.ts') },
  { find: '@bitcobblers/wod-wiki-storage/access', replacement: resolve(rootDir, 'packages/storage/src/access/index.ts') },
  { find: '@bitcobblers/wod-wiki-storage/idb', replacement: resolve(rootDir, 'packages/storage/src/idb/index.ts') },
  { find: '@bitcobblers/wod-wiki-storage/sql/node', replacement: resolve(rootDir, 'packages/storage/src/sql/node.ts') },
  { find: '@bitcobblers/wod-wiki-storage/sql', replacement: resolve(rootDir, 'packages/storage/src/sql/index.ts') },
  { find: '@bitcobblers/wod-wiki-storage', replacement: resolve(rootDir, 'packages/storage/src/index.ts') },
  { find: '@bitcobblers/wod-wiki-wql', replacement: resolve(rootDir, 'packages/wql/src/index.ts') },
  { find: '@bitcobblers/wod-wiki-engine/agent', replacement: resolve(rootDir, 'packages/engine/src/agent/index.ts') },
  { find: '@bitcobblers/wod-wiki-engine/react', replacement: resolve(rootDir, 'packages/engine/src/react.ts') },
  { find: '@bitcobblers/wod-wiki-engine', replacement: resolve(rootDir, 'packages/engine/src/index.ts') },
  { find: '@bitcobblers/wod-wiki-tools/server', replacement: resolve(rootDir, 'packages/tools/src/server/app.ts') },
  { find: '@bitcobblers/wod-wiki-tools', replacement: resolve(rootDir, 'packages/tools/src/index.ts') },
  { find: '@bitcobblers/wod-wiki-ui/primitives', replacement: resolve(rootDir, 'packages/ui/src/primitives/index.ts') },
  { find: '@bitcobblers/wod-wiki-ui/extensions', replacement: resolve(rootDir, 'packages/ui/src/extensions/index.ts') },
  { find: '@bitcobblers/wod-wiki-ui', replacement: resolve(rootDir, 'packages/ui/src/index.ts') },
  { find: /^@\/(.*)$/, replacement: `${resolve(import.meta.dirname, 'src')}/$1` },
];

const REGRESSION_EXCLUDE = [
  ...configDefaults.exclude,
  '**/regression/**',
  '**/*.regression.test.{ts,tsx}',
];

/**
 * `.ts` test files that require browser DOM globals (`window`, `document`,
 * `renderHook`, `matchMedia`, etc.) and therefore belong in `playground-dom`
 * rather than the fast pure-Node project.
 */
const DOM_TS_TESTS = [
  'app/hooks/**/*.{test,spec}.ts',
  'app/canvas/use*.{test,spec}.ts',
  'app/lib/launchWorkoutRun.test.ts',
  'app/lib/routeWqlConfig.test.ts',
  'app/lib/telemetry-gtag.test.ts',
  'app/lib/viewSettingsStorage.test.ts',
  'app/services/openInPlayground.test.ts',
  'app/services/playgroundProfile.test.ts',
  'app/services/wqlSearchSource.test.ts',
  'src/components/organisms/editor/mobileEditViewport.test.ts',
  'src/hooks/useAsyncAction.test.ts',
  'src/hooks/useCastWakeLock.test.ts',
  'src/hooks/__tests__/useHistorySelection.test.ts',
  'src/hooks/__tests__/useRuntimeDebug.test.ts',
  'src/hooks/__tests__/useRuntimeParser.test.ts',
  'src/hooks/__tests__/useSpatialNavigation.test.ts',
  'src/hooks/__tests__/useWorkbenchServices.test.ts',
  'src/services/bootDiagnostics.test.ts',
  'src/services/cast/__tests__/ChromecastSdk.test.ts',
  'src/services/cast/receiverBootLoader.test.ts',
  'src/services/feed/feedReadiness.test.ts',
  'src/services/feed/feedSources.test.ts',
  'src/services/feed/feedSubscriptions.test.ts',
  'src/services/telemetry/useScrollTelemetry.test.ts',
];

export default defineConfig({
  root: import.meta.dirname,
  define: sharedDefine,
  resolve: { alias: sharedAlias },
  test: {
    testTimeout: 20000,
    hookTimeout: 20000,
    env: {
      TZ: 'UTC',
    },
    projects: [
      {
        root: import.meta.dirname,
        define: sharedDefine,
        resolve: { alias: sharedAlias },
        test: {
          name: 'playground-node',
          environment: 'node',
          pool: 'threads',
          globals: true,
          testTimeout: 20000,
          hookTimeout: 20000,
          env: { TZ: 'UTC' },
          setupFiles: ['./src/testing/vitest-node-setup.ts'],
          include: [
            'src/**/*.{test,spec}.ts',
            'app/**/*.{test,spec}.ts',
          ],
          exclude: [
            ...REGRESSION_EXCLUDE,
            ...DOM_TS_TESTS,
          ],
        },
      },
      {
        root: import.meta.dirname,
        plugins: [react()],
        define: sharedDefine,
        resolve: { alias: sharedAlias },
        test: {
          name: 'playground-dom',
          environment: 'jsdom',
          environmentOptions: {
            jsdom: {
              url: 'http://localhost/',
            },
          },
          pool: 'threads',
          globals: true,
          testTimeout: 20000,
          hookTimeout: 20000,
          env: { TZ: 'UTC' },
          setupFiles: ['./src/testing/vitest-setup.ts'],
          include: [
            'src/**/*.{test,spec}.tsx',
            'app/**/*.{test,spec}.tsx',
            ...DOM_TS_TESTS,
          ],
          exclude: REGRESSION_EXCLUDE,
        },
      },
    ],
  },
});
