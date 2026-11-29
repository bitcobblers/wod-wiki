/**
 * Storybook indexer + Vite transform plugin that turns every `.md` file in
 * `packages/lang/tests/fixtures/runtime/*.md` into its own standalone CSF story.
 *
 * Adding a new `.md` runtime fixture automatically adds:
 *  - A dedicated Storybook story under `Workbench/Runtime Scenarios/Fixtures/<Title>`
 *  - A dedicated Chromium `play()` test in `bun run test:storybook`
 *  - A dedicated Vitest test in `packages/lang/tests/runtimeFixtures.test.ts`
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { Indexer } from 'storybook/internal/types';

const RUNTIME_FIXTURE_RE = /packages\/lang\/tests\/fixtures\/runtime\/[^/]+\.md$/;

function extractFrontmatterTitle(raw: string, filePath: string): string {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    const titleMatch = fmMatch[1]!.match(/^title:\s*(.+)$/m);
    if (titleMatch) {
      return titleMatch[1]!.trim().replace(/^["']|["']$/g, '');
    }
  }
  return path.basename(filePath, '.md');
}

export const runtimeFixtureIndexer: Indexer = {
  test: RUNTIME_FIXTURE_RE,
  createIndex: async (fileName) => {
    const raw = fs.readFileSync(fileName, 'utf-8');
    const title = extractFrontmatterTitle(raw, fileName);
    return [
      {
        type: 'story',
        importPath: fileName,
        exportName: 'Scenario',
        title: `Workbench/Runtime Scenarios/Fixtures/${title}`,
        name: title,
      },
    ];
  },
};

export function runtimeFixtureVitePlugin(storybookRoot: string): Plugin {
  const viewPath = path
    .resolve(storybookRoot, 'src/runtime-scenarios/RuntimeScenarioView.tsx')
    .replace(/\\/g, '/');

  return {
    name: 'wod-wiki-runtime-fixture-stories',
    enforce: 'pre',
    load(id) {
      // Ignore ?raw / ?url imports (used by RuntimeScenarioBuilder presets)
      if (id.includes('?')) return null;
      const normalized = id.replace(/\\/g, '/');
      if (!RUNTIME_FIXTURE_RE.test(normalized)) return null;

      const raw = fs.readFileSync(normalized, 'utf-8');
      const file = path.basename(normalized);
      const title = extractFrontmatterTitle(raw, normalized);
      const storyTitle = `Workbench/Runtime Scenarios/Fixtures/${title}`;

      return {
        code: [
          `import React from 'react';`,
          `import { expect, within } from 'storybook/test';`,
          `import { RuntimeScenarioView } from ${JSON.stringify(viewPath)};`,
          `const raw = ${JSON.stringify(raw)};`,
          `const file = ${JSON.stringify(file)};`,
          `export default {`,
          `  title: ${JSON.stringify(storyTitle)},`,
          `  component: RuntimeScenarioView,`,
          `  parameters: { layout: 'fullscreen' },`,
          `};`,
          `export const Scenario = {`,
          `  name: ${JSON.stringify(title)},`,
          `  render: () => React.createElement(RuntimeScenarioView, { file, raw }),`,
          `  play: async ({ canvasElement }) => {`,
          `    const canvas = within(canvasElement);`,
          `    await expect(canvas.getByTestId('runtime-scenario-status')).toHaveTextContent(/checks passed/i);`,
          `  },`,
          `};`,
        ].join('\n'),
        map: null,
      };
    },
  };
}
