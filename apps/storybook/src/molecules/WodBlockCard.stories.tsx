import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { WodBlockCard } from '@/components/molecules/WodBlockCard';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const FRAN_SCRIPT = ['21-15-9', '  Thrusters 95lb', '  Pull-ups'].join('\n');

const EMOM_SCRIPT = [
  '10:00 EMOM',
  '  + 5 Kettlebell Swings 24kg',
  '  + 10 Burpees',
  '  *1:00 Rest #conditioning',
].join('\n');

const CARDIO_LOG_SCRIPT = [
  '(4)',
  '  400m Run',
  '  15 Wall Balls 20lb',
  '  :45 Rest',
].join('\n');

const STRENGTH_LOG_SCRIPT = ['5-5-5 Back Squat 225lb', '3-3-3 Front Squat 185lb'].join('\n');

interface WodBlockStoryArgs {
  dialect: 'time' | 'log';
  title: string;
  timerHint: string;
  statementCount: number;
  size: 'compact' | 'default' | 'tv';
  content: string;
  onClick?: () => void;
}

const meta: Meta<WodBlockStoryArgs> = {
  title: '2. Molecules/WodBlockCard',
  component: WodBlockCard as Meta<WodBlockStoryArgs>['component'],
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;
type Story = StoryObj<WodBlockStoryArgs>;

export const Workbench: Story = {
  args: {
    dialect: 'time',
    title: 'Fran',
    timerHint: '10:00',
    statementCount: 3,
    size: 'default',
    content: FRAN_SCRIPT,
    onClick: fn(),
  },
  argTypes: {
    dialect: {
      control: 'inline-radio',
      options: ['time', 'log'],
      description: 'Whiteboard fence dialect',
    },
    size: {
      control: 'inline-radio',
      options: ['compact', 'default', 'tv'],
      description: 'Surface scale (compact stream/peek, default card, or 10-foot TV)',
    },
    title: { control: 'text' },
    timerHint: { control: 'text' },
    statementCount: { control: { type: 'number', min: 0, step: 1 } },
    content: { control: 'text' },
  },
  render: (args) => (
    <WorkbenchStage
      title="WodBlockCard"
      description="Fenced Whiteboard Script block card across stream, note, and Chromecast TV scales."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'dialect', value: args.dialect },
            { label: 'size', value: args.size },
            { label: 'statements', value: args.statementCount },
          ]}
        />
      }
    >
      <WodBlockCard
        dialect={args.dialect}
        title={args.title}
        timerHint={args.timerHint || undefined}
        statementCount={args.statementCount}
        size={args.size}
        content={args.content}
        onClick={args.onClick}
      />
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WodBlockCard Variants & Dialects"
      description="Compact stream/peek cards alongside default timer and log workout blocks."
      columns={2}
    >
      <MatrixCell label="Compact Timer Block" meta='dialect="time" size="compact"' align="stretch">
        <WodBlockCard dialect="time" size="compact" maxLines={8} content={EMOM_SCRIPT} />
      </MatrixCell>
      <MatrixCell label="Compact Log Block" meta='dialect="log" size="compact"' align="stretch">
        <WodBlockCard dialect="log" size="compact" maxLines={8} content={STRENGTH_LOG_SCRIPT} />
      </MatrixCell>
      <MatrixCell label="Benchmark Metcon" meta='dialect="time" size="default"' align="stretch">
        <WodBlockCard dialect="time" title="Fran" statementCount={3} content={FRAN_SCRIPT} />
      </MatrixCell>
      <MatrixCell label="Kettlebell EMOM" meta='timerHint="10:00"' align="stretch">
        <WodBlockCard
          dialect="time"
          title="Kettlebell EMOM"
          timerHint="10:00"
          statementCount={4}
          content={EMOM_SCRIPT}
        />
      </MatrixCell>
      <MatrixCell label="Mixed Modal Intervals" meta='dialect="time"' align="stretch">
        <WodBlockCard
          dialect="time"
          title="Mixed Modal Intervals"
          statementCount={4}
          content={CARDIO_LOG_SCRIPT}
        />
      </MatrixCell>
      <MatrixCell label="Heavy Strength Log" meta='dialect="log"' align="stretch">
        <WodBlockCard
          dialect="log"
          title="Heavy Squat Work"
          statementCount={2}
          content={STRENGTH_LOG_SCRIPT}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const CompactMetricHighlightingCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
      <WodBlockCard dialect="time" size="compact" maxLines={8} content={EMOM_SCRIPT} />
      <WodBlockCard dialect="log" size="compact" maxLines={8} content={STRENGTH_LOG_SCRIPT} />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('timer')).toBeVisible();
    await expect(canvas.getByText('log')).toBeVisible();
    await expect(canvasElement.querySelector('[data-metric-type="duration"]')?.textContent).toBe('10:00');
    await expect(canvasElement.querySelector('[data-metric-type="rest"]')?.textContent).toBe('Rest');
    await expect(canvasElement.querySelector('[data-metric-type="resistance"]')?.textContent).toBe('24kg');
  },
};

