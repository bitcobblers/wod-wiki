import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import {
  buildPresetScenarios,
  formatUnifiedScenarioMarkdown,
  parseScenarioForBuilder,
  resolveInitialPreset,
  sanitizeScenarioFilename,
} from '../src/runtime-scenarios/scenarioCodec';

function collectFiles(dir: string, suffix: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) {
      collectFiles(full, suffix, acc);
    } else if (entry.endsWith(suffix)) {
      acc.push(full);
    }
  }
  return acc;
}

describe('RuntimeScenarioBuilder unified .scenario.md codec', () => {
  it('parses every unified .scenario.md fixture in packages/engine/tests/scenarios/', () => {
    const scenariosDir = path.resolve(import.meta.dirname, '../../../packages/engine/tests/scenarios');
    const files = collectFiles(scenariosDir, '.scenario.md');
    expect(files.length).toBeGreaterThan(0);

    for (const file of files) {
      const raw = readFileSync(file, 'utf8');
      const parsed = parseScenarioForBuilder(raw, path.basename(file));
      expect(parsed.runtime.title.length).toBeGreaterThan(0);
      expect(parsed.runtime.script.length).toBeGreaterThan(0);
      expect(parsed.runtime.steps.length).toBeGreaterThanOrEqual(1);
    }
  });

  it('gracefully handles parse-only .scenario.md fixtures without ## Timeline', () => {
    const raw = [
      '---',
      'title: "Parse Only Test"',
      'capability: language',
      'match: closed',
      'withoutDialects: true',
      '---',
      '',
      '## Script',
      '',
      '```wod',
      '10 Pull-ups',
      '```',
      '',
      '## Expect Parse',
      '',
      '### Line 1',
      '- Rep 10 @parser',
      '- Effort "Pull-ups" @parser',
      '',
    ].join('\n');

    const parsed = parseScenarioForBuilder(raw, 'parse-only.scenario.md');
    expect(parsed.hasTimeline).toBe(false);
    expect(parsed.meta.capability).toBe('language');
    expect(parsed.meta.match).toBe('closed');
    expect(parsed.meta.withoutDialects).toBe(true);
    expect(parsed.runtime.steps).toHaveLength(1);
    expect(parsed.runtime.steps[0].action).toEqual({ kind: 'start' });
    expect(parsed.meta.extraSections).toHaveLength(1);
    expect(parsed.meta.extraSections[0].name).toBe('Expect Parse');
  });

  it('round-trips unified frontmatter and extra sections via formatUnifiedScenarioMarkdown', () => {
    const raw = [
      '---',
      'title: "EMOM + WQL"',
      'capability: queries',
      'dialect: time',
      'startedAt: 1700000000000',
      '---',
      '',
      '## Script',
      '',
      '```wod',
      '(3) :60 EMOM',
      '  5 Pullups',
      '```',
      '',
      '## Timeline',
      '',
      '### 0. start',
      '- depth: 2',
      '',
      '## Queries',
      '',
      '- `sum:rep{}` => value: 15',
      '',
    ].join('\n');

    const parsed = parseScenarioForBuilder(raw, 'emom-wql.scenario.md');
    const exported = formatUnifiedScenarioMarkdown(parsed.runtime, parsed.meta);
    expect(exported).toContain('capability: queries');
    expect(exported).toContain('startedAt: 1700000000000');
    expect(exported).toContain('## Queries');
    expect(exported).toContain('- `sum:rep{}` => value: 15');

    const reparsed = parseScenarioForBuilder(exported, 'emom-wql.scenario.md');
    expect(reparsed.meta.capability).toBe('queries');
    expect(reparsed.meta.startedAt).toBe('1700000000000');
    expect(reparsed.meta.extraSections).toHaveLength(1);
  });

  it('deduplicates unified and legacy modules in favor of unified .scenario.md', () => {
    const sampleRaw = [
      '---',
      'title: "Shared Fixture"',
      'capability: analytics',
      '---',
      '',
      '## Script',
      '',
      '```log',
      '5 Back Squat 100kg',
      '```',
      '',
      '## Timeline',
      '',
      '### 0. start',
      '',
    ].join('\n');

    const legacyRaw = [
      '---',
      'title: "Legacy Version"',
      '---',
      '',
      '## Script',
      '',
      '```log',
      '5 Back Squat 100kg',
      '```',
      '',
      '## Timeline',
      '',
      '### 0. start',
      '',
    ].join('\n');

    const presets = buildPresetScenarios(
      { '../../../../packages/engine/tests/scenarios/analytics/shared.scenario.md': sampleRaw },
      { '../../../../packages/lang/tests/fixtures/runtime/shared.md': legacyRaw },
    );

    expect(presets).toHaveLength(1);
    expect(presets[0].sourceKind).toBe('unified');
    expect(presets[0].parsed.runtime.title).toBe('Shared Fixture');
    expect(resolveInitialPreset(presets, 'shared')?.id).toBe('shared');
    expect(resolveInitialPreset(presets, 'missing-slug')?.id).toBe('shared');
  });

  it('sanitizes filenames to .scenario.md', () => {
    expect(sanitizeScenarioFilename('emom-basic.md')).toBe('emom-basic.scenario.md');
    expect(sanitizeScenarioFilename('emom-basic.scenario.md')).toBe('emom-basic.scenario.md');
    expect(sanitizeScenarioFilename('My Custom AMRAP!')).toBe('my-custom-amrap.scenario.md');
  });
});
