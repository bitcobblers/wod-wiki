import { useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import type { CatalogFieldSuggestion, IFieldCatalog } from '@bitcobblers/wod-wiki-wql';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { AvailableFieldsPanel } from '@app/views/analytics/AvailableFieldsPanel';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type CatalogPreset = 'populated' | 'minimal' | 'empty';

interface AvailableFieldsWorkbenchArgs {
  preset: CatalogPreset;
  maxWidth: 'sm' | 'md' | 'lg';
}

const POPULATED_FIELDS: CatalogFieldSuggestion[] = [
  {
    id: 'metric.resistance:number',
    path: 'metric.resistance',
    kind: 'number',
    dimension: 'mass',
    units: ['kg', 'lb'],
    spellings: ['resistance', 'load'],
  },
  {
    id: 'metric.elapsed:number',
    path: 'metric.elapsed',
    kind: 'number',
    dimension: 'duration',
    units: ['s', 'ms'],
    spellings: ['elapsed', 'duration'],
  },
  {
    id: 'metric.distance:number',
    path: 'metric.distance',
    kind: 'number',
    dimension: 'length',
    units: ['m', 'km', 'mi'],
    spellings: ['distance'],
  },
  {
    id: 'metric.reps:number',
    path: 'metric.reps',
    kind: 'number',
    dimension: 'count',
    units: ['reps'],
    spellings: ['reps'],
  },
  {
    id: 'effort.discipline:string',
    path: 'effort.discipline',
    kind: 'string',
    units: [],
    spellings: ['discipline'],
  },
  {
    id: 'session.rpe:number',
    path: 'session.rpe',
    kind: 'number',
    dimension: 'rating',
    units: [],
    spellings: ['RPE'],
  },
];

const MINIMAL_FIELDS: CatalogFieldSuggestion[] = [
  {
    id: 'metric.reps:number',
    path: 'metric.reps',
    kind: 'number',
    dimension: 'count',
    units: ['reps'],
    spellings: ['reps'],
  },
  {
    id: 'note.tag:string',
    path: 'note.tag',
    kind: 'string',
    units: [],
    spellings: ['tags'],
  },
];

function createStaticCatalog(initial: readonly CatalogFieldSuggestion[]): IFieldCatalog & {
  pushField: (field: CatalogFieldSuggestion) => void;
} {
  let rows = [...initial];
  const listeners = new Set<() => void>();

  return {
    listByPrefix: async (prefix, limit = 50) => {
      const normalized = prefix.trim().toLowerCase();
      return rows
        .filter(
          (f) =>
            !normalized ||
            f.path.toLowerCase().includes(normalized) ||
            f.spellings.some((s) => s.toLowerCase().includes(normalized)),
        )
        .slice(0, limit);
    },
    lookup: async (fieldPath) => rows.filter((f) => f.path === fieldPath),
    listValues: async () => [],
    onChange: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    pushField: (field) => {
      if (rows.some((r) => r.id === field.id)) return;
      rows = [...rows, field];
      for (const listener of listeners) listener();
    },
  };
}

function AvailableFieldsWorkbenchHarness({
  preset,
  maxWidth,
}: AvailableFieldsWorkbenchArgs) {
  const [pushedCount, setPushedCount] = useState(0);
  const counterRef = useRef(0);

  const catalog = useMemo(() => {
    const seed =
      preset === 'populated'
        ? POPULATED_FIELDS
        : preset === 'minimal'
          ? MINIMAL_FIELDS
          : [];
    return createStaticCatalog(seed);
  }, [preset]);

  const handleEmitField = () => {
    counterRef.current += 1;
    catalog.pushField({
      id: `custom.power_${counterRef.current}:number`,
      path: `custom.power_${counterRef.current}`,
      kind: 'number',
      dimension: 'power',
      units: ['W'],
      spellings: [`power_${counterRef.current}`],
    });
    setPushedCount((c) => c + 1);
  };

  return (
    <WorkbenchStage
      title="AvailableFieldsPanel"
      description="Collapsible field discovery panel reading bounded catalog suggestions with live invalidation updates."
      maxWidth={maxWidth}
      toolbar={
        <Button size="sm" variant="outline" onClick={handleEmitField}>
          Emit Catalog Field
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'preset', value: preset, tone: 'primary' },
            { label: 'livePushes', value: pushedCount, tone: pushedCount > 0 ? 'success' : 'default' },
          ]}
        />
      }
    >
      <AvailableFieldsPanel key={preset} catalog={catalog} />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof AvailableFieldsPanel> = {
  title: '3. Organisms/Analytics & WQL/AvailableFieldsPanel',
  component: AvailableFieldsPanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<AvailableFieldsWorkbenchArgs> = {
  args: {
    preset: 'populated',
    maxWidth: 'md',
  },
  argTypes: {
    preset: {
      control: 'inline-radio',
      options: ['populated', 'minimal', 'empty'],
      description: 'Controls the mock IFieldCatalog dataset supplied to the panel',
    },
    maxWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg'],
      description: 'Container width for testing narrow inspector sidebars vs explorer views',
    },
  },
  render: (args) => <AvailableFieldsWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const populated = createStaticCatalog(POPULATED_FIELDS);
    const minimal = createStaticCatalog(MINIMAL_FIELDS);
    const empty = createStaticCatalog([]);

    return (
      <VariantMatrix
        title="AvailableFieldsPanel — Catalog States"
        description="Compares populated, minimal, and empty field discovery catalogs."
        columns={3}
      >
        <MatrixCell label="Populated Catalog (6 fields)" meta="mass · duration · length" align="stretch">
          <AvailableFieldsPanel catalog={populated} />
        </MatrixCell>

        <MatrixCell label="Minimal Catalog (2 fields)" meta="reps · tags" align="stretch">
          <AvailableFieldsPanel catalog={minimal} />
        </MatrixCell>

        <MatrixCell label="Empty Catalog (0 fields)" meta="fresh vault" align="stretch">
          <AvailableFieldsPanel catalog={empty} />
        </MatrixCell>
      </VariantMatrix>
    );
  },
};

export const ExpandAndFilterInteraction: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <AvailableFieldsWorkbenchHarness preset="populated" maxWidth="md" />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const toggle = await canvas.findByRole('button', { name: /Available fields \(6\)/i });
    await userEvent.click(toggle);
    const filterInput = await canvas.findByPlaceholderText(/Filter fields/i);
    await userEvent.type(filterInput, 'resistance');
    await expect(await canvas.findByText('metric.resistance')).toBeVisible();
    await expect(canvas.queryByText('metric.distance')).toBeNull();
  },
};
