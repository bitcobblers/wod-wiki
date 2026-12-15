import { useMemo, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { parseQuery } from '@bitcobblers/wod-wiki-wql';
import {
  buildAddableFilterGroups,
  buildScopeZones,
  WqlScopeMap,
  wqlToPills,
  type QueryClause,
} from '@bitcobblers/wod-wiki-ui';
import type { ClauseItemsResult } from '../../../../packages/ui/src/composer/clauseItems';
import type { ActiveEditor } from '../../../../packages/ui/src/composer/useWqlComposerController';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const ALLOWED_TYPES = new Set([
  'agg',
  'metric',
  'target',
  'effort',
  'notebook',
  'tag',
  'time',
  'groupby',
  'rollup',
  'unit',
]);

const SAMPLE_ITEMS = [
  { value: 'thruster', label: 'Thruster', group: 'Barbell' },
  { value: 'pull-up', label: 'Pull-up', group: 'Gymnastics' },
  { value: 'back-squat', label: 'Back Squat', group: 'Barbell' },
];

const SAMPLE_VALUES: ClauseItemsResult = {
  items: SAMPLE_ITEMS,
  filteredItems: SAMPLE_ITEMS,
  selectedValues: ['thruster'],
  isMulti: true,
  typedValue: '',
  canCommitTyped: false,
  loading: false,
  openSlot: false,
  hasFilterInput: true,
  emptyText: null,
};

interface ScopeMapWorkbenchArgs {
  query: string;
  surface: 'inline' | 'popover' | 'sheet';
  openInspector: boolean;
}

function ScopeMapWorkbench({ query, surface, openInspector }: ScopeMapWorkbenchArgs) {
  const pickerRef = useRef<HTMLInputElement | null>(null);
  const ast = useMemo(() => parseQuery(query), [query]);
  const pills = useMemo(() => wqlToPills(query) ?? [], [query]);
  const zones = useMemo(
    () => buildScopeZones(pills, ast, ALLOWED_TYPES, new Set()),
    [pills, ast],
  );
  const visiblePills = useMemo(() => zones.flatMap((z) => z.clauses), [zones]);
  const [active, setActive] = useState<ActiveEditor>(() =>
    openInspector && visiblePills[0] ? { kind: 'value', clause: visiblePills[0] } : { kind: 'closed' },
  );
  const [search, setSearch] = useState('');
  const [highlight, setHighlight] = useState(0);
  const addableGroups = useMemo(
    () => buildAddableFilterGroups(['effort', 'notebook', 'tag', 'time', 'groupby', 'unit'], search),
    [search],
  );

  return (
    <WorkbenchStage
      title="WqlScopeMap"
      description="4-zone WQL grammar map (WHAT / WHERE / WHEN / GROUP) with docked Clause Inspector."
      maxWidth="xl"
      padding="none"
      footer={
        <StateBar
          items={[
            { label: 'surface', value: surface },
            { label: 'zones', value: zones.length },
            { label: 'active', value: active.kind === 'value' ? active.clause.type : active.kind, tone: active.kind !== 'closed' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <WqlScopeMap
        surface={surface}
        zones={zones}
        visiblePills={visiblePills}
        ignoredClauses={visiblePills.filter((p) => p.invalid)}
        active={active}
        activeZone={active.kind === 'value' ? visiblePills.find((p) => p.id === active.clause.id)?.zone : undefined}
        caretClauseId={null}
        listId="story-scope-map-list"
        search={search}
        onSearchChange={setSearch}
        highlight={highlight}
        onHighlight={setHighlight}
        pickerRef={pickerRef}
        values={SAMPLE_VALUES}
        preferredItems={SAMPLE_VALUES.filteredItems.slice(0, 2)}
        addableGroups={addableGroups}
        draftWindow={() => undefined}
        onOpenClause={(clause: QueryClause) => setActive({ kind: 'value', clause })}
        onRemoveClause={() => {}}
        onRemoveAllIgnored={() => {}}
        onOpenAddFilter={() => setActive({ kind: 'add-filter' })}
        onOpenField={(type) => setActive({ kind: 'value', clause: { id: `new-${type}`, type: type as QueryClause['type'], label: type, value: '' } })}
        onUpdateClause={() => {}}
        onChooseValue={() => {}}
        onMoveEditor={() => false}
        onCloseInspector={() => setActive({ kind: 'closed' })}
        onKeyDown={() => {}}
        onPillRailKeyDown={() => {}}
        onError={() => {}}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof WqlScopeMap> = {
  title: '2. Molecules/WqlScopeMap',
  component: WqlScopeMap,
  tags: ['autodocs'],
  parameters: { layout: 'padded' },
};

export default meta;

export const Workbench: StoryObj<ScopeMapWorkbenchArgs> = {
  args: {
    query: 'sum:totalVolume{effort:thruster} by {week} last 8w',
    surface: 'inline',
    openInspector: false,
  },
  argTypes: {
    query: { control: 'text' },
    surface: { control: 'inline-radio', options: ['inline', 'popover', 'sheet'] },
    openInspector: { control: 'boolean' },
  },
  render: (args) => (
    <ScopeMapWorkbench key={`${args.query}-${args.openInspector}`} {...args} />
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="WqlScopeMap Queries"
      description="Aggregate query zones vs content find query zones with implicit time/group slots."
      columns={1}
    >
      <MatrixCell label="Aggregate Query" meta="WHAT / WHERE / WHEN / GROUP" align="stretch">
        <ScopeMapWorkbench query="sum:totalVolume{effort:thruster} by {week} last 8w" surface="inline" openInspector={false} />
      </MatrixCell>
      <MatrixCell label="Find Query (Implicit Slots)" meta=":note{tags:benchmark}" align="stretch">
        <ScopeMapWorkbench query=":note{tags:benchmark}" surface="inline" openInspector={false} />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const OpenClauseInspectorCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <ScopeMapWorkbench
      query="sum:totalVolume{effort:thruster} by {week}"
      surface="inline"
      openInspector={false}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('wql-scope-map')).toBeVisible();
    await userEvent.click(canvas.getByTestId('token-slot-effort'));
    await expect(canvas.getByTestId('wql-clause-editor')).toBeVisible();
  },
};
