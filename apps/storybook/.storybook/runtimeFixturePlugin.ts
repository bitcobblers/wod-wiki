/**
 * Storybook indexer + Vite transform plugin that turns every `.md` file in
 * `packages/lang/tests/fixtures/runtime/*.md` into its own standalone CSF story.
 *
 * Adding a new `.md` runtime fixture automatically adds:
 *  - A dedicated Storybook story under `Workbench/Runtime Scenarios/Fixtures/<Time|Log>/<Title>`
 *  - A dedicated Chromium `play()` test in `bun run test:storybook`
 *  - A dedicated Vitest test in `packages/lang/tests/runtimeFixtures.test.ts`
 *
 * In `serve` (dev) mode only, also exposes `POST /__runtime-fixtures/save` so the
 * Scenario Revision Workbench can write revised `.md` fixtures back to disk and
 * trigger Vite HMR.
 */

import fs from 'node:fs';
import path from 'node:path';
import type { Plugin } from 'vite';
import type { Indexer } from 'storybook/internal/types';

const RUNTIME_FIXTURE_RE = /packages\/lang\/tests\/fixtures\/runtime\/[^/]+\.md$/;
const SAFE_FIXTURE_FILENAME_RE = /^[a-z0-9-]+\.md$/;
const MAX_FIXTURE_BODY_BYTES = 512 * 1024;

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

function extractFrontmatterDialect(raw: string): 'time' | 'log' {
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (fmMatch) {
    const dialectMatch = fmMatch[1]!.match(/^dialect:\s*(.+)$/m);
    if (dialectMatch) {
      const val = dialectMatch[1]!.trim().replace(/^["']|["']$/g, '').toLowerCase();
      if (val === 'log') return 'log';
      if (val === 'time') return 'time';
    }
  }
  // Fallback: infer from fenced code block if frontmatter omitted dialect
  if (/^```log\b/m.test(raw)) {
    return 'log';
  }
  return 'time';
}

function buildFixtureStoryTitle(raw: string, filePath: string): {
  title: string;
  dialect: 'time' | 'log';
  storyTitle: string;
} {
  const title = extractFrontmatterTitle(raw, filePath);
  const dialect = extractFrontmatterDialect(raw);
  const dialectFolder = dialect === 'log' ? 'Log' : 'Time';
  return {
    title,
    dialect,
    storyTitle: `Workbench/Runtime Scenarios/Fixtures/${dialectFolder}/${title}`,
  };
}

export const runtimeFixtureIndexer: Indexer = {
  test: RUNTIME_FIXTURE_RE,
  createIndex: async (fileName) => {
    const raw = fs.readFileSync(fileName, 'utf-8');
    const { title, storyTitle } = buildFixtureStoryTitle(raw, fileName);
    return [
      {
        type: 'story',
        importPath: fileName,
        exportName: 'Scenario',
        title: storyTitle,
        name: title,
      },
    ];
  },
};

export function runtimeFixtureVitePlugin(storybookRoot: string): Plugin {
  const viewPath = path
    .resolve(storybookRoot, 'src/runtime-scenarios/RuntimeScenarioView.tsx')
    .replace(/\\/g, '/');
  const fixturesDir = path.resolve(storybookRoot, '../../packages/lang/tests/fixtures/runtime');

  return {
    name: 'wod-wiki-runtime-fixture-stories',
    enforce: 'pre',
    configureServer(server) {
      if (server.config.command !== 'serve') return;

      server.middlewares.use('/__runtime-fixtures/save', (req, res, next) => {
        if (req.method !== 'POST') {
          next();
          return;
        }

        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let aborted = false;

        req.on('data', (chunk: Buffer | string) => {
          if (aborted) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > MAX_FIXTURE_BODY_BYTES) {
            aborted = true;
            res.statusCode = 413;
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify({ ok: false, error: 'Payload too large' }));
            return;
          }
          chunks.push(buf);
        });

        req.on('end', () => {
          if (aborted) return;
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf-8')) as {
              filename?: unknown;
              content?: unknown;
            };
            const filename = typeof body.filename === 'string' ? body.filename.trim() : '';
            const content = typeof body.content === 'string' ? body.content : null;

            if (!SAFE_FIXTURE_FILENAME_RE.test(filename)) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(
                JSON.stringify({
                  ok: false,
                  error: 'Invalid filename: must match ^[a-z0-9-]+\\.md$',
                }),
              );
              return;
            }
            if (content === null) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'Missing markdown content' }));
              return;
            }

            const targetPath = path.resolve(fixturesDir, filename);
            const normalizedFixturesPrefix = fixturesDir.endsWith(path.sep)
              ? fixturesDir
              : `${fixturesDir}${path.sep}`;
            if (!targetPath.startsWith(normalizedFixturesPrefix)) {
              res.statusCode = 400;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ ok: false, error: 'Path traversal rejected' }));
              return;
            }

            fs.mkdirSync(fixturesDir, { recursive: true });
            fs.writeFileSync(targetPath, content, 'utf-8');

            // Invalidate Vite module graph entries for this fixture and trigger HMR
            const mods = server.moduleGraph.getModulesByFile(targetPath);
            if (mods) {
              for (const mod of mods) {
                server.moduleGraph.invalidateModule(mod);
              }
            }
            server.ws.send({ type: 'full-reload' });

            res.statusCode = 200;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: true,
                filename,
                path: `packages/lang/tests/fixtures/runtime/${filename}`,
              }),
            );
          } catch (err) {
            res.statusCode = 400;
            res.setHeader('Content-Type', 'application/json');
            res.end(
              JSON.stringify({
                ok: false,
                error: err instanceof Error ? err.message : String(err),
              }),
            );
          }
        });
      });
    },
    load(id) {
      // Ignore ?raw / ?url imports (used by RuntimeScenarioBuilder presets)
      if (id.includes('?')) return null;
      const normalized = id.replace(/\\/g, '/');
      if (!RUNTIME_FIXTURE_RE.test(normalized)) return null;

      const raw = fs.readFileSync(normalized, 'utf-8');
      const file = path.basename(normalized);
      const { title, storyTitle } = buildFixtureStoryTitle(raw, normalized);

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
          `    await expect(canvas.queryByTestId('scenario-assertion-diffs')).toBeNull();`,
          `  },`,
          `};`,
        ].join('\n'),
        map: null,
      };
    },
  };
}
