/**
 * Unified Integration Scenario Catalog (`packages/engine/tests/scenarios/`).
 *
 * Auto-discovers every `*.scenario.md` file organized by business capability
 * (`language/`, `protocols/`, `analytics/`, `queries/`, `lifecycle/`) and runs
 * each through the unified Given -> When -> Then engine pipeline:
 *   Parse + Dialects -> JIT/ScriptRuntime (MockClock) -> Analytics Shake-Out -> Lifecycle -> SqlStorage + WQL.
 *
 * Also verifies lossless Markdown serialization round-trip for every scenario file.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import {
  assertUnifiedScenario,
  formatUnifiedScenarioMarkdown,
  parseUnifiedScenarioMarkdown,
} from '../scenario';

const SCENARIOS_ROOT = __dirname;

function discoverScenarios(dir: string, acc: string[] = []): string[] {
  if (!existsSync(dir)) return acc;
  for (const entry of readdirSync(dir).sort()) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      discoverScenarios(full, acc);
    } else if (entry.endsWith('.scenario.md')) {
      acc.push(full);
    }
  }
  return acc;
}

const SCENARIO_FILES = discoverScenarios(SCENARIOS_ROOT);

describe('unified integration scenario catalog (Given -> When -> Then)', () => {
  if (SCENARIO_FILES.length === 0) {
    it.skip('no .scenario.md files discovered', () => {});
    return;
  }

  describe.each(
    SCENARIO_FILES.map((fullPath) => [relative(SCENARIOS_ROOT, fullPath), fullPath] as const),
  )('%s', (relPath, fullPath) => {
    const raw = readFileSync(fullPath, 'utf-8');
    const scenario = parseUnifiedScenarioMarkdown(raw, relPath);

    it(scenario.title, async () => {
      const result = await assertUnifiedScenario(scenario);
      expect(result.passed).toBe(true);
    });

    it('round-trips cleanly through Markdown serialization', () => {
      const serialized = formatUnifiedScenarioMarkdown(scenario);
      const reparsed = parseUnifiedScenarioMarkdown(serialized, `${relPath} (round-trip)`);
      expect(reparsed).toEqual(scenario);
    });
  });

  it('supports programmatic TypeScript scenarios via assertUnifiedScenario', async () => {
    const result = await assertUnifiedScenario({
      title: 'Programmatic EMOM Parse + Execute + WQL Query',
      capability: 'protocols',
      given: {
        script: '(2) :30 EMOM\n  5 Pullups',
        dialect: 'time',
      },
      when: {
        steps: [
          { action: { kind: 'start' }, expect: { status: 'idle', depth: 2 } },
          { action: { kind: 'next' }, expect: { status: 'running', round: { blockType: 'EMOM', current: 1, total: 2 } } },
          { action: { kind: 'tick', ms: 30_000 }, expect: { round: { blockType: 'EMOM', current: 2, total: 2 } } },
          { action: { kind: 'tick', ms: 30_000 }, expect: { status: 'completed', depth: 0 } },
        ],
        queries: [
          { wql: 'sum:rep{}', expectValue: 10 },
          { wql: ':session{}', expectRowCount: 1 },
        ],
      },
      then: {
        assertions: ['invariants', 'analytics[metric="rep"] == 10 reps'],
      },
    });
    expect(result.passed).toBe(true);
    expect(result.queryResults).toHaveLength(2);
  });
});