export const DefaultBlocksRenderCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
      <WodBlockCard dialect="time" title="Fran" statementCount={3} content={FRAN_SCRIPT} />
      <WodBlockCard
        dialect="time"
        title="Kettlebell EMOM"
        timerHint="10:00"
        statementCount={4}
        content={EMOM_SCRIPT}
      />
      <WodBlockCard
        dialect="time"
        title="Mixed Modal Intervals"
        statementCount={4}
        content={CARDIO_LOG_SCRIPT}
      />
      <WodBlockCard
        dialect="log"
        title="Heavy Squat Work"
        statementCount={2}
        content={STRENGTH_LOG_SCRIPT}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('Fran')).toBeVisible();
    await expect(canvas.getByText('Kettlebell EMOM')).toBeVisible();
    await expect(canvas.getByText('Heavy Squat Work')).toBeVisible();
    await expect(canvasElement.querySelector('[data-metric-type="rounds"]')?.textContent).toBe('21-15-9');
    await expect(canvasElement.querySelector('[data-metric-type="distance"]')?.textContent).toBe('400m');
  },
};

export const ChromecastTvFocusInteraction: Story = {
  tags: ['!dev'],
  globals: { theme: 'dark' },
  parameters: {
    layout: 'fullscreen',
    viewport: { defaultViewport: 'chromecastTv' },
    controls: { disable: true },
  },
  args: {
    onClick: fn(),
  },
  render: (args) => (
    <div className="flex h-screen w-full flex-col justify-center gap-6 overflow-hidden bg-background px-20 py-14 text-foreground">
      <div>
        <h1 className="text-3xl font-bold tracking-tight text-foreground">
          10-Foot Workout Block Selection
        </h1>
        <p className="mt-1.5 text-base text-muted-foreground">
          Aligned metric highlighting and dialect headers at Chromecast TV scale
        </p>
      </div>
      <div className="mx-auto flex w-full max-w-4xl flex-col gap-5 p-3">
        <WodBlockCard
          dialect="time"
          size="tv"
          title="Main Metcon — Fran"
          timerHint="8:00"
          statementCount={3}
          content={FRAN_SCRIPT}
          focusProps={{
            'data-nav-id': 'tv-block-0',
            'data-nav-focused': true,
            tabIndex: 0,
            ref: () => {},
            onFocus: () => {},
          }}
          onClick={args.onClick}
        />
        <WodBlockCard
          dialect="time"
          size="tv"
          title="EMOM Conditioning"
          timerHint="10:00"
          statementCount={4}
          content={EMOM_SCRIPT}
          focusProps={{
            'data-nav-id': 'tv-block-1',
            'data-nav-focused': false,
            tabIndex: 0,
            ref: () => {},
            onFocus: () => {},
          }}
          onClick={args.onClick}
        />
      </div>
    </div>
  ),
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const firstBlock = canvasElement.querySelector<HTMLButtonElement>('[data-nav-id="tv-block-0"]');
    await expect(firstBlock).not.toBeNull();
    await expect(firstBlock?.getAttribute('data-nav-focused')).toBe('true');
    await expect(canvas.getAllByText('timer').length).toBe(2);
    await expect(canvasElement.querySelector('[data-metric-type="tag"]')?.textContent).toBe('#conditioning');

    await userEvent.click(firstBlock!);
    await expect(args.onClick).toHaveBeenCalledTimes(1);
  },
};
