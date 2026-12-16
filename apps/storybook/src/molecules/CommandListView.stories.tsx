import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { expect, fn, userEvent, within } from 'storybook/test';
import { BookOpen, Flame, LayoutDashboard, Timer } from 'lucide-react';
import { CommandListView } from '@/components/molecules/CommandListView';
import type { IListItem } from '@/components/molecules/types';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface PaletteItemPayload {
  kind: 'note' | 'action' | 'dashboard';
}

const SAMPLE_ITEMS: IListItem<PaletteItemPayload>[] = [
  {
    id: 'note-fran',
    label: 'Fran (21-15-9)',
    subtitle: 'Benchmarks · Thrusters 95lb & Pull-ups',
    group: 'Workouts',
    icon: <Flame className="h-4 w-4" aria-hidden="true" />,
    payload: { kind: 'note' },
  },
  {
    id: 'note-emom',
    label: 'Kettlebell EMOM 10:00',
    subtitle: 'Conditioning · 24kg Swings + Burpees',
    group: 'Workouts',
    icon: <Timer className="h-4 w-4" aria-hidden="true" />,
    payload: { kind: 'note' },
  },
  {
    id: 'dash-weekly',
    label: 'Weekly Training Load',
    subtitle: 'Dashboard · Volume, TIS, and Polarized Zones',
    group: 'Dashboards',
    icon: <LayoutDashboard className="h-4 w-4" aria-hidden="true" />,
    payload: { kind: 'dashboard' },
  },
  {
    id: 'nb-benchmarks',
    label: 'Benchmarks Notebook',
    subtitle: '14 workouts · CrossFit Girls & Heroes',
    group: 'Notebooks',
    icon: <BookOpen className="h-4 w-4" aria-hidden="true" />,
    payload: { kind: 'action' },
  },
];

interface CommandListWorkbenchArgs {
  placeholder: string;
  initialQuery: string;
  embedded: boolean;
  empty: boolean;
  onSelect: (item: IListItem<PaletteItemPayload>) => void;
}

function CommandListWorkbench(args: CommandListWorkbenchArgs) {
  const [query, setQuery] = useState(args.initialQuery);
  const [selected, setSelected] = useState<string>('none');
  const items = args.empty ? [] : SAMPLE_ITEMS;

  return (
    <WorkbenchStage
      title="CommandListView"
      description="Keyboard-navigable command palette listbox with grouped results and search filtering."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'query', value: query || '(empty)' },
            { label: 'selected', value: selected, tone: selected !== 'none' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <CommandListView
        items={items}
        query={query}
        onQueryChange={setQuery}
        onSelect={(item) => {
          setSelected(item.label);
          args.onSelect(item);
        }}
        isOpen
        onClose={() => {}}
        embedded={args.embedded}
        placeholder={args.placeholder}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof CommandListView> = {
  title: '2. Molecules/CommandListView',
  component: CommandListView,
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

export const Workbench: StoryObj<CommandListWorkbenchArgs> = {
  args: {
    placeholder: 'Search workouts, dashboards, or notebooks…',
    initialQuery: '',
    embedded: true,
    empty: false,
    onSelect: fn(),
  },
  argTypes: {
    placeholder: { control: 'text' },
    initialQuery: { control: 'text' },
    embedded: { control: 'boolean' },
    empty: { control: 'boolean' },
  },
  render: (args) => (
    <CommandListWorkbench key={`${args.initialQuery}-${args.empty}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="CommandListView States"
      description="Grouped results vs no-match empty state."
      columns={2}
    >
      <MatrixCell label="Grouped Results" meta="4 items · 3 groups" align="stretch">
        <CommandListView
          items={SAMPLE_ITEMS}
          query=""
          onQueryChange={() => {}}
          onSelect={() => {}}
          isOpen
          onClose={() => {}}
          embedded
        />
      </MatrixCell>
      <MatrixCell label="No Results Empty State" meta='query="snatch"' align="stretch">
        <CommandListView
          items={SAMPLE_ITEMS}
          query="snatch"
          onQueryChange={() => {}}
          onSelect={() => {}}
          isOpen
          onClose={() => {}}
          embedded
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const FilterAndSelectCheck: StoryObj<CommandListWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    placeholder: 'Search workouts…',
    initialQuery: '',
    embedded: true,
    empty: false,
    onSelect: fn(),
  },
  render: (args) => <CommandListWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const input = canvas.getByTestId('palette-search-input');
    await userEvent.type(input, 'Fran');
    await expect(canvas.getByText('Fran (21-15-9)')).toBeVisible();
    await userEvent.click(canvas.getByText('Fran (21-15-9)'));
    await expect(args.onSelect).toHaveBeenCalledTimes(1);
  },
};
