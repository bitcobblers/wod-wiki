import { useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, userEvent, within } from 'storybook/test';
import type { QueryResult } from '@bitcobblers/wod-wiki-engine';
import { SampleDataPrompt } from '@app/views/analytics/SampleDataPrompt';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const EMPTY_RESULT = {
  parsed: {
    family: 'aggregate',
    raw: 'sum:totalVolume{}',
    agg: 'sum',
    metric: 'totalVolume',
  },
  stages: [],
  matched: 0,
  series: [],
} as unknown as QueryResult;

interface SampleDataWorkbenchArgs {
  layout: 'inline' | 'card' | 'banner';
  initialLoaded: boolean;
  hideBannerWhenLoaded: boolean;
  includeEmptyResult: boolean;
}

function SampleDataHarness({
  layout,
  initialLoaded,
  hideBannerWhenLoaded,
  includeEmptyResult,
}: SampleDataWorkbenchArgs) {
  const loadedRef = useRef(initialLoaded);
  const [loaded, setLoaded] = useState(initialLoaded);
  const [events, setEvents] = useState(0);

  const deps = useMemo(
    () => ({
      hasSampleData: async () => loadedRef.current,
      loadSampleData: async () => {
        loadedRef.current = true;
        setLoaded(true);
        setEvents((n) => n + 1);
        return { facts: 148, notesCreated: 12, sessionsCreated: 12 };
      },
      purgeSampleData: async () => {
        loadedRef.current = false;
        setLoaded(false);
        setEvents((n) => n + 1);
      },
      toast: (() => ({ id: 'noop', dismiss: () => {}, update: () => {} })) as never,
    }),
    [],
  );

  return (
    <WorkbenchStage
      title="SampleDataPrompt"
      description="Onboarding prompt and banner to load or purge the local sample analytics corpus."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'layout', value: layout },
            { label: 'loaded', value: String(loaded), tone: loaded ? 'success' : 'default' },
            { label: 'transitions', value: events },
          ]}
        />
      }
    >
      <SampleDataPrompt
        layout={layout}
        result={includeEmptyResult ? EMPTY_RESULT : undefined}
        hideBannerWhenLoaded={hideBannerWhenLoaded}
        refreshKey={String(loaded)}
        deps={deps}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof SampleDataPrompt> = {
  title: '2. Molecules/SampleDataPrompt',
  component: SampleDataPrompt,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter>
        <Story />
      </MemoryRouter>
    ),
  ],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<SampleDataWorkbenchArgs> = {
  args: {
    layout: 'card',
    initialLoaded: false,
    hideBannerWhenLoaded: false,
    includeEmptyResult: true,
  },
  argTypes: {
    layout: {
      control: 'inline-radio',
      options: ['inline', 'card', 'banner'],
    },
    initialLoaded: { control: 'boolean' },
    hideBannerWhenLoaded: { control: 'boolean' },
    includeEmptyResult: { control: 'boolean' },
  },
  render: (args) => (
    <SampleDataHarness key={`${args.layout}-${args.initialLoaded}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const emptyDeps = {
      hasSampleData: async () => false,
      loadSampleData: async () => ({ facts: 148 }),
      purgeSampleData: async () => {},
      toast: (() => ({ id: 'noop', dismiss: () => {}, update: () => {} })) as never,
    };
    const loadedDeps = {
      ...emptyDeps,
      hasSampleData: async () => true,
    };
    return (
      <VariantMatrix
        title="SampleDataPrompt Layouts & States"
        description="Empty card prompt, loaded purge banner, and suppressed-banner no-match fallback."
        columns={1}
      >
        <MatrixCell label="Empty Card Prompt" meta='layout="card" loaded=false' align="stretch">
          <SampleDataPrompt layout="card" result={EMPTY_RESULT} deps={emptyDeps} />
        </MatrixCell>
        <MatrixCell label="Loaded Banner" meta='layout="banner" loaded=true' align="stretch">
          <SampleDataPrompt layout="banner" deps={loadedDeps} />
        </MatrixCell>
        <MatrixCell label="Loaded + Hidden Banner" meta="hideBannerWhenLoaded=true" align="stretch">
          <SampleDataPrompt layout="card" hideBannerWhenLoaded deps={loadedDeps} />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const LoadAndPurgeInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <SampleDataHarness
      layout="card"
      initialLoaded={false}
      hideBannerWhenLoaded={false}
      includeEmptyResult={false}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const loadBtn = await canvas.findByRole('button', { name: /Load sample data/i });
    await userEvent.click(loadBtn);
    const purgeBtn = await canvas.findByRole('button', { name: /Purge sample data/i });
    await expect(purgeBtn).toBeVisible();
    await userEvent.click(purgeBtn);
    await expect(await canvas.findByRole('button', { name: /Load sample data/i })).toBeVisible();
  },
};
