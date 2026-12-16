import type { Meta, StoryObj } from '@storybook/react-vite';
import type { HistoryRecord } from '@/types/history';
import { historyEntryToListItem } from '@/components/molecules/adapters/historyAdapter';
import { DefaultListItem } from '@/components/molecules/DefaultListItem';
import type { ListItemContext } from '@/components/molecules/types';

const DEFAULT_CONTEXT: ListItemContext = {
  isSelected: false,
  isActive: false,
  depth: 0,
  actions: [],
  onSelect: () => {},
  executeAction: () => {},
};

function makeEntry(
  overrides: { type: NonNullable<HistoryRecord['type']>; title: string },
  seedId: string,
): HistoryRecord {
  return {
    id: seedId,
    title: overrides.title,
    type: overrides.type,
    rawContent: '',
    createdAt: 1774000000000,
    updatedAt: 1774000000000,
    targetDate: 1774000000000,
    tags: ['benchmark'],
    schemaVersion: 1,
    results: {
      startTime: 1774000000000,
      endTime: 1774000320000,
      duration: 320000,
      completed: true,
    },
  };
}

function renderGroup(title: string, entries: HistoryRecord[]) {
  return (
    <div className="min-w-0 space-y-2">
      <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
        {title}
      </h2>
      <div
        role="listbox"
        aria-label={title}
        className="rounded-xl border border-border bg-card p-2 space-y-1"
      >
        {entries.map((entry) => {
          const item = historyEntryToListItem(entry);
          return <DefaultListItem key={entry.id} item={item} ctx={DEFAULT_CONTEXT} />;
        })}
      </div>
    </div>
  );
}

interface RecordTypeIconWorkbenchArgs {
  type: NonNullable<HistoryRecord['type']>;
  title: string;
  isSelected: boolean;
  isActive: boolean;
}

const meta: Meta<typeof DefaultListItem> = {
  title: '1. Atoms/RecordTypeIcons',
  component: DefaultListItem,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<RecordTypeIconWorkbenchArgs> = {
  args: {
    type: 'note',
    title: 'Fran Benchmark',
    isSelected: false,
    isActive: false,
  },
  argTypes: {
    type: {
      control: 'inline-radio',
      options: ['playground', 'note', 'template'],
      description: 'Record type controlling icon branding (Beaker, BookOpen, DocumentDuplicate)',
    },
    title: {
      control: 'text',
      description: 'Leave blank to inspect untitled fallback formatting',
    },
    isSelected: { control: 'boolean' },
    isActive: { control: 'boolean' },
  },
  render: ({ type, title, isSelected, isActive }) => {
    const entry = makeEntry({ type, title }, `workbench-${type}`);
    const item = historyEntryToListItem(entry);
    return (
      <div
        role="listbox"
        aria-label="Record type preview"
        className="max-w-md rounded-xl border border-border bg-card p-3"
      >
        <DefaultListItem
          item={item}
          ctx={{ ...DEFAULT_CONTEXT, isSelected, isActive }}
        />
      </div>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <div className="max-w-5xl grid grid-cols-1 gap-6 md:grid-cols-3">
      {renderGroup('Playground Sessions (Beaker)', [
        makeEntry({ type: 'playground', title: '' }, 'pg-empty'),
        makeEntry({ type: 'playground', title: 'Interval Sprints' }, 'pg-short'),
        makeEntry(
          {
            type: 'playground',
            title:
              'High Volume Olympic Weightlifting & Metcon Complex with Accessory Squats and Extended Core Work',
          },
          'pg-long',
        ),
      ])}
      {renderGroup('Workout Notes (BookOpen)', [
        makeEntry({ type: 'note', title: '' }, 'note-empty'),
        makeEntry({ type: 'note', title: 'Fran Benchmark' }, 'note-short'),
        makeEntry(
          {
            type: 'note',
            title:
              'Murph Hero WOD with 20lb Weighted Vest, Strict Pull-ups, Push-ups, and Air Squats',
          },
          'note-long',
        ),
      ])}
      {renderGroup('Templates (DocumentDuplicate)', [
        makeEntry({ type: 'template', title: '' }, 'tpl-empty'),
        makeEntry({ type: 'template', title: '5x5 Strength Template' }, 'tpl-short'),
        makeEntry(
          {
            type: 'template',
            title:
              'Periodized 12-Week Linear Progression Strength and Conditioning Template with Dynamic Deload Cycles',
          },
          'tpl-long',
        ),
      ])}
    </div>
  ),
};
