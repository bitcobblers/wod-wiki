import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import fs from 'node:fs';

const workspaceRoot = resolve(import.meta.dirname, '../..');
const playgroundRoot = resolve(workspaceRoot, 'apps/playground');
const pkg = JSON.parse(fs.readFileSync(resolve(import.meta.dirname, './package.json'), 'utf-8'));

const CODEMIRROR_SINGLETON_DEPS = [
  '@codemirror/autocomplete',
  '@codemirror/commands',
  '@codemirror/lang-markdown',
  '@codemirror/language',
  '@codemirror/lint',
  '@codemirror/search',
  '@codemirror/state',
  '@codemirror/theme-one-dark',
  '@codemirror/view',
  '@lezer/common',
  '@lezer/highlight',
  '@lezer/lr',
  '@lezer/markdown',
];

const EXTERNAL_PACKAGES = [
  'react',
  'react-dom',
  'react-router',
  'react-router-dom',
  '@bitcobblers/wod-wiki-core',
  '@bitcobblers/wod-wiki-storage',
];

function isExternal(id: string): boolean {
  return EXTERNAL_PACKAGES.some((name) => id === name || id.startsWith(`${name}/`));
}

export default defineConfig({
  root: playgroundRoot,
  publicDir: false,
  define: {
    __APP_VERSION__: JSON.stringify(process.env.VITE_APP_VERSION || pkg.version),
    __GIT_SHA__: JSON.stringify((process.env.VITE_GIT_SHA || process.env.GITHUB_SHA || 'pkg').slice(0, 12)),
    __BUILT_AT__: JSON.stringify(new Date().toISOString()),
    __ASSOCIATE_TAG__: JSON.stringify(''),
    __FEED_VERSIONS__: JSON.stringify({}),
  },
  plugins: [react()],
  resolve: {
    dedupe: ['react', 'react-dom', 'react-router', 'react-router-dom', ...CODEMIRROR_SINGLETON_DEPS],
    alias: [
      { find: 'url', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'node:url', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'path', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'node:path', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'fs', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'node:fs', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'child_process', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'node:child_process', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'crypto', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: 'node:crypto', replacement: resolve(workspaceRoot, 'scripts/empty-shim.ts') },
      { find: '@bitcobblers/wod-wiki-lang/react', replacement: resolve(workspaceRoot, 'packages/lang/src/react.ts') },
      { find: /^@bitcobblers\/wod-wiki-ui\/styles\.css$/, replacement: resolve(workspaceRoot, 'packages/ui/src/styles.css') },
      { find: /^@bitcobblers\/wod-wiki-ui\/primitives$/, replacement: resolve(workspaceRoot, 'packages/ui/src/primitives/index.ts') },
      { find: /^@bitcobblers\/wod-wiki-ui\/extensions$/, replacement: resolve(workspaceRoot, 'packages/ui/src/extensions/index.ts') },
      { find: '@bitcobblers/wod-wiki-lang', replacement: resolve(workspaceRoot, 'packages/lang/src') },
      { find: '@bitcobblers/wod-wiki-wql', replacement: resolve(workspaceRoot, 'packages/wql/src') },
      { find: '@bitcobblers/wod-wiki-engine/agent', replacement: resolve(workspaceRoot, 'packages/engine/src/agent/index.ts') },
      { find: '@bitcobblers/wod-wiki-engine/react', replacement: resolve(workspaceRoot, 'packages/engine/src/react.ts') },
      { find: '@bitcobblers/wod-wiki-engine', replacement: resolve(workspaceRoot, 'packages/engine/src') },
      { find: '@bitcobblers/wod-wiki-ui', replacement: resolve(workspaceRoot, 'packages/ui/src') },
      { find: '@', replacement: resolve(playgroundRoot, 'src') },
    ],
  },
  build: {
    outDir: resolve(import.meta.dirname, 'dist/app'),
    emptyOutDir: true,
    sourcemap: false,
    cssCodeSplit: false,
    chunkSizeWarningLimit: 3000,
    lib: {
      entry: resolve(import.meta.dirname, 'app-entry.tsx'),
      formats: ['es'],
      fileName: () => 'index.js',
      cssFileName: 'style',
    },
    rollupOptions: {
      external: isExternal,
      output: {
        chunkFileNames: 'chunks/[name]-[hash].js',
        assetFileNames: (assetInfo) => {
          const name = assetInfo.names?.[0] ?? assetInfo.name ?? '';
          if (name.endsWith('.css')) return 'style.css';
          return 'assets/[name]-[hash][extname]';
        },
      },
    },
  },
});
