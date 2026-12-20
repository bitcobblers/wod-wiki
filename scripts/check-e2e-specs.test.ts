import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'bun:test';
import { validateE2eSpecCrosswalk } from './check-e2e-specs';

describe('validateE2eSpecCrosswalk (spec-lint)', () => {
  it('passes when Level-1 Markdown spec and Level-2 .e2e.ts script match 1:1', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-lint-ok-'));
    try {
      mkdirSync(join(dir, 'e2e/specs/feeds'), { recursive: true });
      mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });
      writeFileSync(
        join(dir, 'e2e/specs/feeds/publication-visibility.md'),
        [
          '---',
          'domain: feeds',
          'specFile: e2e/live-app/publication-visibility.e2e.ts',
          'routes: [/note/:noteId, /feeds]',
          'personas: [Feed Publisher]',
          'viewports: [desktop, mobile-375]',
          'priority: P0-gate',
          '---',
          '',
          '# FED-03 — Publication Visibility & Feed Export',
          '',
          '### Scenario 1: Publication Visibility ladder',
          'Given a private Journal Note and a user Notebook:',
          '1. Publisher promotes the Note and marks the Notebook public.',
          '- expect: PublicationPill transitions to Published Note.',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'e2e/live-app/publication-visibility.e2e.ts'),
        "// spec: e2e/specs/feeds/publication-visibility.md\nimport { test } from '../fixtures/playgroundActor';\ntest('noop', async ({ page }) => { await page.setViewportSize({ width: 375, height: 812 }); });\n",
      );

      expect(validateE2eSpecCrosswalk(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reports missing frontmatter keys, missing expect bullets, missing H1, and broken // spec: headers', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-lint-bad-'));
    try {
      mkdirSync(join(dir, 'e2e/specs/journal'), { recursive: true });
      mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });
      writeFileSync(
        join(dir, 'e2e/specs/journal/broken.md'),
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/broken.e2e.ts',
          '---',
          '',
          '### Scenario 1: Missing fields',
          '1. Athlete opens /journal.',
          '',
        ].join('\n'),
      );
      writeFileSync(join(dir, 'e2e/live-app/broken.e2e.ts'), "import { test } from '@playwright/test';\n");

      const issues = validateE2eSpecCrosswalk(dir);
      expect(issues.some((i) => i.message.includes("Missing required frontmatter key 'routes:'"))).toBe(true);
      expect(issues.some((i) => i.message.includes('H1 heading'))).toBe(true);
      expect(issues.some((i) => i.message.includes('Given'))).toBe(true);
      expect(issues.some((i) => i.message.includes('- expect:'))).toBe(true);
      expect(issues.some((i) => i.message.includes("Missing '// spec: e2e/specs/journal/broken.md'"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces allowed domain, priority, bracketed list syntax, and viewport tokens', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-lint-enums-'));
    try {
      mkdirSync(join(dir, 'e2e/specs/journal'), { recursive: true });
      mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });
      writeFileSync(
        join(dir, 'e2e/specs/journal/drift.md'),
        [
          '---',
          'domain: analytics',
          'specFile: e2e/live-app/drift.e2e.ts',
          'routes: /journal, /note/:noteId',
          'personas: [Athlete]',
          'viewports: [1280x800, mobile-375]',
          'priority: P0',
          '---',
          '',
          '# Drift Test',
          '',
          '### Scenario 1: Enum checks',
          'Given a workspace:',
          '1. Athlete opens /journal.',
          '- expect: stream renders.',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'e2e/live-app/drift.e2e.ts'),
        "// spec: e2e/specs/journal/drift.md\nimport { test } from '../fixtures/playgroundActor';\ntest('noop', async () => {});\n",
      );

      const issues = validateE2eSpecCrosswalk(dir);
      expect(issues.some((i) => i.message.includes("does not match parent folder 'journal'"))).toBe(true);
      expect(issues.some((i) => i.message.includes("Invalid frontmatter priority 'P0'"))).toBe(true);
      expect(issues.some((i) => i.message.includes("Frontmatter 'routes:' must be a non-empty bracketed list"))).toBe(true);
      expect(issues.some((i) => i.message.includes("Invalid viewport token '1280x800'"))).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects any unpaired .e2e.ts script in e2e/live-app/ without a // spec: header', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-lint-unpaired-'));
    try {
      mkdirSync(join(dir, 'e2e/specs/journal'), { recursive: true });
      mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });

      writeFileSync(
        join(dir, 'e2e/specs/journal/paired.md'),
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/paired.e2e.ts',
          'routes: [/journal]',
          'personas: [Athlete]',
          'viewports: [desktop]',
          'priority: P1',
          '---',
          '',
          '# JRN-99 — Paired Spec',
          '',
          '### Scenario 1: Paired',
          'Given a workspace:',
          '1. Athlete opens /journal.',
          '- expect: stream renders.',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'e2e/live-app/paired.e2e.ts'),
        "// spec: e2e/specs/journal/paired.md\nimport { test } from '../fixtures/playgroundActor';\ntest('noop', async () => {});\n",
      );
      writeFileSync(join(dir, 'e2e/live-app/brand-new-unpaired.e2e.ts'), "import { test } from '@playwright/test';\n");

      const issues = validateE2eSpecCrosswalk(dir);
      expect(issues).toHaveLength(1);
      expect(issues[0]?.file).toBe('e2e/live-app/brand-new-unpaired.e2e.ts');
      expect(issues[0]?.message).toContain('unpaired E2E specs are not allowed');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects an .e2e.ts script whose // spec: header points to a non-spec file such as e2e/specs/README.md', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-lint-non-spec-'));
    try {
      mkdirSync(join(dir, 'e2e/specs/journal'), { recursive: true });
      mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });

      writeFileSync(join(dir, 'e2e/specs/README.md'), '# E2E Specs Index\n');
      writeFileSync(
        join(dir, 'e2e/live-app/bypass-readme.e2e.ts'),
        "// spec: e2e/specs/README.md\nimport { test } from '@playwright/test';\n",
      );
      writeFileSync(
        join(dir, 'e2e/live-app/bypass-dir.e2e.ts'),
        "// spec: e2e/specs\nimport { test } from '@playwright/test';\n",
      );

      const issues = validateE2eSpecCrosswalk(dir);
      expect(issues).toHaveLength(2);
      expect(issues[0]?.file).toBe('e2e/live-app/bypass-dir.e2e.ts');
      expect(issues[0]?.message).toContain('does not reference a valid Level-1 Markdown spec in e2e/specs/');
      expect(issues[1]?.file).toBe('e2e/live-app/bypass-readme.e2e.ts');
      expect(issues[1]?.message).toContain('does not reference a valid Level-1 Markdown spec in e2e/specs/');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces mobile-375 viewport parity across inline setViewportSize and journal-mobile-375 config', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-lint-mobile375-'));
    try {
      mkdirSync(join(dir, 'e2e/specs/journal'), { recursive: true });
      mkdirSync(join(dir, 'e2e/specs/analytics'), { recursive: true });
      mkdirSync(join(dir, 'e2e/specs/feeds'), { recursive: true });
      mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });

      writeFileSync(
        join(dir, 'playwright.journal.config.ts'),
        [
          "export const MOBILE_375_LEVEL2_SPECS = ['e2e/live-app/project-matched.e2e.ts'];",
          'export function resolveMobile375TestMatch() { return MOBILE_375_LEVEL2_SPECS; }',
          'export default {',
          '  projects: [',
          "    { name: 'journal-chromium', testMatch: ['**/live-app/**/*.e2e.ts'] },",
          "    { name: 'journal-mobile-375', testMatch: resolveMobile375TestMatch() },",
          '  ],',
          '};',
          '',
        ].join('\n'),
      );

      // 1. Passing via journal-mobile-375 project match (no inline setViewportSize(375))
      writeFileSync(
        join(dir, 'e2e/specs/analytics/project-matched.md'),
        [
          '---',
          'domain: analytics',
          'specFile: e2e/live-app/project-matched.e2e.ts',
          'routes: [/dashboards]',
          'personas: [Athlete]',
          'viewports: [desktop, mobile-375]',
          'priority: P1-core',
          '---',
          '',
          '# ANL-99 — Project Matched Mobile Spec',
          '',
          '### Scenario 1: Runs under journal-mobile-375 project',
          'Given a seeded workspace:',
          '1. Athlete opens /dashboards.',
          '- expect: cards fit 375px without overflow.',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'e2e/live-app/project-matched.e2e.ts'),
        "// spec: e2e/specs/analytics/project-matched.md\nimport { test } from '../fixtures/playgroundActor';\ntest('adapts', async ({ app }) => { await app.wql.openDashboards(); });\n",
      );

      // 2. Passing via viewport table + inline setViewportSize
      writeFileSync(
        join(dir, 'e2e/specs/feeds/inline-mobile.md'),
        [
          '---',
          'domain: feeds',
          'specFile: e2e/live-app/inline-mobile.e2e.ts',
          'routes: [/load]',
          'personas: [Athlete]',
          'viewports: [desktop, mobile-375]',
          'priority: P1',
          '---',
          '',
          '# FED-99 — Inline Mobile Spec',
          '',
          '### Scenario 1: Exercises 375x812 inline',
          'Given a portable archive:',
          '1. Athlete opens /load at 375x812.',
          '- expect: intake renders with zero overflow.',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'e2e/live-app/inline-mobile.e2e.ts'),
        [
          '// spec: e2e/specs/feeds/inline-mobile.md',
          "import { test } from '../fixtures/playgroundActor';",
          'const VIEWPORTS = [{ width: 1280, height: 900 }, { width: 375, height: 812 }] as const;',
          "test('inline mobile', async ({ page }) => { for (const vp of VIEWPORTS) await page.setViewportSize(vp); });",
          '',
        ].join('\n'),
      );

      // 3. Failing: declares mobile-375 in .md, missing from journal-mobile-375 AND only desktop/comment in .e2e.ts
      writeFileSync(
        join(dir, 'e2e/specs/journal/missing-mobile.md'),
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/missing-mobile.e2e.ts',
          'routes: [/journal]',
          'personas: [Athlete]',
          'viewports: [desktop, mobile-375]',
          'priority: P1',
          '---',
          '',
          '# JRN-98 — Missing Mobile Coverage',
          '',
          '### Scenario 1: Forgot mobile viewport',
          'Given a workspace:',
          '1. Athlete opens /journal.',
          '- expect: stream renders.',
          '',
        ].join('\n'),
      );
      writeFileSync(
        join(dir, 'e2e/live-app/missing-mobile.e2e.ts'),
        [
          '// spec: e2e/specs/journal/missing-mobile.md',
          "import { test } from '../fixtures/playgroundActor';",
          '// TODO: await page.setViewportSize({ width: 375, height: 812 });',
          "test('desktop only', async ({ page }) => { await page.setViewportSize({ width: 1280, height: 900 }); });",
          '',
        ].join('\n'),
      );

      const issues = validateE2eSpecCrosswalk(dir);
      expect(issues).toHaveLength(1);
      expect(issues[0]?.file).toBe('e2e/specs/journal/missing-mobile.md');
      expect(issues[0]?.message).toContain("Declares 'mobile-375' in 'viewports:'");
      expect(issues[0]?.message).toContain('journal-mobile-375');
      expect(issues[0]?.message).toContain('setViewportSize');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('validates the live repository with 100% strict 1:1 pairing and zero crosswalk drift', () => {
    const repoRoot = join(import.meta.dirname, '..');
    expect(validateE2eSpecCrosswalk(repoRoot)).toEqual([]);
  });
});

