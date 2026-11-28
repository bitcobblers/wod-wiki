import { fileURLToPath } from "node:url";
import path, { dirname } from 'node:path';
import type { StorybookConfig } from '@storybook/react-vite';
import { CODEMIRROR_SINGLETON_DEPS, workspaceAliases } from '../aliases.ts';
import { runtimeFixtureIndexer, runtimeFixtureVitePlugin } from './runtimeFixturePlugin.ts';

const rootDir = path.resolve(import.meta.dirname, '../../..');
const storybookRoot = path.resolve(import.meta.dirname, '..');

const config: StorybookConfig = {
  stories: [
    '../src/**/*.mdx',
    '../src/**/*.stories.@(js|jsx|mjs|ts|tsx)',
    '../../../packages/lang/tests/fixtures/runtime/*.md',
  ],
  experimental_indexers: async (existingIndexers) => [
    ...(existingIndexers ?? []),
    runtimeFixtureIndexer,
  ],
  // Serves this app's own /seed (core artifact emitted by scripts/sync-seed.ts
  // into ../public/seed) — no mapping into the playground's public dir.
  staticDirs: ['../public'],
  addons: [
    getAbsolutePath("@storybook/addon-docs"),
    getAbsolutePath("@storybook/addon-vitest"),
    getAbsolutePath("@storybook/addon-a11y"),
  ],
  framework: {
    name: getAbsolutePath("@storybook/react-vite"),
    options: {
      builder: {
        viteConfigPath: path.resolve(import.meta.dirname, '../vite.config.ts'),
      },
    },
  },
  typescript: {
    reactDocgen: 'react-docgen',
  },
  viteFinal: async (config) => {
    config.plugins = [...(config.plugins || []), runtimeFixtureVitePlugin(storybookRoot)];
    config.build = config.build || {};
    config.build.chunkSizeWarningLimit = 2000;
    config.resolve = config.resolve || {};
    config.resolve.dedupe = Array.from(
      new Set([...(config.resolve.dedupe || []), 'react', 'react-dom', ...CODEMIRROR_SINGLETON_DEPS])
    );
    config.resolve.alias = {
      ...(config.resolve.alias || {}),
      ...workspaceAliases(rootDir),
    };
    return config;
  },
};

export default config;

function getAbsolutePath(value: string): any {
  return dirname(fileURLToPath(import.meta.resolve(`${value}/package.json`)));
}
