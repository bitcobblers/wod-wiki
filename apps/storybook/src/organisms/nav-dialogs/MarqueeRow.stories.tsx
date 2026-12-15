import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Badge } from '@bitcobblers/wod-wiki-ui/primitives';
import { MarqueeRow } from '@app/views/notebook-gallery/MarqueeRow';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const SAMPLE_NOTEBOOK_CARDS = [
  { slug: 'crossfit-girls', title: 'CrossFit Girls', count: '28 notes', category: 'Benchmarks' },
  { slug: 'crossfit-heroes', title: 'Hero Workouts', count: '34 notes', category: 'Benchmarks' },
  { slug: 'hyrox-prep', title: 'HYROX Race Prep', count: '48 notes', category: 'Conditioning' },
  { slug: 'kettlebell-lab', title: 'Kettlebell Lab', count: '22 notes', category: 'Ballistics' },
  { slug: 'masters-swim', title: 'Masters Swim', count: '32 notes', category: 'Endurance' },
  { slug: 'olympic-cycle', title: 'Olympic Cycle', count: '18 notes', category: 'Weightlifting' },
  { slug: 'core-tabata', title: 'Core & Mobility', count: '15 notes', category: 'Accessory' },
  { slug: 'garage-emom', title: 'Garage EMOMs', count: '40 notes', category: 'Density' },
] as const;

interface MarqueeRowWorkbenchArgs {
  direction: 'left' | 'right' | 'alternate';
  cardCount: number;
  compactCards: boolean;
}

function SampleCard({
  title,
  count,
  category,
  compact,
}: {
  title: string;
  count: string;
  category: string;
  compact: boolean;
}) {
  return (
    <div
      className={`shrink-0 rounded-xl border border-border bg-card text-foreground ${
        compact ? 'w-44 p-3' : 'w-60 p-4'
      } space-y-2`}
    >
      <div className="flex items-center justify-between gap-2">
        <Badge variant="secondary">{category}</Badge>
        <span className="font-mono text-xs tabular-nums text-muted-foreground">{count}</span>
      </div>
      <p className="truncate text-sm font-semibold text-foreground">{title}</p>
    </div>
  );
}

const meta: Meta<typeof MarqueeRow> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/MarqueeRow',
  component: MarqueeRow,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<MarqueeRowWorkbenchArgs> = {
  args: {
    direction: 'left',
    cardCount: 6,
    compactCards: false,
  },
  argTypes: {
    direction: {
      control: 'inline-radio',
      options: ['left', 'right', 'alternate'],
      description: 'Horizontal track motion direction; pauses on hover/focus-within',
    },
    cardCount: {
      control: { type: 'range', min: 3, max: 8, step: 1 },
      description: 'Number of distinct cards rendered in copy 0 before seamless loop duplication',
    },
    compactCards: {
      control: 'boolean',
      description: 'Switches sample cards between compact (176px) and standard (240px) widths',
    },
  },
  render: ({ direction, cardCount, compactCards }) => {
    const items = SAMPLE_NOTEBOOK_CARDS.slice(0, cardCount);
    return (
      <WorkbenchStage
        title="MarqueeRow"
        description="Seamlessly looping horizontal track for notebook gallery rows. Duplicate copies are aria-hidden and inert; prefers-reduced-motion falls back to static horizontal scroll."
        footer={
          <StateBar
            items={[
              { label: 'direction', value: direction, tone: 'primary' },
              { label: 'cardCount', value: cardCount },
              { label: 'cardWidth', value: compactCards ? 'compact (176px)' : 'standard (240px)' },
            ]}
          />
        }
      >
        <MarqueeRow direction={direction} testId="marquee-workbench-row">
          {items.map((card) => (
            <SampleCard
              key={card.slug}
              title={card.title}
              count={card.count}
              category={card.category}
              compact={compactCards}
            />
          ))}
        </MarqueeRow>
      </WorkbenchStage>
    );
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const row = canvas.getByTestId('marquee-workbench-row');
    await expect(row).toBeVisible();
    const primaryCopy = row.querySelector('[data-marquee-copy="0"]');
    await expect(primaryCopy).not.toBeNull();
    await expect(within(primaryCopy as HTMLElement).getByText('CrossFit Girls')).toBeVisible();
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="MarqueeRow Directions"
      description="Compares left, right, and alternating marquee tracks side-by-side."
      columns={1}
    >
      {(['left', 'right', 'alternate'] as const).map((dir) => (
        <MatrixCell key={dir} label={`Direction: ${dir}`} meta={`direction="${dir}"`} align="stretch">
          <MarqueeRow direction={dir} testId={`marquee-matrix-${dir}`}>
            {SAMPLE_NOTEBOOK_CARDS.slice(0, 5).map((card) => (
              <SampleCard
                key={card.slug}
                title={card.title}
                count={card.count}
                category={card.category}
                compact
              />
            ))}
          </MarqueeRow>
        </MatrixCell>
      ))}
    </VariantMatrix>
  ),
};
