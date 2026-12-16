import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { CODEMIRROR_SINGLETON_DEPS, workspaceAliases } from './aliases.ts';

const rootDir = path.resolve(import.meta.dirname, '../..');

// Node builtins referenced by workspace source (storage plane, seed sync)
// resolve to the browser empty shim — the same mapping the playground uses.
const nodeBuiltinShims = [
  'url',
  'node:url',
  'path',
  'node:path',
  'fs',
  'node:fs',
  'child_process',
  'node:child_process',
  'crypto',
  'node:crypto',
];
const nodeShimAliases = Object.fromEntries(
  nodeBuiltinShims.map((id) => [id, path.resolve(rootDir, 'scripts/empty-shim.ts')]),
);

// Read the seed manifest versions stamped by scripts/sync-seed.ts (which runs
// before storybook in both dev and build) from Storybook's OWN public/seed —
// one entry per seed source. A source with no manifest is absent: the runtime
// then always consults that manifest instead of trusting the skip-fetch fast
// path.
function seedManifestVersions(): Record<string, number> {
  const seedDir = path.resolve(import.meta.dirname, 'public/seed');
  const versions: Record<string, number> = {};
  if (!fs.existsSync(seedDir)) return versions;
  for (const entry of fs.readdirSync(seedDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.resolve(seedDir, entry.name, 'manifest.json'), 'utf-8')) as { version?: unknown };
      if (typeof parsed.version === 'number' && parsed.version > 0) versions[entry.name] = parsed.version;
    } catch {
      // Absent/unreadable manifest → source not fast-pathable.
    }
  }
  return versions;
}

export default defineConfig({
  // Disable Vite's automatic publicDir copying during build — Storybook manages
  // static assets (including public/seed) via staticDirs in .storybook/main.ts.
  // When both Vite and Storybook's copyAllStaticFilesRelativeToMain concurrently
  // copy public/ into storybook-static, Node's fs.cp throws EEXIST on mkdir.
  publicDir: false,
  build: {
    chunkSizeWarningLimit: 2000,
  },
  define: {
    // Build stamp for defaultFeedSources' embeddedVersion (shared
    // seedVersion.ts) — read from Storybook's own generated manifests.
    __FEED_VERSIONS__: JSON.stringify(seedManifestVersions()),
  },
  plugins: [
    react(),
  ],
  resolve: {
    dedupe: ['react', 'react-dom', ...CODEMIRROR_SINGLETON_DEPS],
    alias: {
      ...nodeShimAliases,
      ...workspaceAliases(rootDir),
    },
  },
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-dom/client',
      'react/jsx-runtime',
      'react-router-dom',
      'react-markdown',
      'remark-gfm',
      'recharts',
      'lucide-react',
      'clsx',
      'tailwind-merge',
      'motion/react',
      'zustand',
      'zod',
      'nuqs',
      'nuqs/adapters/testing',
      '@codemirror/theme-one-dark',
      '@heroicons/react/16/solid',
      ...CODEMIRROR_SINGLETON_DEPS.filter((dep) => dep !== '@lezer/common'),
      '@ui-sdk/react/alert-dialog',
      '@ui-sdk/react/button',
      '@ui-sdk/react/calendar',
      '@ui-sdk/react/checkbox',
      '@ui-sdk/react/collapsible',
      '@ui-sdk/react/combobox',
      '@ui-sdk/react/dialog',
      '@ui-sdk/react/drawer',
      '@ui-sdk/react/field',
      '@ui-sdk/react/input',
      '@ui-sdk/react/label',
      '@ui-sdk/react/menu',
      '@ui-sdk/react/overlays',
      '@ui-sdk/react/popover',
      '@ui-sdk/react/primitive',
      '@ui-sdk/react/progress',
      '@ui-sdk/react/segmented-control',
      '@ui-sdk/react/select',
      '@ui-sdk/react/separator',
      '@ui-sdk/react/switch',
      '@ui-sdk/react/tabs',
      '@ui-sdk/react/textarea',
      '@ui-sdk/react/toast',
    ],
    exclude: ['@lezer/common'],
  },
});
