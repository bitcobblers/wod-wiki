import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { JournalPageShell } from '@/panels/page-shells/JournalPageShell';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface JournalPageShellWorkbenchArgs {
  title: string;
  subtitle: string;
  showParent: boolean;
  isTimerOpen: boolean;
  isReviewOpen: boolean;
}

function SampleEditorBody() {
  return (
    <div className="space-y-4 px-6 py-6">
      <div className="rounded-lg border border-border bg-background p-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="font-mono text-xs text-muted-foreground">```time</span>
          <Badge variant="secondary">5 Rounds</Badge>
        </div>
        <pre className="font-mono text-xs leading-relaxed text-foreground">
          {'5 Rounds\n  15 Kettlebell Swings 24 kg\n  12 Push-ups\n  9 Box Jumps 24 in\n  *:45 Rest'}
        </pre>
      </div>
      <p className="text-xs text-muted-foreground">
        Focus on steady transitions and crisp hip snap across all five rounds.
      </p>
    </div>
  );
}

const meta: Meta = {
  title: '4. Templates/JournalPageShell',
  component: JournalPageShell,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
  },
};

export default meta;

export const Workbench: StoryObj<JournalPageShellWorkbenchArgs> = {
  args: {
    title: 'Morning Functional Triplet',
    subtitle: 'Thursday, September 24, 2026',
    showParent: true,
    isTimerOpen: false,
    isReviewOpen: false,
  },
  argTypes: {
    title: {
      control: 'text',
      description: 'Sticky header document title',
    },
    subtitle: {
      control: 'text',
      description: 'Secondary line rendered below the title',
    },
    showParent: {
      control: 'boolean',
      description: 'Show the `< Journal` parent breadcrumb link',
    },
    isTimerOpen: {
      control: 'boolean',
      description: 'Open the full-screen timer overlay above the note column',
    },
    isReviewOpen: {
      control: 'boolean',
      description: 'Open the post-run review overlay above the note column',
    },
  },
  render: ({ title, subtitle, showParent, isTimerOpen, isReviewOpen }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="JournalPageShell"
        description="Constrained note column with sticky header and optional full-screen timer/review overlays."
        maxWidth="full"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'parent', value: showParent ? 'Journal' : 'none' },
              { label: 'timerOverlay', value: isTimerOpen ? 'open' : 'closed', tone: isTimerOpen ? 'primary' : 'default' },
              { label: 'reviewOverlay', value: isReviewOpen ? 'open' : 'closed', tone: isReviewOpen ? 'success' : 'default' },
            ]}
          />
        }
      >
        <JournalPageShell
          parent={showParent ? { label: 'Journal', to: '/journal' } : null}
          title={title}
          subtitle={subtitle}
          titleAccessory={<Badge variant="outline">Draft</Badge>}
          actions={<Button type="button" size="sm">Run Workout</Button>}
          editor={<SampleEditorBody />}
          isTimerOpen={isTimerOpen}
          isReviewOpen={isReviewOpen}
          timerOverlay={
            <div className="flex h-full items-center justify-center p-8" data-testid="shell-timer-overlay">
              <div className="space-y-2 text-center">
                <div className="font-mono text-5xl font-bold tabular-nums text-foreground">04:12</div>
                <p className="text-sm text-muted-foreground">Round 3 of 5 · 15 Kettlebell Swings</p>
              </div>
            </div>
          }
          reviewOverlay={
            <div className="flex h-full items-center justify-center p-8" data-testid="shell-review-overlay">
              <div className="space-y-2 text-center">
                <div className="text-lg font-semibold text-foreground">Session Complete</div>
                <p className="font-mono text-sm text-muted-foreground">Total Time: 14:32 · 180 Reps</p>
              </div>
            </div>
          }
          className="min-h-[420px]"
        />
      </WorkbenchStage>
    </div>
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
      title="JournalPageShell — Header Variations"
      description="Compare a nested journal entry with breadcrumb + actions against a minimal note shell."
      columns={2}
    >
      <MatrixCell label="With Parent & Actions" meta="parent + subtitle + Run CTA" align="stretch">
        <div className="overflow-hidden rounded-md border border-border">
          <JournalPageShell
            parent={{ label: 'Journal', to: '/journal' }}
            title="Morning Functional Triplet"
            subtitle="2026-09-24"
            actions={<Button type="button" size="sm">Run</Button>}
            editor={<SampleEditorBody />}
            className="min-h-[300px]"
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Minimal Read-Only Shell" meta="no parent · compact editor slot" align="stretch">
        <div className="overflow-hidden rounded-md border border-border">
          <JournalPageShell
            title="Helen (Benchmark)"
            titleAccessory={<Badge variant="secondary">Feed</Badge>}
            editor={<SampleEditorBody />}
            className="min-h-[300px]"
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

function InteractiveTimerOverlayDemo() {
  const [open, setOpen] = useState(false);
  return (
    <JournalPageShell
      title="Overlay Lifecycle Demo"
      actions={
        <Button type="button" size="sm" onClick={() => setOpen(true)}>
          Open Timer
        </Button>
      }
      editor={<SampleEditorBody />}
      isTimerOpen={open}
      onCloseTimer={() => setOpen(false)}
      timerOverlay={<div data-testid="shell-timer-overlay">Timer Running</div>}
      className="min-h-[360px]"
    />
  );
}

export const TimerOverlayToggleInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
  },
  render: () => <InteractiveTimerOverlayDemo />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Open Timer' }));
    await expect(canvas.getByTestId('shell-timer-overlay')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Close' }));
    await expect(canvas.queryByTestId('shell-timer-overlay')).toBeNull();
  },
};
