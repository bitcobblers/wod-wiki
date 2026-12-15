import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DOMAIN_AGENT_TOOLS } from '@bitcobblers/wod-wiki-engine/agent';
import { exportPlaygroundUiToolsManifest } from '../../app/agent/uiToolSpecs';
import { LEGACY_REDIRECT_PATTERNS, ROUTE_PATTERNS } from './routePatterns';
import { TEST_IDS } from './testIds';
import { VIEW_REGISTRY } from './viewRegistry';

const REPO_ROOT = path.resolve(import.meta.dirname, '../../../..');

function collectTestIdKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const full = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      keys.push(full);
    } else if (v && typeof v === 'object') {
      keys.push(...collectTestIdKeys(v as Record<string, unknown>, full));
    }
  }
  return keys;
}

describe('VIEW_REGISTRY contract', () => {
  it('covers 100% of canonical ROUTE_PATTERNS without duplicates or legacy redirects', () => {
    const routeKeys = Object.keys(ROUTE_PATTERNS) as Array<keyof typeof ROUTE_PATTERNS>;
    const seenKeys = new Set<string>();
    const seenIds = new Set<string>();
    const legacyPaths = new Set<string>(Object.values(LEGACY_REDIRECT_PATTERNS));

    for (const view of VIEW_REGISTRY) {
      expect(seenIds.has(view.id)).toBe(false);
      seenIds.add(view.id);

      expect(seenKeys.has(view.routeKey)).toBe(false);
      seenKeys.add(view.routeKey);

      expect(view.routePattern).toBe(ROUTE_PATTERNS[view.routeKey]);
      expect(legacyPaths.has(view.routePattern)).toBe(false);
    }

    for (const key of routeKeys) {
      expect(seenKeys.has(key)).toBe(true);
    }
    expect(VIEW_REGISTRY.length).toBe(routeKeys.length);
  });

  it('points every screenModule to an existing file on disk', () => {
    for (const view of VIEW_REGISTRY) {
      const abs = path.join(REPO_ROOT, view.screenModule);
      expect(fs.existsSync(abs), `Missing screenModule for ${view.id}: ${view.screenModule}`).toBe(true);
    }
  });

  it('maps every testIdPrefixes entry to real keys in TEST_IDS', () => {
    const testIdKeys = collectTestIdKeys(TEST_IDS as unknown as Record<string, unknown>);
    for (const view of VIEW_REGISTRY) {
      expect(view.testIdPrefixes.length).toBeGreaterThan(0);
      for (const prefix of view.testIdPrefixes) {
        const hasMatch = testIdKeys.some((k) => k.startsWith(prefix));
        expect(hasMatch, `Prefix '${prefix}' on ${view.id} matched 0 TEST_IDS keys`).toBe(true);
      }
    }
  });

  it('maps every webMcpTools entry to a registered UI or domain agent tool', () => {
    const knownTools = new Set<string>([
      ...exportPlaygroundUiToolsManifest().map((t) => t.name),
      ...DOMAIN_AGENT_TOOLS.map((t) => t.name),
    ]);

    for (const view of VIEW_REGISTRY) {
      for (const toolName of view.webMcpTools) {
        expect(knownTools.has(toolName), `Unknown WebMCP tool '${toolName}' on ${view.id}`).toBe(true);
      }
    }
  });
});