describe('validateE2eSpecCrosswalk (ADR-0014 scenario expectations)', () => {
  function writePaired(
    dir: string,
    mdRel: string,
    mdLines: string[],
    tsRel: string,
    tsBody: string[],
  ): void {
    mkdirSync(join(dir, mdRel, '..'), { recursive: true });
    mkdirSync(join(dir, 'e2e/live-app'), { recursive: true });
    writeFileSync(join(dir, mdRel), [...mdLines, ''].join('\n'));
    writeFileSync(join(dir, tsRel), tsBody.join('\n') + '\n');
  }

  it('accepts canonical ### <JOURNEY>.<NN> headings with typed expect tags and 1:1 [ID.NN] parity', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-adr14-ok-'));
    try {
      writePaired(
        dir,
        'e2e/specs/journal/canonical.md',
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/canonical.e2e.ts',
          'routes: [/journal]',
          'personas: [Athlete]',
          'viewports: [desktop]',
          'priority: P0-gate',
          "workflows: [process:daily-note-authoring]",
          "concepts: [idea:note, idea:storage-adapter]",
          "adrs: ['0006', '0010']",
          'oracle: both',
          '---',
          '',
          '# JRN-42 — Canonical Alignment',
          '',
          '### JRN-42.01 — First canonical scenario',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect [persistence]: the draft survives reload.',
          '- expect: the stream renders.',
          '- expect [console]: console stays clean.',
          '',
          '### JRN-42.02 — Second canonical scenario',
          '> beat: Prove · views: [/journal] · concepts: [idea:note]',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect [ui]: rows are visible.',
          '',
        ],
        'e2e/live-app/canonical.e2e.ts',
        [
          "// spec: e2e/specs/journal/canonical.md",
          "import { test } from '../fixtures/playgroundActor';",
          "test('[JRN-42.01] first canonical scenario', async ({ app }) => {});",
          "test('[JRN-42.02] second canonical scenario', async ({ app }) => {});",
        ],
      );

      expect(validateE2eSpecCrosswalk(dir)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects invalid oracle, invalid expectation category, and non-bracketed alignment lists', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-adr14-bad-'));
    try {
      writePaired(
        dir,
        'e2e/specs/journal/drift14.md',
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/drift14.e2e.ts',
          'routes: [/journal]',
          'personas: [Athlete]',
          'viewports: [desktop]',
          'priority: P0-gate',
          'workflows: process:daily-note-authoring',
          'oracle: manual',
          '---',
          '',
          '# JRN-41 — Drifted Alignment',
          '',
          '### Scenario 1: Legacy headings still work',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect [visual]: wrong category tag.',
          '- expect: the stream renders.',
          '',
        ],
        'e2e/live-app/drift14.e2e.ts',
        [
          "// spec: e2e/specs/journal/drift14.md",
          "import { test } from '../fixtures/playgroundActor';",
          "test('legacy', async ({ app }) => {});",
        ],
      );

      const issues = validateE2eSpecCrosswalk(dir);
      expect(issues.some((i) => i.message.includes("Invalid frontmatter oracle 'manual'"))).toBe(true);
      expect(issues.some((i) => i.message.includes("Invalid expectation category '[visual]'"))).toBe(true);
      expect(
        issues.some((i) => i.message.includes("Frontmatter 'workflows:' must be a non-empty bracketed list")),
      ).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('enforces bidirectional [JOURNEY.NN] parity, journey prefix, and uniqueness', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-adr14-parity-'));
    try {
      writePaired(
        dir,
        'e2e/specs/journal/parity.md',
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/parity.e2e.ts',
          'routes: [/journal]',
          'personas: [Athlete]',
          'viewports: [desktop]',
          'priority: P0-gate',
          '---',
          '',
          '# JRN-40 — Parity Drift',
          '',
          '### JRN-40.01 — Missing from Playwright',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect: the stream renders.',
          '',
          '### JRN-40.02 — Duplicate heading',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect: the stream renders.',
          '',
          '### JRN-40.02 — Duplicate heading again',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect: the stream renders.',
          '',
        ],
        'e2e/live-app/parity.e2e.ts',
        [
          "// spec: e2e/specs/journal/parity.md",
          "import { test } from '../fixtures/playgroundActor';",
          "test('[JRN-40.02] duplicate heading', async ({ app }) => {});",
          "test('[JRN-40.09] orphan Playwright prefix', async ({ app }) => {});",
          "test('[JRN-41.01] foreign journey prefix', async ({ app }) => {});",
        ],
      );

      const issues = validateE2eSpecCrosswalk(dir);
      expect(
        issues.some((i) =>
          i.message.includes("Markdown scenario 'JRN-40.01' has no '[JRN-40.01]' prefix"),
        ),
      ).toBe(true);
      expect(
        issues.some((i) =>
          i.message.includes("Playwright test title prefix '[JRN-40.09]' has no matching"),
        ),
      ).toBe(true);
      expect(
        issues.some((i) =>
          i.message.includes("Playwright test title prefix '[JRN-41.01]' has no matching"),
        ),
      ).toBe(true);
      expect(issues.some((i) => i.message.includes("Duplicate scenario ID 'JRN-40.02'"))).toBe(true);
      // Duplicate IDs are still registered, so JRN-40.02 itself is satisfied.
      expect(
        issues.some((i) =>
          i.message.includes("Markdown scenario 'JRN-40.02' has no '[JRN-40.02]' prefix"),
        ),
      ).toBe(false);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects a canonical scenario ID that breaks the H1 journey prefix', () => {
    const dir = mkdtempSync(join(tmpdir(), 'wod-spec-adr14-prefix-'));
    try {
      writePaired(
        dir,
        'e2e/specs/journal/prefix.md',
        [
          '---',
          'domain: journal',
          'specFile: e2e/live-app/prefix.e2e.ts',
          'routes: [/journal]',
          'personas: [Athlete]',
          'viewports: [desktop]',
          'priority: P0-gate',
          '---',
          '',
          '# JRN-39 — Foreign Prefix',
          '',
          '### NBK-39.01 — Wrong journey prefix',
          'Given a seeded workspace:',
          '1. Athlete opens /journal.',
          '- expect: the stream renders.',
          '',
        ],
        'e2e/live-app/prefix.e2e.ts',
        [
          "// spec: e2e/specs/journal/prefix.md",
          "import { test } from '../fixtures/playgroundActor';",
          "test('[NBK-39.01] wrong journey prefix', async ({ app }) => {});",
        ],
      );

      const issues = validateE2eSpecCrosswalk(dir);
      expect(
        issues.some((i) =>
          i.message.includes("does not start with the document journey prefix 'JRN-39.'"),
        ),
      ).toBe(true);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
