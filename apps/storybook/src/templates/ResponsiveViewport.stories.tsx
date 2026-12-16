import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { BarChart3, Clock, FileText } from 'lucide-react';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import {
  ResponsiveViewport,
  type ViewMode,
} from '@/panels/panel-system/ResponsiveViewport';
import type { ViewDescriptor } from '@/panels/panel-system/types';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface ResponsiveViewportWorkbenchArgs {
  currentView: 'plan' | 'track' | 'review';
}

const SAMPLE_VIEWS: ViewDescriptor[] = [
  {
    id: 'plan',
    label: 'Plan',
    icon: <FileText className="size-4" aria-hidden="true" />,
    panels: [
      {
        id: 'plan-editor',
        defaultSpan: 2,
        content: (
          <div className="h-full border-r border-border bg-card p-5" data-testid="viewport-plan-panel">
            <h3 className="text-sm font-semibold text-foreground">Plan — Script Editor</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Author rounds, intervals, and loads before starting the timer.
            </p>
          </div>
        ),
      },
      {
        id: 'plan-preview',
        defaultSpan: 1,
        content: (
          <div className="h-full bg-muted/30 p-5">
            <h3 className="text-sm font-semibold text-foreground">Parsed Blocks</h3>
            <p className="mt-1 font-mono text-xs text-muted-foreground">3 statements · 15:00 cap</p>
          </div>
        ),
      },
    ],
  },
  {
    id: 'track',
    label: 'Track',
    icon: <Clock className="size-4" aria-hidden="true" />,
    panels: [
      {
        id: 'track-clock',
        defaultSpan: 3,
        content: (
          <div className="flex h-full flex-col items-center justify-center bg-card p-6" data-testid="viewport-track-panel">
            <div className="font-mono text-4xl font-bold tabular-nums text-foreground">07:45</div>
            <p className="mt-1 text-xs text-muted-foreground">Active interval · Round 2 of 5</p>
          </div>
        ),
      },
    ],
  },
  {
    id: 'review',
    label: 'Review',
    icon: <BarChart3 className="size-4" aria-hidden="true" />,
    panels: [
      {
        id: 'review-summary',
        defaultSpan: 3,
        content: (
          <div className="h-full bg-card p-5" data-testid="viewport-review-panel">
            <h3 className="text-sm font-semibold text-foreground">Review — Session Telemetry</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Completed in 14:32 · 180 reps · 0 skipped diagnostics.
            </p>
          </div>
        ),
      },
    ],
  },
];

const meta: Meta = {
  title: '4. Templates/ResponsiveViewport',
  component: ResponsiveViewport,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

function ViewportWorkbenchHost({ initialView }: { initialView: ViewMode }) {
  const [view, setView] = useState<ViewMode>(initialView);
  return (
    <WorkbenchStage
      title="ResponsiveViewport"
      description="Stacked multi-view workbench container keeping inactive views mounted (Plan -> Track -> Review)."
      maxWidth="xl"
      padding="none"
      toolbar={
        <div className="flex items-center gap-1.5">
          {(['plan', 'track', 'review'] as const).map((mode) => (
            <Button
              key={mode}
              type="button"
              size="sm"
              variant={view === mode ? 'default' : 'outline'}
              onClick={() => setView(mode)}
            >
              {mode}
            </Button>
          ))}
        </div>
      }
      footer={
        <StateBar
          items={[
            { label: 'currentView', value: view, tone: 'primary' },
            { label: 'mountedLayers', value: SAMPLE_VIEWS.length },
          ]}
        />
      }
    >
      <div className="h-[280px]">
        <ResponsiveViewport
          views={SAMPLE_VIEWS}
          currentView={view}
          onViewChange={setView}
          panelLayouts={{}}
        />
      </div>
    </WorkbenchStage>
  );
}

export const Workbench: StoryObj<ResponsiveViewportWorkbenchArgs> = {
  args: {
    currentView: 'plan',
  },
  argTypes: {
    currentView: {
      control: 'inline-radio',
      options: ['plan', 'track', 'review'],
      description: 'Active stacked view layer',
    },
  },
  render: ({ currentView }) => (
    <ViewportWorkbenchHost key={currentView} initialView={currentView} />
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  render: () => (
    <VariantMatrix
      title="ResponsiveViewport — Active View Modes"
      description="Plan authoring split alongside Track live clock mode."
      columns={2}
    >
      <MatrixCell label="Plan Mode" meta="currentView='plan'" align="stretch">
        <div className="h-[200px] overflow-hidden rounded-md border border-border">
          <ResponsiveViewport
            views={SAMPLE_VIEWS}
            currentView="plan"
            onViewChange={() => {}}
            panelLayouts={{}}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Track Mode" meta="currentView='track'" align="stretch">
        <div className="h-[200px] overflow-hidden rounded-md border border-border">
          <ResponsiveViewport
            views={SAMPLE_VIEWS}
            currentView="track"
            onViewChange={() => {}}
            panelLayouts={{}}
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const SwitchesActiveLayer: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
  },
  render: () => <ViewportWorkbenchHost initialView="plan" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await waitFor(() => {
      expect(canvas.getByTestId('viewport-plan-panel')).toBeVisible();
    });
    await userEvent.click(canvas.getByRole('button', { name: 'track' }));
    await waitFor(() => {
      expect(canvas.getByTestId('viewport-track-panel')).toBeVisible();
    });
    await userEvent.click(canvas.getByRole('button', { name: 'review' }));
    await waitFor(() => {
      expect(canvas.getByTestId('viewport-review-panel')).toBeVisible();
    });
  },
};
