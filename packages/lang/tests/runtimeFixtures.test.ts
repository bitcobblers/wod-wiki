/**
 * Runtime scenario fixture catalog driver.
 *
 * Discovers `tests/fixtures/runtime/*.md` — one file = one scenario test,
 * zero TypeScript changes needed to add a new runtime validation scenario.
 * Uses the exact `parseRuntimeScenarioMarkdown` + `runRuntimeScenario`
 * pipeline shared with the Storybook Runtime Scenario Builder & Runner.
 */

import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  formatActionToken,
  formatRuntimeScenarioMarkdown,
  parseRuntimeScenarioMarkdown,
  runRuntimeScenario,
} from '../src/runtime-scenario';

const FIXTURE_DIR = join(__dirname, 'fixtures/runtime');
const FILES = readdirSync(FIXTURE_DIR)
  .filter((f) => f.endsWith('.md'))
  .sort();

describe('runtime scenario fixture catalog', () => {
  if (FILES.length === 0) {
    it.skip('no runtime fixtures discovered', () => {});
    return;
  }

  describe.each(FILES)('%s', (file) => {
    const raw = readFileSync(join(FIXTURE_DIR, file), 'utf-8');
    const scenario = parseRuntimeScenarioMarkdown(raw, `fixtures/runtime/${file}`);

    it(scenario.title, () => {
      const result = runRuntimeScenario(scenario);

      if (result.parseErrors.length > 0) {
        throw new Error(
          `Parse errors in ${file}:\n` +
            result.parseErrors.map((e) => `  line ${e.line}: ${e.message}`).join('\n'),
        );
      }

      const failures: string[] = [];
      for (const step of result.steps) {
        if (step.diffs.length === 0) continue;
        const header = `Step ${step.stepIndex} (${formatActionToken(step.action)})${step.note ? ` — ${step.note}` : ''}`;
        for (const d of step.diffs) {
          failures.push(`  ${header}: ${d.field} expected ${d.expected}, got ${d.actual}`);
        }
      }
      for (const a of result.assertionDiffs) {
        failures.push(`  Assertion "${a.expression}": expected ${a.expected}, got ${a.actual}`);
      }

      if (failures.length > 0) {
        throw new Error(`Runtime scenario "${scenario.title}" failed:\n${failures.join('\n')}`);
      }

      expect(result.status).toBe('pass');
    });

    it('round-trips cleanly through Markdown serialization', () => {
      const serialized = formatRuntimeScenarioMarkdown(scenario);
      const reparsed = parseRuntimeScenarioMarkdown(serialized, `${file} (round-trip)`);
      expect(reparsed).toEqual(scenario);
    });
  });
});
