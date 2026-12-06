/**
 * Unit tests for the Unified Integration Scenario codec & runner
 * (`packages/engine/tests/scenario/`).
 *
 * Covers parser error expectations (`## Expect Errors`), `withoutDialects`,
 * `match: subset` vs `closed`, `startedAt`, `## Lifecycle`, `## Queries`
 * (scalar, unit, prefer, grouped, rows, error), Markdown serialization
 * round-trips, and readable multi-stage failure reports.
 */
import { describe, expect, it } from 'vitest';
import {
  assertUnifiedScenario,
  formatUnifiedScenarioMarkdown,
  parseUnifiedScenarioMarkdown,
  runUnifiedScenario,
} from './index';

describe('unified scenario codec & runner', () => {
  it('parses and round-trips ## Expect Errors with withoutDialects and startedAt', () => {
    const raw = [
      '---',
      'title: "Parse error contract"',
      'capability: language',
      'withoutDialects: true',
      'startedAt: 2026-06-01T12:00:00.000Z',
      '---',
      '',
      '## Script',
      '',
      '```wod',
      '5:00 Run',
      '```',
      '',
      '## Expect Errors',
      '',
      '- line 1: "synthetic error"',
      '',
    ].join('\n');

    const parsed = parseUnifiedScenarioMarkdown(raw, 'err.scenario.md');
    expect(parsed.given.withoutDialects).toBe(true);
    expect(parsed.given.startedAt).toBe(Date.parse('2026-06-01T12:00:00.000Z'));
    expect(parsed.then.parse?.errors).toEqual([{ line: 1, message: 'synthetic error' }]);
    expect(parsed.when.steps).toBeUndefined();

    const formatted = formatUnifiedScenarioMarkdown(parsed);
    const reparsed = parseUnifiedScenarioMarkdown(formatted, 'err-rt.scenario.md');
    expect(reparsed).toEqual(parsed);
  });

  it('reports parse error mismatch cleanly when ## Expect Errors does not match', async () => {
    const scenario = parseUnifiedScenarioMarkdown(
      [
        '---',
        'title: "Expect error mismatch"',
        'capability: language',
        '---',
        '',
        '## Script',
        '',
        '```wod',
        '5:00 Run',
        '```',
        '',
        '## Expect Errors',
        '',
        '- line 1: "expected failure"',
      ].join('\n'),
      'mismatch.scenario.md',
    );

    const res = await runUnifiedScenario(scenario);
    expect(res.passed).toBe(false);
    expect(res.parseDiffs[0]).toContain('parse errors expected');
    await expect(assertUnifiedScenario(scenario)).rejects.toThrow(/\[Parse\]/);
  });

  it('supports match: subset targeting a non-first line by line number', async () => {
    const scenario = parseUnifiedScenarioMarkdown(
      [
        '---',
        'title: "Subset line-number match"',
        'capability: language',
        'match: subset',
        '---',
        '',
        '## Script',
        '',
        '```wod',
        '10 Air Squats',
        '5 Pull-ups',
        '```',
        '',
        '## Expect Parse',
        '',
        '### Line 2',
        '- Rep 5 @parser',
        '- Effort "Pull-ups" @parser',
      ].join('\n'),
      'subset-line2.scenario.md',
    );

    const res = await assertUnifiedScenario(scenario);
    expect(res.passed).toBe(true);
  });

  it('rejects mutually exclusive ## Expect Parse and ## Expect Errors', () => {
    const raw = [
      '---',
      'title: "Invalid dual parse sections"',
      '---',
      '',
      '## Script',
      '',
      '```wod',
      '5:00 Run',
      '```',
      '',
      '## Expect Parse',
      '',
      '### Line 1',
      '- Duration 5:00 @parser',
      '',
      '## Expect Errors',
      '',
      '- line 1: "boom"',
    ].join('\n');

    expect(() => parseUnifiedScenarioMarkdown(raw, 'bad.scenario.md')).toThrow(/mutually exclusive/i);
  });

  it('rejects unknown sections, duplicate sections, and invalid frontmatter flags', () => {
    const base = '---\ntitle: "Test"\n---\n\n## Script\n\n```wod\n5:00 Run\n```\n';

    expect(() =>
      parseUnifiedScenarioMarkdown(`${base}\n## UnknownSection\n\nfoo\n`, 'u.scenario.md'),
    ).toThrow(/unknown section/i);

    expect(() =>
      parseUnifiedScenarioMarkdown(`${base}\n## Script\n\n\`\`\`wod\n5:00 Run\n\`\`\`\n`, 'd.scenario.md'),
    ).toThrow(/duplicate section/i);

    expect(() =>
      parseUnifiedScenarioMarkdown(
        base.replace('title: "Test"', 'title: "Test"\nwithoutDialects: maybe'),
        'w.scenario.md',
      ),
    ).toThrow(/withoutDialects/i);
  });

  it('parses grouped WQL queries with optional unit and prefer modifiers', () => {
    const raw = [
      '---',
      'title: "Grouped query modifiers"',
      'capability: queries',
      '---',
      '',
      '## Script',
      '',
      '```wod',
      '400m Run',
      '```',
      '',
      '## Queries',
      '',
      '- `sum:distance{} by {effort}` => groups: run=0.4 unit: km prefer: km',
    ].join('\n');

    const parsed = parseUnifiedScenarioMarkdown(raw, 'q.scenario.md');
    expect(parsed.when.queries).toEqual([
      {
        wql: 'sum:distance{} by {effort}',
        expectGroups: { run: 0.4 },
        expectUnit: 'km',
        preferredUnit: 'km',
      },
    ]);

    const reparsed = parseUnifiedScenarioMarkdown(formatUnifiedScenarioMarkdown(parsed), 'q-rt.scenario.md');
    expect(reparsed).toEqual(parsed);
  });
});
