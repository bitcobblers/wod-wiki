import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { Calendar, Dumbbell, Flame } from 'lucide-react';
import { Badge } from '@bitcobblers/wod-wiki-ui/primitives';
import { expect, userEvent, within } from 'storybook/test';
import { StickyGroupHeader } from '@/panels/page-shells/StickyGroupHeader';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface StickyGroupHeaderWorkbenchArgs {
  label: string;
  meta: string;
  showIcon: boolean;
  showTodayBadge: boolean;
  collapsible: boolean;
  collapsed: boolean;
  top: number;
}

function StickyGroupHeaderHarness({
  label,
  meta,
  showIcon,
  showTodayBadge,
  collapsible,
  collapsed: initialCollapsed,
  top,
}: StickyGroupHeaderWorkbenchArgs) {
  const [collapsed, setCollapsed] = useState(initialCollapsed);

  useEffect(() => {
    setCollapsed(initialCollapsed);
  }, [initialCollapsed]);

  return (
    <WorkbenchStage
      title="StickyGroupHeader"
      description="Unified sticky bucket header for grouped stream lists (`by {date}`, `by {discipline}`, etc.) with optional controlled or uncontrolled collapse."
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'label', value: label },
            { label: 'top', value: `${top}px` },
            { label: 'collapsible', value: String(collapsible) },
            { label: 'collapsed', value: String(collapsed), tone: collapsed ? 'warning' : 'primary' },
          ]}
        />
      }
    >
      <div className="max-h-56 overflow-y-auto bg-background">
        <StickyGroupHeader
          top={top}
          label={label}
          icon={showIcon ? <Calendar className="size-3.5 shrink-0 text-primary" aria-hidden="true" /> : undefined}
          badge={showTodayBadge ? <Badge variant="secondary">Today</Badge> : undefined}
          meta={meta || undefined}
          collapsible={collapsible}
          collapsed={collapsible ? collapsed : undefined}
          onCollapsedChange={setCollapsed}
          testId="workbench-sticky-group-header"
        />
        {!collapsed && (
          <ul className="divide-y divide-border/60 px-6 py-2 text-sm text-foreground">
            <li className="py-2.5">Morning Benchmark — Fran (03:45 Rx)</li>
            <li className="py-2.5">Back Squat 5×5 @ 315 lb</li>
            <li className="py-2.5">10:00 Tactical Kettlebell Snatch EMOM</li>
            <li className="py-2.5">Post-Session Mobility &amp; Hip Opener</li>
          </ul>
        )}
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof StickyGroupHeader> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/StickyGroupHeader',
  component: StickyGroupHeader,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<StickyGroupHeaderWorkbenchArgs> = {
  args: {
    label: 'Thursday, Oct 24',
    meta: '4 entries',
    showIcon: true,
    showTodayBadge: true,
    collapsible: true,
    collapsed: false,
    top: 0,
  },
  argTypes: {
    label: { control: 'text' },
    meta: { control: 'text', description: 'Trailing tabular count badge' },
    showIcon: { control: 'boolean' },
    showTodayBadge: { control: 'boolean' },
    collapsible: { control: 'boolean' },
    collapsed: { control: 'boolean' },
    top: { control: { type: 'number', min: 0, max: 120 } },
  },
  render: (args) => <StickyGroupHeaderHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const header = canvas.getByTestId('workbench-sticky-group-header');
    await expect(header).toHaveAttribute('data-collapsed', 'false');
    const toggleBtn = within(header).getByRole('button', { name: /Hide/i });
    await userEvent.click(toggleBtn);
    await expect(header).toHaveAttribute('data-collapsed', 'true');
    await expect(within(header).getByRole('button', { name: /Show/i })).toBeVisible();
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="StickyGroupHeader Configurations"
      description="Compares expanded date bucket with Today badge, collapsed bucket, non-collapsible divider, and stacked scroll buckets."
      columns={2}
    >
      <MatrixCell label="Expanded Date Bucket + Today Badge" meta="defaultCollapsed=false" align="stretch">
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <StickyGroupHeader
            top={0}
            label="Today — Oct 24"
            icon={<Calendar className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
            badge={<Badge variant="secondary">Today</Badge>}
            meta="3 items"
          />
          <div className="px-6 py-3 text-xs text-muted-foreground">
            Section content controlled via uncontrolled nextElementSibling collapse.
          </div>
        </div>
      </MatrixCell>

      <MatrixCell label="Collapsed Discipline Bucket" meta="defaultCollapsed=true" align="stretch">
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <StickyGroupHeader
            top={0}
            label="Weightlifting"
            icon={<Dumbbell className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />}
            meta="12 items"
            defaultCollapsed
          />
          <div className="px-6 py-3 text-xs text-muted-foreground">
            Hidden initially until Show is clicked.
          </div>
        </div>
      </MatrixCell>

      <MatrixCell label="Non-Collapsible Group" meta="collapsible=false" align="stretch">
        <div className="overflow-hidden rounded-lg border border-border bg-background">
          <StickyGroupHeader
            top={0}
            label="Benchmarks"
            icon={<Flame className="size-3.5 shrink-0 text-primary" aria-hidden="true" />}
            meta="28 items"
            collapsible={false}
          />
          <div className="px-6 py-3 text-xs text-muted-foreground">
            Renders without hairline divider or Hide/Show toggle button.
          </div>
        </div>
      </MatrixCell>

      <MatrixCell label="Multi-Bucket Scroll Stack" meta="top=0 · sticky handoff" align="stretch">
        <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-background">
          <StickyGroupHeader top={0} label="Week 43" meta="2 items" />
          <div className="divide-y divide-border/50 px-6 text-xs text-foreground">
            <p className="py-2">Fran — 03:45</p>
            <p className="py-2">Back Squat 5×5</p>
          </div>
          <StickyGroupHeader top={0} label="Week 42" meta="2 items" />
          <div className="divide-y divide-border/50 px-6 text-xs text-foreground">
            <p className="py-2">Helen — 08:42</p>
            <p className="py-2">Grace — 02:58</p>
          </div>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
