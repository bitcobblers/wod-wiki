import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { TEST_IDS } from '@/lib/testIds';
import type { Entry } from '@app/lib/entryMapper';
import { SchedulePeekDrawer } from '@app/views/stream/SchedulePeekDrawer';
import {
  JOURNAL_NOTE_ENTRY,
  NOTEBOOK_WORKOUT_ENTRY,
  RESULT_ENTRY,
  TODAY_DATE_KEY,
} from '../../views/entryFixtures';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

const SCHEDULE_PEEK_ENTRY: Entry = {
  ...JOURNAL_NOTE_ENTRY,
  scheduleStatus: 'planned',
};

const DAY_PEEK_ENTRIES: Entry[] = [
  SCHEDULE_PEEK_ENTRY,
  RESULT_ENTRY,
  NOTEBOOK_WORKOUT_ENTRY,
];

type PeekMode = 'closed' | 'schedule-entry' | 'day-summary';

interface SchedulePeekDrawerWorkbenchArgs {
  mode: PeekMode;
  dayDate: string;
  includeDayEntries: boolean;
}

function SchedulePeekDrawerHarness({
  mode: initialMode,
  dayDate,
  includeDayEntries,
}: SchedulePeekDrawerWorkbenchArgs) {
  const [mode, setMode] = useState<PeekMode>(initialMode);
  const [activeEntry, setActiveEntry] = useState<Entry | null>(
    initialMode === 'schedule-entry' ? SCHEDULE_PEEK_ENTRY : null,
  );
  const [lastEvent, setLastEvent] = useState('none');

  useEffect(() => {
    setMode(initialMode);
    setActiveEntry(initialMode === 'schedule-entry' ? SCHEDULE_PEEK_ENTRY : null);
  }, [initialMode]);

  const entryProp = mode === 'schedule-entry' ? (activeEntry ?? SCHEDULE_PEEK_ENTRY) : null;
  const dayDateProp = mode === 'day-summary' ? dayDate : null;

  return (
    <WorkbenchStage
      title="SchedulePeekDrawer"
      description="Docked right-edge facade over EntityPeekDrawer supporting both individual schedule entries and civil-date day summaries."
      footer={
        <StateBar
          items={[
            { label: 'mode', value: mode, tone: mode !== 'closed' ? 'primary' : 'default' },
            { label: 'dayDate', value: dayDate },
            { label: 'lastEvent', value: lastEvent },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={mode === 'schedule-entry' ? 'default' : 'outline'}
          onClick={() => {
            setActiveEntry(SCHEDULE_PEEK_ENTRY);
            setMode('schedule-entry');
            setLastEvent('opened:schedule-entry');
          }}
        >
          Peek Schedule Entry
        </Button>
        <Button
          type="button"
          size="sm"
          variant={mode === 'day-summary' ? 'default' : 'outline'}
          onClick={() => {
            setActiveEntry(null);
            setMode('day-summary');
            setLastEvent(`opened:day:${dayDate}`);
          }}
        >
          Peek Day Summary
        </Button>
        {mode !== 'closed' && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setMode('closed');
              setLastEvent('closed');
            }}
          >
            Close Drawer
          </Button>
        )}
      </div>

      <SchedulePeekDrawer
        entry={entryProp}
        dayDate={dayDateProp}
        dayEntries={includeDayEntries ? DAY_PEEK_ENTRIES : []}
        onClose={() => {
          setMode('closed');
          setLastEvent('onClose');
        }}
        onRunEntry={(entry) => setLastEvent(`run:${entry.title}`)}
        onPlanForDate={(dateKey) => setLastEvent(`plan:${dateKey}`)}
        onSelectEntry={(entry) => {
          setActiveEntry(entry);
          setMode('schedule-entry');
          setLastEvent(`drill:${entry.title}`);
        }}
        onMutated={() => setLastEvent('mutated')}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof SchedulePeekDrawer> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/SchedulePeekDrawer',
  component: SchedulePeekDrawer,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'populatedJournal',
  },
};

export default meta;

export const Workbench: StoryObj<SchedulePeekDrawerWorkbenchArgs> = {
  args: {
    mode: 'closed',
    dayDate: TODAY_DATE_KEY,
    includeDayEntries: true,
  },
  argTypes: {
    mode: {
      control: 'inline-radio',
      options: ['closed', 'schedule-entry', 'day-summary'],
      description: 'Active drawer mode (starts closed so Docs stays unobscured; use buttons or Control to open)',
    },
    dayDate: {
      control: 'text',
      description: 'Civil YYYY-MM-DD date key for Day Summary peek mode',
    },
    includeDayEntries: {
      control: 'boolean',
      description: 'Supplies pre-projected fallback dayEntries for the Day Summary list',
    },
  },
  render: (args) => <SchedulePeekDrawerHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(canvas.getByRole('button', { name: 'Peek Day Summary' }));
    await waitFor(async () => {
      await expect(body.getByTestId(TEST_IDS.CALENDAR_PEEK_DRAWER)).toBeVisible();
    });
    await userEvent.click(body.getByTestId(TEST_IDS.CALENDAR_PEEK_CLOSE));
    await waitFor(async () => {
      await expect(body.queryByTestId(TEST_IDS.CALENDAR_PEEK_DRAWER)).not.toBeInTheDocument();
    });
  },
};

function MatrixLauncher() {
  const [active, setActive] = useState<'none' | 'entry' | 'day' | 'empty-day'>('none');

  return (
    <>
      <VariantMatrix
        title="SchedulePeekDrawer Peek Targets"
        description="Launch any target configuration below to inspect the single docked right-edge drawer shell."
        columns={3}
      >
        <MatrixCell label="Schedule Entry Peek" meta="target.kind = schedule">
          <p className="w-full text-xs text-muted-foreground">
            Inspects a scheduled workout note with status actions, run trigger, and script preview.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setActive('entry')}>
            Open Schedule Entry
          </Button>
        </MatrixCell>

        <MatrixCell label="Populated Day Summary" meta={`dayDate = ${TODAY_DATE_KEY}`}>
          <p className="w-full text-xs text-muted-foreground">
            Shows scheduled workouts and completed results for a single day with drill-down links.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setActive('day')}>
            Open Day Summary
          </Button>
        </MatrixCell>

        <MatrixCell label="Empty Day Summary" meta="dayEntries = []">
          <p className="w-full text-xs text-muted-foreground">
            Displays the empty civil-date shell with the Plan-for-date call to action.
          </p>
          <Button type="button" size="sm" variant="outline" onClick={() => setActive('empty-day')}>
            Open Empty Day
          </Button>
        </MatrixCell>
      </VariantMatrix>

      <SchedulePeekDrawer
        entry={active === 'entry' ? SCHEDULE_PEEK_ENTRY : null}
        dayDate={active === 'day' ? TODAY_DATE_KEY : active === 'empty-day' ? '2026-12-25' : null}
        dayEntries={active === 'day' ? DAY_PEEK_ENTRIES : []}
        onClose={() => setActive('none')}
        onRunEntry={() => {}}
        onPlanForDate={() => {}}
        onSelectEntry={() => setActive('entry')}
      />
    </>
  );
}

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <MatrixLauncher />,
};
