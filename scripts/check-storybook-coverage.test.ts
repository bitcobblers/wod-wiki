import { describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
  DEFAULT_PLAN_PATH,
  REPO_ROOT,
  VALID_ATOMIC_TITLE_PREFIXES,
  WAVE2_BATCH_IDS,
  analyzeStorybookCoverage,
  auditMdxSource,
  auditStorySource,
  isPureReexportSource,
  matchExclusionRule,
  validateStoryTitle,
  type Wave2CoveragePlan,
} from './check-storybook-coverage';

function writeFixture(root: string, relPath: string, content: string): void {
  const full = path.join(root, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

describe('Storybook 7-tier Atomic title validation', () => {
  it('accepts all 7 valid Atomic prefixes including nested subgroups', () => {
    const validTitles = [
      '0. Foundations/Introduction',
      '0. Foundations/Design Tokens',
      '1. Atoms/Button',
      '2. Molecules/WodBlockCard',
      '3. Organisms/Editor & Authoring/NoteEditor',
      '3. Organisms/Timer & Cast/FullscreenTimer',
      '4. Templates/SidebarLayout',
      '5. Pages/SettingsPage',
      '6. Engine Workbench/Language Workbench',
    ];

    for (const title of validTitles) {
      expect(validateStoryTitle(title)).toEqual({ valid: true });
    }
    expect(VALID_ATOMIC_TITLE_PREFIXES).toHaveLength(7);
  });

  it('rejects legacy prefixes (Design System/, Components/, Workbench/)', () => {
    for (const legacy of [
      'Design System/Design Tokens',
      'Components/Timer/Workout Block Card',
      'Workbench/Language Workbench',
    ]) {
      const result = validateStoryTitle(legacy);
      expect(result.valid).toBe(false);
      expect(result.reason).toContain('Legacy title prefix');
    }
  });

  it('rejects inconsistent spaces around "/" and empty segments', () => {
    for (const bad of [
      '1. Atoms / Button',
      '3. Organisms/ Timer/Card',
      '2. Molecules /Card',
      '1. Atoms/',
      '1. Atoms//Button',
      '',
    ]) {
      const result = validateStoryTitle(bad);
      expect(result.valid).toBe(false);
    }
  });

  it('audits MDX <Meta title="..." /> and allows <Meta of={...} />', () => {
    const validMdx = auditMdxSource(
      'apps/storybook/src/design-system/Introduction.mdx',
      `import { Meta } from '@storybook/blocks';\n<Meta title="0. Foundations/Introduction" />\n# Intro\n`,
    );
    expect(validMdx.violations).toEqual([]);

    const ofMdx = auditMdxSource(
      'apps/storybook/src/atoms/Button.mdx',
      `import { Meta } from '@storybook/blocks';\nimport * as ButtonStories from './Button.stories';\n<Meta of={ButtonStories} />\n`,
    );
    expect(ofMdx.violations).toEqual([]);

    const legacyMdx = auditMdxSource(
      'apps/storybook/src/design-system/Introduction.mdx',
      `<Meta title="Design System/Introduction" />\n`,
    );
    expect(legacyMdx.violations).toHaveLength(1);
    expect(legacyMdx.violations[0].kind).toBe('invalid-title');

    const missingMdx = auditMdxSource(
      'apps/storybook/src/design-system/NoMeta.mdx',
      `# Missing Meta\n`,
    );
    expect(missingMdx.violations).toHaveLength(1);
    expect(missingMdx.violations[0].kind).toBe('missing-title');
  });
});

describe('Storybook autodocs tag validation', () => {
  it('passes when meta includes tags: ["autodocs"]', () => {
    const source = `
      import type { Meta, StoryObj } from '@storybook/react-vite';
      const meta = {
        title: '1. Atoms/Button',
        tags: ['autodocs'],
      } satisfies Meta;
      export default meta;
      export const Default: StoryObj = {};
    `;
    const audit = auditStorySource('apps/storybook/src/atoms/Button.stories.tsx', source);
    expect(audit.hasAutodocs).toBe(true);
    expect(audit.violations).toEqual([]);
  });

  it('flags missing tags or tags array without "autodocs"', () => {
    const missingTags = `
      const meta = {
        title: '1. Atoms/Button',
      };
      export default meta;
    `;
    const audit1 = auditStorySource('apps/storybook/src/atoms/Button.stories.tsx', missingTags);
    expect(audit1.hasAutodocs).toBe(false);
    expect(audit1.violations.map((v) => v.kind)).toEqual(['missing-autodocs']);

    const withoutAutodocs = `
      export default {
        title: '1. Atoms/Button',
        tags: ['stable'],
      };
    `;
    const audit2 = auditStorySource('apps/storybook/src/atoms/Button.stories.tsx', withoutAutodocs);
    expect(audit2.hasAutodocs).toBe(false);
    expect(audit2.violations.map((v) => v.kind)).toEqual(['missing-autodocs']);
  });
});

describe('Dead Controls detector', () => {
  it('flags 0-arg arrow, function expression, and shorthand render() when meta defines argTypes or args', () => {
    const source = `
      const meta = {
        title: '2. Molecules/SampleCard',
        tags: ['autodocs'],
        argTypes: { size: { control: 'select', options: ['sm', 'md'] } },
        args: { size: 'md' },
      };
      export default meta;

      export const DeadArrow = {
        render: () => <div />,
      };

      export const DeadFunctionExpr = {
        render: function () {
          return <div />;
        },
      };

      export const DeadMethod = {
        render() {
          return <div />;
        },
      };

      export const WiredArgs = {
        render: (args: { size: string }) => <div data-size={args.size} />,
      };

      export const ImplicitRender = {
        args: { size: 'sm' },
      };
    `;

    const audit = auditStorySource('apps/storybook/src/molecules/SampleCard.stories.tsx', source);
    const dead = audit.violations.filter((v) => v.kind === 'dead-controls');
    expect(dead.map((v) => v.storyName)).toEqual([
      'DeadArrow',
      'DeadFunctionExpr',
      'DeadMethod',
    ]);
  });

  it('exempts stories tagged "!dev" or disabling controls explicitly', () => {
    const source = `
      const meta = {
        title: '1. Atoms/Input',
        tags: ['autodocs'],
        args: { value: 'hello' },
      };
      export default meta;

      export const RegressionCheck = {
        tags: ['!dev'],
        render: () => <input />,
      };

      export const VisualMatrix = {
        parameters: { controls: { disable: true } },
        render: () => <div />,
      };
    `;

    const audit = auditStorySource('apps/storybook/src/atoms/Input.stories.tsx', source);
    expect(audit.violations).toEqual([]);
  });

  it('does not flag 0-arg render() when neither meta nor story defines argTypes/args', () => {
    const source = `
      const meta = {
        title: '2. Molecules/StaticPanel',
        tags: ['autodocs'],
      };
      export default meta;

      export const Overview = {
        render: () => <section />,
      };
    `;
    const audit = auditStorySource('apps/storybook/src/molecules/StaticPanel.stories.tsx', source);
    expect(audit.violations).toEqual([]);
  });
});

describe('Component exclusion rules and pure re-export detection', () => {
  it('excludes tests, specs, stories, and test directories', () => {
    expect(matchExclusionRule('packages/ui/src/primitives/primitives.test.tsx')?.id).toBe('test-or-story');
    expect(matchExclusionRule('apps/playground/src/foo.spec.tsx')?.id).toBe('test-or-story');
    expect(matchExclusionRule('apps/playground/src/foo.stories.tsx')?.id).toBe('test-or-story');
    expect(matchExclusionRule('apps/playground/src/templates/__tests__/SidebarLayout.test.tsx')?.id).toBe('test-or-story');
    expect(matchExclusionRule('apps/playground/src/testing/host.tsx')?.id).toBe('test-or-story');
  });

  it('excludes marketing, tour, canvas, landing-proto, and prototype surfaces', () => {
    expect(matchExclusionRule('apps/playground/app/tour/HomeTour.tsx')?.id).toBe('marketing-tour-canvas-proto');
    expect(matchExclusionRule('apps/playground/app/canvas/ScrollCanvasPage.tsx')?.id).toBe('marketing-tour-canvas-proto');
    expect(matchExclusionRule('apps/playground/app/landing-proto/Hero.tsx')?.id).toBe('marketing-tour-canvas-proto');
    expect(matchExclusionRule('apps/playground/app/pages/landing-proto/LandingShowcase.tsx')?.id).toBe('marketing-tour-canvas-proto');
    expect(matchExclusionRule('apps/playground/app/proto/ExperimentalView.tsx')?.id).toBe('marketing-tour-canvas-proto');
    expect(matchExclusionRule('apps/playground/app/pages/CalcAuthoringPrototypePage.tsx')?.id).toBe('marketing-tour-canvas-proto');
  });

  it('excludes infrastructure contexts, providers, hooks, entrypoints, and non-visual agent bridges while keeping AgentConfirmHost', () => {
    expect(matchExclusionRule('apps/playground/src/contexts/AudioContext.tsx')?.id).toBe('context-or-provider');
    expect(matchExclusionRule('apps/playground/src/contexts/ThemeProvider.tsx')?.id).toBe('context-or-provider');
    expect(matchExclusionRule('packages/lang/src/react/context/RuntimeContext.tsx')?.id).toBe('context-or-provider');
    expect(matchExclusionRule('apps/playground/app/hooks/useScriptBlockCommands.tsx')?.id).toBe('hook');
    expect(matchExclusionRule('packages/ui/src/widgets/useAnalyticsUnitPreference.tsx')?.id).toBe('hook');
    expect(matchExclusionRule('apps/playground/app/agent/EditorAgentTools.tsx')?.id).toBe('agent-bridge');
    expect(matchExclusionRule('apps/playground/app/agent/PlaygroundAgentBootstrap.tsx')?.id).toBe('agent-bridge');
    expect(matchExclusionRule('apps/playground/app/agent/AgentConfirmHost.tsx')).toBeNull();
    expect(matchExclusionRule('apps/playground/app/main.tsx')?.id).toBe('route-entrypoint-or-redirect');
    expect(matchExclusionRule('apps/playground/app/App.tsx')?.id).toBe('route-entrypoint-or-redirect');
    expect(matchExclusionRule('apps/playground/app/AppRoutes.tsx')?.id).toBe('route-entrypoint-or-redirect');
    expect(matchExclusionRule('apps/playground/app/receiver-rpc.tsx')?.id).toBe('route-entrypoint-or-redirect');
    expect(matchExclusionRule('apps/playground/src/components/index.tsx')?.id).toBe('route-entrypoint-or-redirect');
    expect(matchExclusionRule('apps/playground/src/components/organisms/editor/EditorCastBridge.tsx')?.id).toBe('renderless-or-cm6-infra');
    expect(matchExclusionRule('packages/ui/src/extensions/query-block-preview.tsx')?.id).toBe('renderless-or-cm6-infra');
  });

  it('keeps real visual UI components in scope', () => {
    const inScopeSamples = [
      'packages/ui/src/primitives/button.tsx',
      'packages/ui/src/widgets/WqlBars.tsx',
      'packages/lang/src/react/components/BlockTimerDisplay.tsx',
      'apps/playground/src/components/atoms/AudioToggle.tsx',
      'apps/playground/src/components/molecules/WodBlockCard.tsx',
      'apps/playground/app/agent/AgentConfirmHost.tsx',
      'apps/playground/app/pages/SettingsPage.tsx',
    ];
    for (const file of inScopeSamples) {
      expect(matchExclusionRule(file)).toBeNull();
    }
  });

  it('detects pure re-export shims without falsely flagging renderElement primitives', () => {
    expect(
      isPureReexportSource(`export { PRBadge, type PRBadgeProps } from '@bitcobblers/wod-wiki-ui';`),
    ).toBe(true);
    expect(
      isPureReexportSource(
        `import { renderElement } from '@ui-sdk/react/primitive';\nexport function Badge() { return renderElement('div', {}); }`,
      ),
    ).toBe(false);
  });
});

describe('End-to-end coverage mapping & barrel resolution', () => {
  it('traces barrel re-exports to exact component files without over-counting sibling widgets', () => {
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'wod-sb-coverage-'));
    try {
      // Packages UI barrel with two widgets
      writeFixture(dir, 'packages/ui/src/index.ts', `export * from './widgets';\n`);
      writeFixture(
        dir,
        'packages/ui/src/widgets/index.ts',
        `export { CoveredWidget } from './CoveredWidget';\nexport { UncoveredWidget } from './UncoveredWidget';\n`,
      );
      writeFixture(dir, 'packages/ui/src/widgets/CoveredWidget.tsx', `export function CoveredWidget() { return <div />; }\n`);
      writeFixture(dir, 'packages/ui/src/widgets/UncoveredWidget.tsx', `export function UncoveredWidget() { return <div />; }\n`);

      // Engine -> lang react re-export chain
      writeFixture(dir, 'packages/engine/src/react.ts', `export { BlockTimerDisplay } from '@bitcobblers/wod-wiki-lang/react';\n`);
      writeFixture(dir, 'packages/lang/src/react.ts', `export * from './react/index';\n`);
      writeFixture(dir, 'packages/lang/src/react/index.ts', `export { BlockTimerDisplay } from './components/BlockTimerDisplay';\n`);
      writeFixture(dir, 'packages/lang/src/react/components/BlockTimerDisplay.tsx', `export function BlockTimerDisplay() { return <span />; }\n`);

      // Excluded context & tour files
      writeFixture(dir, 'apps/playground/src/contexts/ThemeProvider.tsx', `export function ThemeProvider() { return <div />; }\n`);
      writeFixture(dir, 'apps/playground/app/tour/HomeTour.tsx', `export function HomeTour() { return <div />; }\n`);

      // Compliant story importing CoveredWidget via barrel and BlockTimerDisplay via engine/react
      writeFixture(
        dir,
        'apps/storybook/src/molecules/CoveredWidget.stories.tsx',
        `import { CoveredWidget } from '@bitcobblers/wod-wiki-ui';
import { BlockTimerDisplay } from '@bitcobblers/wod-wiki-engine/react';
const meta = {
  title: '2. Molecules/CoveredWidget',
  tags: ['autodocs'],
  args: { label: 'Demo' },
};
export default meta;
export const Workbench = {
  render: (args: { label: string }) => <div><CoveredWidget /><BlockTimerDisplay />{args.label}</div>,
};
`,
      );

      const report = analyzeStorybookCoverage(dir);
      expect(report.summary.inScopeCount).toBe(3);
      expect(report.summary.coveredCount).toBe(2);
      expect(report.summary.uncoveredCount).toBe(1);
      expect(report.summary.contractViolationCount).toBe(0);
      expect(report.tiers['1. Atoms'].coveredFiles).toEqual([
        'packages/lang/src/react/components/BlockTimerDisplay.tsx',
      ]);
      expect(report.tiers['2. Molecules'].coveredFiles).toEqual([
        'packages/ui/src/widgets/CoveredWidget.tsx',
      ]);
      expect(report.tiers['2. Molecules'].uncoveredFiles).toEqual([
        'packages/ui/src/widgets/UncoveredWidget.tsx',
      ]);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('CLI exit modes (--report, --json, --check-contracts, --strict)', () => {
  it('enforces exit codes across all CLI modes on a fixture workspace', () => {
    const dir = fs.mkdtempSync(path.join(tmpdir(), 'wod-sb-cli-'));
    const scriptPath = path.join(REPO_ROOT, 'scripts/check-storybook-coverage.ts');
    try {
      writeFixture(dir, 'packages/ui/src/primitives/button.tsx', `export function Button() { return <button />; }\n`);
      writeFixture(dir, 'packages/ui/src/primitives/badge.tsx', `export function Badge() { return <span />; }\n`);
      writeFixture(
        dir,
        'apps/storybook/src/atoms/Button.stories.tsx',
        `import { Button } from '../../../../packages/ui/src/primitives/button';
const meta = {
  title: '1. Atoms/Button',
  tags: ['autodocs'],
  args: { label: 'Run' },
};
export default meta;
export const Default = {
  render: (args: { label: string }) => <Button>{args.label}</Button>,
};
`,
      );

      // Contracts clean, 1 uncovered component: --report and --check-contracts pass, --strict fails
      const reportRun = Bun.spawnSync(['bun', scriptPath, '--root', dir, '--report']);
      expect(reportRun.exitCode).toBe(0);

      const jsonRun = Bun.spawnSync(['bun', scriptPath, '--root', dir, '--json']);
      expect(jsonRun.exitCode).toBe(0);
      const parsed = JSON.parse(jsonRun.stdout.toString('utf8'));
      expect(parsed.summary.coveredCount).toBe(1);
      expect(parsed.summary.uncoveredCount).toBe(1);
      expect(parsed.summary.contractViolationCount).toBe(0);

      const contractsOk = Bun.spawnSync(['bun', scriptPath, '--root', dir, '--check-contracts']);
      expect(contractsOk.exitCode).toBe(0);

      const strictUncovered = Bun.spawnSync(['bun', scriptPath, '--root', dir, '--strict']);
      expect(strictUncovered.exitCode).toBe(1);

      // Cover second component with a contract violation -> --check-contracts fails
      writeFixture(
        dir,
        'apps/storybook/src/atoms/Badge.stories.tsx',
        `import { Badge } from '../../../../packages/ui/src/primitives/badge';
const meta = {
  title: 'Components/Badge',
  args: { tone: 'neutral' },
};
export default meta;
export const Dead = {
  render: () => <Badge />,
};
`,
      );
      const contractsFail = Bun.spawnSync(['bun', scriptPath, '--root', dir, '--check-contracts']);
      expect(contractsFail.exitCode).toBe(1);

      // Fix contract violation -> --strict passes with 100% coverage & 0 violations
      writeFixture(
        dir,
        'apps/storybook/src/atoms/Badge.stories.tsx',
        `import { Badge } from '../../../../packages/ui/src/primitives/badge';
const meta = {
  title: '1. Atoms/Badge',
  tags: ['autodocs'],
  args: { tone: 'neutral' },
};
export default meta;
export const Default = {
  render: (args: { tone: string }) => <Badge data-tone={args.tone} />,
};
`,
      );
      const strictPass = Bun.spawnSync(['bun', scriptPath, '--root', dir, '--strict']);
      expect(strictPass.exitCode).toBe(0);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('Generated Wave 2 coverage plan integrity (apps/storybook/storybook-coverage-plan.json)', () => {
  it('has valid schema, zero batch overlap, existing in-scope files, and valid 7-tier titles', () => {
    const planAbs = path.join(REPO_ROOT, DEFAULT_PLAN_PATH);
    expect(fs.existsSync(planAbs)).toBe(true);

    const onDisk = JSON.parse(fs.readFileSync(planAbs, 'utf8')) as Wave2CoveragePlan;
    const seenFiles = new Set<string>();
    const seenStoryFiles = new Set<string>();
    let totalBatchItems = 0;

    for (const batchId of WAVE2_BATCH_IDS) {
      const items = onDisk.batches[batchId];
      expect(Array.isArray(items)).toBe(true);
      expect(onDisk.summary.batchCounts[batchId]).toBe(items.length);

      for (const item of items) {
        expect(fs.existsSync(path.join(REPO_ROOT, item.file))).toBe(true);
        expect(matchExclusionRule(item.file)).toBeNull();

        expect(seenFiles.has(item.file)).toBe(false);
        seenFiles.add(item.file);

        expect(seenStoryFiles.has(item.recommendedStoryFile)).toBe(false);
        seenStoryFiles.add(item.recommendedStoryFile);

        expect(item.exports.length).toBeGreaterThan(0);
        expect(validateStoryTitle(item.recommendedTitle)).toEqual({ valid: true });
        totalBatchItems++;
      }
    }

    expect(totalBatchItems).toBe(onDisk.summary.uncoveredCount);

    // Also verify the live analyzer partitions 100% of currently uncovered files without overlap
    const live = analyzeStorybookCoverage(REPO_ROOT);
    const liveBatchFiles = new Set<string>();
    for (const batchId of WAVE2_BATCH_IDS) {
      for (const item of live.wave2Plan.batches[batchId]) {
        expect(liveBatchFiles.has(item.file)).toBe(false);
        liveBatchFiles.add(item.file);
      }
    }
    const liveUncoveredFiles = new Set(live.components.filter((c) => !c.covered).map((c) => c.file));
    expect(liveBatchFiles).toEqual(liveUncoveredFiles);
  });
});
