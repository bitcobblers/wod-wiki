import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { ClauseIcon } from '@bitcobblers/wod-wiki-ui';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const CLAUSE_TYPES = [
  'kind',
  'target',
  'source',
  'text',
  'notebook',
  'tag',
  'tags',
  'contributes',
  'effort',
  'domain',
  'format',
  'equipment',
  'quality',
  'intent',
  'discipline',
  'intensity',
  'origin',
  'type',
  'time',
  'where',
  'agg',
  'metric',
  'groupby',
  'rollup',
  'unit',
  'result',
  'block',
  'note',
  'plane',
  'pipes',
  'feed',
  'subscribed',
  'owner',
  'published',
  'has',
  'scope',
  'custom-fallback',
] as const;

interface ClauseIconWorkbenchArgs {
  type: (typeof CLAUSE_TYPES)[number];
  sizeClass: 'size-3' | 'size-4' | 'size-5' | 'size-6';
  toneClass: 'text-foreground' | 'text-primary' | 'text-muted-foreground' | 'text-metric-effort';
}

const meta: Meta<typeof ClauseIcon> = {
  title: '1. Atoms/ClauseIcon',
  component: ClauseIcon,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<ClauseIconWorkbenchArgs> = {
  args: {
    type: 'effort',
    sizeClass: 'size-5',
    toneClass: 'text-primary',
  },
  argTypes: {
    type: {
      control: 'select',
      options: [...CLAUSE_TYPES],
      description: 'WQL clause type or custom slot type (unknown types fall back to SlidersHorizontal)',
    },
    sizeClass: {
      control: 'inline-radio',
      options: ['size-3', 'size-4', 'size-5', 'size-6'],
    },
    toneClass: {
      control: 'select',
      options: ['text-foreground', 'text-primary', 'text-muted-foreground', 'text-metric-effort'],
    },
  },
  render: ({ type, sizeClass, toneClass }) => (
    <WorkbenchStage
      title="ClauseIcon"
      description="Uniform vector glyph representing built-in WQL clauses and custom slot types."
      maxWidth="sm"
      centered
      footer={
        <StateBar
          items={[
            { label: 'type', value: type, tone: 'primary' },
            { label: 'size', value: sizeClass },
          ]}
        />
      }
    >
      <div className="inline-flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2">
        <ClauseIcon type={type} className={`${sizeClass} ${toneClass}`} />
        <span className="font-mono text-xs text-foreground">{type}</span>
      </div>
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ClauseIcon Vocabulary"
      description="Every mapped WQL clause glyph plus the fallback icon for custom slot types."
      columns={4}
    >
      {CLAUSE_TYPES.map((type) => (
        <MatrixCell key={type} label={type} align="center">
          <ClauseIcon type={type} className="size-4 text-primary" />
        </MatrixCell>
      ))}
    </VariantMatrix>
  ),
};

export const RenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="inline-flex items-center gap-3 p-4" data-testid="clause-icon-check">
      <ClauseIcon type="effort" className="size-4 text-primary" />
      <ClauseIcon type="unknown-slot" className="size-4 text-muted-foreground" />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const root = canvas.getByTestId('clause-icon-check');
    await expect(root.querySelectorAll('svg').length).toBe(2);
  },
};
