import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
  Progress,
  ProgressIndicator,
  ProgressLabel,
  ProgressTrack,
  ProgressValue,
  Separator,
  Tabs,
  TabsList,
  TabsPanel,
  TabsTab,
} from '@bitcobblers/wod-wiki-ui/primitives';

interface TabsNavigationWorkbenchArgs {
  defaultTab: 'overview' | 'metrics' | 'notes';
  progressValue: number;
  separatorOrientation: 'horizontal' | 'vertical';
  collapsibleDefaultOpen: boolean;
}

const meta: Meta<typeof Tabs> = {
  title: '1. Atoms/Tabs & Navigation',
  component: Tabs,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<TabsNavigationWorkbenchArgs> = {
  args: {
    defaultTab: 'overview',
    progressValue: 68,
    separatorOrientation: 'horizontal',
    collapsibleDefaultOpen: false,
  },
  argTypes: {
    defaultTab: {
      control: 'inline-radio',
      options: ['overview', 'metrics', 'notes'],
      description: 'Active tab panel',
    },
    progressValue: {
      control: { type: 'range', min: 0, max: 100, step: 2 },
      description: 'Progress completion percentage (0–100)',
    },
    separatorOrientation: {
      control: 'inline-radio',
      options: ['horizontal', 'vertical'],
      description: 'Separator rule orientation',
    },
    collapsibleDefaultOpen: {
      control: 'boolean',
      description: 'Initial expanded state of the Collapsible disclosure',
    },
  },
  render: ({ defaultTab, progressValue, separatorOrientation, collapsibleDefaultOpen }) => (
    <div className="max-w-2xl rounded-xl border border-border bg-card p-6 space-y-6">
      <Tabs key={defaultTab} defaultValue={defaultTab}>
        <TabsList aria-label="Workout inspector sections">
          <TabsTab value="overview">Overview</TabsTab>
          <TabsTab value="metrics">Metrics</TabsTab>
          <TabsTab value="notes">Behavior Notes</TabsTab>
        </TabsList>
        <TabsPanel value="overview" className="pt-4 text-sm text-foreground">
          Fran — 21-15-9 Thrusters (95 lb) and Pull-ups for time.
        </TabsPanel>
        <TabsPanel value="metrics" className="pt-4 text-sm text-muted-foreground">
          90 total reps · 4,275 lb total thruster volume · Target sub-4:00.
        </TabsPanel>
        <TabsPanel value="notes" className="pt-4 text-sm text-muted-foreground">
          Tabs support roving arrow-key navigation and ARIA panel associations.
        </TabsPanel>
      </Tabs>

      {separatorOrientation === 'horizontal' ? (
        <Separator orientation="horizontal" />
      ) : (
        <div className="flex h-6 items-center gap-3 text-xs text-muted-foreground">
          <span>Journal</span>
          <Separator orientation="vertical" />
          <span>Notebooks</span>
          <Separator orientation="vertical" />
          <span>Analytics</span>
        </div>
      )}

      <Progress value={progressValue}>
        <ProgressLabel>Seed Sync Progress</ProgressLabel>
        <ProgressValue />
        <ProgressTrack>
          <ProgressIndicator />
        </ProgressTrack>
      </Progress>

      <Collapsible key={String(collapsibleDefaultOpen)} defaultOpen={collapsibleDefaultOpen}>
        <CollapsibleTrigger>Toggle Advanced Feed Options</CollapsibleTrigger>
        <CollapsiblePanel className="pt-2 text-sm text-muted-foreground">
          Content-addressed static Markdown feeds sync locally into workspace storage.
        </CollapsiblePanel>
      </Collapsible>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-4xl space-y-6">
      <section className="rounded-xl border border-border bg-card p-5 space-y-4">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Progress Scale
        </h2>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {[0, 35, 68, 100].map((val) => (
            <Progress key={val} value={val}>
              <ProgressLabel>Sync Stage ({val}%)</ProgressLabel>
              <ProgressValue />
              <ProgressTrack>
                <ProgressIndicator />
              </ProgressTrack>
            </Progress>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Separators (Horizontal &amp; Vertical)
          </h2>
          <div className="space-y-3">
            <div className="text-sm text-foreground">Header metadata</div>
            <Separator orientation="horizontal" />
            <div className="text-sm text-muted-foreground">Body content separated by 1px hairline</div>
          </div>
          <nav aria-label="Breadcrumb segments" className="flex h-6 items-center gap-3 text-xs text-muted-foreground pt-2">
            <span>2026</span>
            <Separator orientation="vertical" />
            <span>April</span>
            <Separator orientation="vertical" />
            <span className="text-foreground font-medium">Fran</span>
          </nav>
        </section>

        <section className="rounded-xl border border-border bg-card p-5 space-y-4">
          <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Collapsible Disclosure
          </h2>
          <Collapsible defaultOpen={false}>
            <CollapsibleTrigger>Collapsed by default</CollapsibleTrigger>
            <CollapsiblePanel className="pt-2 text-sm text-muted-foreground">
              Revealed when toggled.
            </CollapsiblePanel>
          </Collapsible>
          <Separator />
          <Collapsible defaultOpen>
            <CollapsibleTrigger>Expanded by default</CollapsibleTrigger>
            <CollapsiblePanel className="pt-2 text-sm text-muted-foreground">
              Progressive disclosure keeps complex runtime telemetry out of the way until needed.
            </CollapsiblePanel>
          </Collapsible>
        </section>
      </div>
    </div>
  ),
};

export const TabsAndCollapsibleInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-xl rounded-xl border border-border bg-card p-6 space-y-4">
      <Tabs defaultValue="overlays">
        <TabsList aria-label="Component demos">
          <TabsTab value="overlays">Dialogs &amp; Menus</TabsTab>
          <TabsTab value="notes">Behavior Notes</TabsTab>
        </TabsList>
        <TabsPanel value="overlays" className="pt-3 text-sm">
          Overlay panel content
        </TabsPanel>
        <TabsPanel value="notes" className="pt-3 text-sm text-muted-foreground">
          All popups render in the browser top layer without z-index portals.
        </TabsPanel>
      </Tabs>

      <Collapsible>
        <CollapsibleTrigger>Toggle Advanced Feed Options</CollapsibleTrigger>
        <CollapsiblePanel className="pt-2 text-sm text-muted-foreground">
          Content-addressed static Markdown feeds sync locally into workspace storage.
        </CollapsiblePanel>
      </Collapsible>
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const notesTab = canvas.getByRole('tab', { name: 'Behavior Notes' });
    await userEvent.click(notesTab);
    await expect(canvas.getByText(/browser top layer/i)).toBeVisible();

    const trigger = canvas.getByRole('button', { name: 'Toggle Advanced Feed Options' });
    await userEvent.click(trigger);
    await expect(canvas.getByText(/Content-addressed static Markdown feeds/i)).toBeVisible();
  },
};
