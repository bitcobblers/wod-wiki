import { configDefaults, defineConfig } from 'vitest/config';
import { resolve } from 'node:path';

export default defineConfig({
  test: {
    name: 'workspace',
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    exclude: [...configDefaults.exclude, '**/*.regression.test.{ts,tsx}'],
    globals: true,
    testTimeout: 20000,
    hookTimeout: 20000,
  },
  resolve: {
    alias: {
      '@bitcobblers/wod-wiki-core/testing': resolve(import.meta.dirname, '../core/src/testing.ts'),
      '@bitcobblers/wod-wiki-core': resolve(import.meta.dirname, '../core/src'),
      '@bitcobblers/wod-wiki-lang': resolve(import.meta.dirname, '../lang/src'),
      '@bitcobblers/wod-wiki-wql': resolve(import.meta.dirname, '../wql/src'),
      '@bitcobblers/wod-wiki-storage/access': resolve(import.meta.dirname, '../storage/src/access/index.ts'),
      '@bitcobblers/wod-wiki-storage/sql': resolve(import.meta.dirname, '../storage/src/sql/index.ts'),
      '@bitcobblers/wod-wiki-storage': resolve(import.meta.dirname, '../storage/src'),
      '@bitcobblers/wod-wiki-engine/agent': resolve(import.meta.dirname, '../engine/src/agent/index.ts'),
      '@bitcobblers/wod-wiki-engine': resolve(import.meta.dirname, '../engine/src'),
      '@bitcobblers/wod-wiki-ui': resolve(import.meta.dirname, '../ui/src'),
      '@bitcobblers/wod-wiki-workspace/stream': resolve(import.meta.dirname, './src/stream.tsx'),
      '@bitcobblers/wod-wiki-workspace/editor': resolve(import.meta.dirname, './src/editor.tsx'),
      '@bitcobblers/wod-wiki-workspace/timer': resolve(import.meta.dirname, './src/timer.tsx'),
      '@bitcobblers/wod-wiki-workspace/analytics': resolve(import.meta.dirname, './src/analytics.tsx'),
      '@bitcobblers/wod-wiki-workspace': resolve(import.meta.dirname, './src/index.ts'),
    },
  },
});
