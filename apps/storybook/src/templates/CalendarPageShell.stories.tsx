import type { Meta, StoryObj } from '@storybook/react-vite';
import { BarChart3, CalendarDays, FileText } from 'lucide-react';
import { expect, userEvent, within } from 'storybook/test';
import { CalendarPageShell } from '@/panels/page-shells/CalendarPageShell';
import type { CalendarTab } from '@/panels/page-shells/types';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface CalendarPageShellWorkbenchArgs {
  defaultTab: 'overview' | 'editor' | 'analytics';
  populated: boolean;
  showIcons: boolean;
}

function buildCalendarSidebar(populated: boolean) {
  return (
    <div className="space-y-3 p-4">
      <div className="flex items-center justify-between">
        <span className="text-sm font-semibold text-foreground">September 2026</span>
        <span className="font-mono text-xs text-muted-foreground">
          {populated ? '14 logged' : '0 logged'}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1 text-center font-mono text-xs">
        {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, idx) => (
          <span key={`${day}-${idx}`} className="py-1 text-muted-foreground">
            {day}
          </span>
        ))}
        {Array.from({ length: 14 }, (_, i) => i + 15).map((day) => {
          const selected = day === 24;
          const hasEntry = populated && (day === 18 || day === 21 || day === 24 || day === 26);
          return (
            <div
              key={day}
              className={
                selected
                  ? 'rounded-md bg-primary py-1.5 font-semibold text-primary-foreground'
                  : hasEntry
                    ? 'rounded-md bg-primary/15 py-1.5 text-primary'
                    : 'rounded-md py-1.5 text-muted-foreground'
              }
            >
              {day}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function buildTabs(populated: boolean, showIcons: boolean): CalendarTab[] {
  return [
    {
      id: 'overview',
      label: 'Overview',
      icon: showIcons ? <CalendarDays className="size-3.5" aria-hidden="true" /> : undefined,
      content: (
        <div className="space-y-3 p-6" data-testid="calendar-tab-overview">
          <h3 className="text-sm font-semibold text-foreground">Thursday, September 24, 2026</h3>
          {populated ? (
            <ul className="space-y-2 text-xs text-muted-foreground">
              <li className="rounded-md border border-border bg-card p-3 text-foreground">
                Morning Functional Triplet · 5 Rounds · 24 kg KB
              </li>
              <li className="rounded-md border border-border bg-card p-3 text-foreground">
                Afternoon Heavy Back Squat · 5×5 @ 315 lb
              </li>
            </ul>
          ) : (
            <p className="rounded-md border border-dashed border-border p-4 text-xs text-muted-foreground">
              No workouts scheduled for this date yet.
            </p>
          )}
        </div>
      ),
    },
    {
      id: 'editor',
      label: 'Editor',
      icon: showIcons ? <FileText className="size-3.5" aria-hidden="true" /> : undefined,
      content: (
        <div className="p-6" data-testid="calendar-tab-editor">
          <pre className="rounded-md border border-border bg-muted/40 p-4 font-mono text-xs text-foreground">
            {populated
              ? '5 Rounds\n  15 Kettlebell Swings 24 kg\n  12 Push-ups\n  9 Box Jumps 24 in'
              : '# New Workout\n\n```time\n10:00 AMRAP\n```'}
          </pre>
        </div>
      ),
    },
    {
      id: 'analytics',
      label: 'Analytics',
      icon: showIcons ? <BarChart3 className="size-3.5" aria-hidden="true" /> : undefined,
      content: (
        <div className="grid grid-cols-2 gap-3 p-6" data-testid="calendar-tab-analytics">
          <div className="rounded-md border border-border bg-card p-3">
            <div className="text-xs text-muted-foreground">Weekly Volume</div>
            <div className="font-mono text-lg font-semibold text-foreground">
              {populated ? '18,450 lb' : '0 lb'}
            </div>
          </div>
          <div className="rounded-md border border-border bg-card p-3">
            <div className="text-xs text-muted-foreground">Sessions</div>
            <div className="font-mono text-lg font-semibold text-foreground">
              {populated ? '4' : '0'}
            </div>
          </div>
        </div>
      ),
    },
  ];
}

const meta: Meta = {
  title: '4. Templates/CalendarPageShell',
  component: CalendarPageShell,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
  },
};

export default meta;

export const Workbench: StoryObj<CalendarPageShellWorkbenchArgs> = {
  args: {
    defaultTab: 'overview',
    populated: true,
    showIcons: true,
  },
  argTypes: {
    defaultTab: {
      control: 'inline-radio',
      options: ['overview', 'editor', 'analytics'],
      description: 'Initially selected tab in the detail pane',
    },
    populated: {
      control: 'boolean',
      description: 'Toggle between populated journal entries and an empty date state',
    },
    showIcons: {
      control: 'boolean',
      description: 'Show leading icons inside the tab buttons',
    },
  },
  render: ({ defaultTab, populated, showIcons }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="CalendarPageShell"
        description="Date-selection sidebar paired with a tabbed detail surface."
        maxWidth="full"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'defaultTab', value: defaultTab, tone: 'primary' },
              { label: 'state', value: populated ? 'populated' : 'empty' },
              { label: 'icons', value: showIcons ? 'on' : 'off' },
            ]}
          />
        }
      >
        <CalendarPageShell
          key={`${defaultTab}-${String(populated)}-${String(showIcons)}`}
          calendar={buildCalendarSidebar(populated)}
          tabs={buildTabs(populated, showIcons)}
          defaultTab={defaultTab}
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
      title="CalendarPageShell — Populated vs Empty"
      description="Compare a populated training day shell against an unscheduled empty day."
      columns={1}
    >
      <MatrixCell label="Populated Day" meta="defaultTab='overview' · 2 entries" align="stretch">
        <div className="overflow-hidden rounded-md border border-border">
          <CalendarPageShell
            calendar={buildCalendarSidebar(true)}
            tabs={buildTabs(true, true)}
            defaultTab="overview"
            className="min-h-[300px]"
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Empty Day" meta="defaultTab='analytics' · 0 entries" align="stretch">
        <div className="overflow-hidden rounded-md border border-border">
          <CalendarPageShell
            calendar={buildCalendarSidebar(false)}
            tabs={buildTabs(false, true)}
            defaultTab="analytics"
            className="min-h-[300px]"
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const TabSwitchingInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
  },
  render: () => (
    <CalendarPageShell
      calendar={buildCalendarSidebar(true)}
      tabs={buildTabs(true, true)}
      defaultTab="overview"
      className="min-h-[360px]"
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('calendar-tab-overview')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Editor' }));
    await expect(canvas.getByTestId('calendar-tab-editor')).toBeVisible();
    await userEvent.click(canvas.getByRole('button', { name: 'Analytics' }));
    await expect(canvas.getByTestId('calendar-tab-analytics')).toBeVisible();
  },
};
