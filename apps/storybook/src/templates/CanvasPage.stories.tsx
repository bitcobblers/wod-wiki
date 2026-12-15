import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { Badge, Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { CanvasPage } from '@/panels/page-shells/CanvasPage';
import type { DocsSection } from '@/panels/page-shells/types';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface CanvasPageWorkbenchArgs {
  mode: 'title-bar' | 'sections';
  title: string;
  showSubheader: boolean;
  showActions: boolean;
}

const SAMPLE_SECTIONS: DocsSection[] = [
  {
    id: 'canvas-overview',
    label: 'Overview',
    content: (
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Whiteboard Syntax Overview</h2>
        <p className="text-sm text-muted-foreground">
          Compose timers, rep schemes, and movements in plain Markdown fences.
        </p>
      </div>
    ),
  },
  {
    id: 'canvas-metrics',
    label: 'Metrics',
    content: (
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Metric Precedence</h2>
        <p className="text-sm text-muted-foreground">
          Runtime actuals override parser prescriptions through the Metric Shake-Out Queue.
        </p>
      </div>
    ),
  },
  {
    id: 'canvas-queries',
    label: 'WQL Queries',
    content: (
      <div className="space-y-2">
        <h2 className="text-lg font-semibold text-foreground">Embedded WQL Blocks</h2>
        <p className="text-sm text-muted-foreground">
          Attach live aggregations and trend cards directly inside any workout document.
        </p>
      </div>
    ),
  },
];

const meta: Meta<CanvasPageWorkbenchArgs> = {
  title: '4. Templates/CanvasPage',
  component: CanvasPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
  },
};

export default meta;

export const Workbench: StoryObj<CanvasPageWorkbenchArgs> = {
  args: {
    mode: 'title-bar',
    title: 'Benchmark Workouts',
    showSubheader: true,
    showActions: true,
  },
  argTypes: {
    mode: {
      control: 'inline-radio',
      options: ['title-bar', 'sections'],
      description: 'Switch between StickyPageHeader title-bar mode and StickyNavPanel sections mode',
    },
    title: {
      control: 'text',
      description: 'Page header title (active in title-bar mode)',
    },
    showSubheader: {
      control: 'boolean',
      description: 'Show a sticky filter/status subheader below the title row',
    },
    showActions: {
      control: 'boolean',
      description: 'Show right-hand action buttons in the sticky header',
    },
  },
  render: ({ mode, title, showSubheader, showActions }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="CanvasPage"
        description="Unified scroll layout supporting title-bar mode and StickyNavPanel sections mode."
        maxWidth="full"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'mode', value: mode, tone: 'primary' },
              { label: 'subheader', value: showSubheader ? 'visible' : 'hidden' },
              { label: 'actions', value: showActions ? 'visible' : 'hidden' },
            ]}
          />
        }
      >
        {mode === 'sections' ? (
          <CanvasPage
            hero={
              <header className="border-b border-border bg-card px-6 py-8">
                <Badge variant="secondary">Guide</Badge>
                <h1 className="mt-2 text-2xl font-bold text-foreground">Whiteboard Language Guide</h1>
                <p className="mt-1 text-sm text-muted-foreground">
                  Scroll-linked sections with StickyNavPanel navigation.
                </p>
              </header>
            }
            sections={SAMPLE_SECTIONS}
            className="min-h-[420px]"
          />
        ) : (
          <CanvasPage
            title={title}
            titleAccessory={<Badge variant="outline">12 Notes</Badge>}
            actions={
              showActions ? (
                <div className="flex items-center gap-2">
                  <Button type="button" size="sm" variant="outline">
                    Filter
                  </Button>
                  <Button type="button" size="sm">
                    New Note
                  </Button>
                </div>
              ) : undefined
            }
            subheader={
              showSubheader ? (
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                  <span>Scope:</span>
                  <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                    :note&#123;tags:benchmark&#125;
                  </code>
                </div>
              ) : undefined
            }
            className="min-h-[420px]"
          >
            <div className="space-y-3 p-6">
              <div className="rounded-lg border border-border bg-card p-4">
                <h3 className="text-sm font-semibold text-foreground">Fran (21-15-9)</h3>
                <p className="mt-1 text-xs text-muted-foreground">Thrusters 95 lb · Pull-ups</p>
              </div>
              <div className="rounded-lg border border-border bg-card p-4">
                <h3 className="text-sm font-semibold text-foreground">Helen (3 Rounds)</h3>
                <p className="mt-1 text-xs text-muted-foreground">
                  400m Run · 21 KB Swings 24 kg · 12 Pull-ups
                </p>
              </div>
            </div>
          </CanvasPage>
        )}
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
      title="CanvasPage — Dual Layout Modes"
      description="Title-bar mode (StickyPageHeader) beside Sections mode (Hero + StickyNavPanel)."
      columns={2}
    >
      <MatrixCell label="Title-Bar Mode" meta="title + subheader + actions" align="stretch">
        <div className="max-h-[420px] overflow-auto rounded-md border border-border">
          <CanvasPage
            title="Journal Stream"
            actions={<Button type="button" size="sm">New Entry</Button>}
            className="min-h-[320px]"
          >
            <div className="p-6 text-sm text-muted-foreground">
              Main document column content rendered inside the card surface.
            </div>
          </CanvasPage>
        </div>
      </MatrixCell>
      <MatrixCell label="Sections Mode" meta="hero + StickyNavPanel + 3 sections" align="stretch">
        <div className="max-h-[420px] overflow-auto rounded-md border border-border">
          <CanvasPage
            hero={
              <div className="border-b border-border bg-card px-6 py-5">
                <h2 className="text-base font-semibold text-foreground">Reference Hero</h2>
              </div>
            }
            sections={SAMPLE_SECTIONS}
            className="min-h-[320px]"
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersSectionsNavigation: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
  },
  render: () => <CanvasPage sections={SAMPLE_SECTIONS} className="min-h-[360px]" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByRole('button', { name: 'Overview' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'Metrics' })).toBeVisible();
    await expect(canvas.getByRole('button', { name: 'WQL Queries' })).toBeVisible();
  },
};
