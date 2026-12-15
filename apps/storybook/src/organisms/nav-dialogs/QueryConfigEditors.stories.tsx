import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { SOURCE_OPTIONS } from '@bitcobblers/wod-wiki-ui';
import {
  ConfigSection,
  FavoriteOptionsEditor,
  GroupByFavoritesEditor,
  ScopeFavoritesEditor,
  ShortcutsEditor,
  type ShortcutRow,
} from '@app/components/organisms/wql/queryConfigEditors';
import { ALL_SHORTCUT_ID, SHORTCUT_ICONS } from '@app/lib/routeWqlShortcuts';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface QueryConfigEditorsWorkbenchArgs {
  customScopesEnabled: boolean;
  customGroupByEnabled: boolean;
  reorderableGeneric: boolean;
  showShortcutError: boolean;
}

const GENERIC_CHOICES = [
  { value: 'benchmark', label: 'Benchmark' },
  { value: 'strength', label: 'Strength' },
  { value: 'conditioning', label: 'Conditioning' },
  { value: 'mobility', label: 'Mobility' },
] as const;

const GENERIC_LABELS: Record<string, string> = Object.fromEntries(
  GENERIC_CHOICES.map((c) => [c.value, c.label]),
);

const INITIAL_SHORTCUTS: ShortcutRow[] = [
  { id: ALL_SHORTCUT_ID, label: 'All Journal', icon: 'calendar', wql: '' },
  { id: 'strength', label: 'Strength Block', icon: 'dumbbell', wql: ':note{tags:strength} last 4w' },
  { id: 'benchmarks', label: 'Benchmarks', icon: 'star', wql: ':note{tags:benchmark}' },
  { id: 'feeds', label: 'Subscribed Feeds', icon: 'rss', wql: '', to: '/feeds' },
];

function QueryConfigEditorsWorkbenchHarness({
  customScopesEnabled: initialScopesEnabled,
  customGroupByEnabled: initialGroupByEnabled,
  reorderableGeneric,
  showShortcutError,
}: QueryConfigEditorsWorkbenchArgs) {
  const [scopesEnabled, setScopesEnabled] = useState(initialScopesEnabled);
  const [groupByEnabled, setGroupByEnabled] = useState(initialGroupByEnabled);
  const [scopes, setScopes] = useState<string[]>(['journal', 'notebooks']);
  const [groupBy, setGroupBy] = useState<string[]>(['week', 'notebook']);
  const [genericTags, setGenericTags] = useState<string[]>(['benchmark', 'strength']);
  const [shortcuts, setShortcuts] = useState<ShortcutRow[]>(INITIAL_SHORTCUTS);
  const [lastAction, setLastAction] = useState('idle');

  useEffect(() => {
    setScopesEnabled(initialScopesEnabled);
  }, [initialScopesEnabled]);

  useEffect(() => {
    setGroupByEnabled(initialGroupByEnabled);
  }, [initialGroupByEnabled]);

  return (
    <WorkbenchStage
      title="QueryConfigEditors"
      description="Controlled building blocks for per-surface WQL configuration: ConfigSection, ScopeFavoritesEditor, GroupByFavoritesEditor, FavoriteOptionsEditor, and ShortcutsEditor."
      maxWidth="lg"
      footer={
        <StateBar
          items={[
            { label: 'scopes', value: scopesEnabled ? scopes.join(', ') || 'empty' : 'system-default', tone: scopesEnabled ? 'primary' : 'default' },
            { label: 'groupBy', value: groupByEnabled ? groupBy.join(', ') || 'empty' : 'system-default' },
            { label: 'shortcuts', value: shortcuts.length },
            { label: 'lastAction', value: lastAction },
          ]}
        />
      }
    >
      <div className="space-y-6">
        <ConfigSection
          label="Where-stored scope favorites"
          enabled={scopesEnabled}
          onEnabledChange={setScopesEnabled}
          testId="wb-scope-toggle"
        >
          {scopesEnabled && (
            <ScopeFavoritesEditor
              values={scopes}
              choices={SOURCE_OPTIONS}
              onChange={(next) => {
                setScopes(next);
                setLastAction(`scopes:[${next.join(',')}]`);
              }}
              testPrefix="wb-scope"
            />
          )}
        </ConfigSection>

        <ConfigSection
          label="Group-by dimension favorites"
          enabled={groupByEnabled}
          onEnabledChange={setGroupByEnabled}
          testId="wb-group-toggle"
        >
          {groupByEnabled && (
            <GroupByFavoritesEditor
              values={groupBy}
              onChange={(next) => {
                setGroupBy(next);
                setLastAction(`groupBy:[${next.join(',')}]`);
              }}
              testPrefix="wb-group"
            />
          )}
        </ConfigSection>

        <div className="space-y-2 border-t border-border pt-4">
          <p className="text-xs font-semibold text-muted-foreground">
            Generic FavoriteOptionsEditor
          </p>
          <FavoriteOptionsEditor
            values={genericTags}
            choices={GENERIC_CHOICES}
            labels={GENERIC_LABELS}
            reorderable={reorderableGeneric}
            onChange={(next) => {
              setGenericTags(next);
              setLastAction(`tags:[${next.join(',')}]`);
            }}
            testPrefix="wb-generic"
          />
        </div>

        <div className="border-t border-border pt-4">
          <ShortcutsEditor
            shortcuts={shortcuts}
            icons={SHORTCUT_ICONS}
            landingId={ALL_SHORTCUT_ID}
            onEdit={(s) => setLastAction(`edit:${s.id}`)}
            onDelete={(id) => {
              setShortcuts((prev) => prev.filter((s) => s.id !== id));
              setLastAction(`deleted:${id}`);
            }}
            onCreate={() => {
              const id = `custom-${shortcuts.length + 1}`;
              setShortcuts((prev) => [
                ...prev,
                { id, label: `Saved View ${prev.length + 1}`, icon: 'bookmark', wql: ':note{}' },
              ]);
              setLastAction(`created:${id}`);
            }}
            error={showShortcutError ? 'Storage quota exceeded — changes were not persisted.' : null}
            testPrefix="wb-shortcuts"
          />
        </div>
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof FavoriteOptionsEditor> = {
  title: '3. Organisms/Analytics & WQL/QueryConfigEditors',
  component: FavoriteOptionsEditor,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<QueryConfigEditorsWorkbenchArgs> = {
  args: {
    customScopesEnabled: true,
    customGroupByEnabled: true,
    reorderableGeneric: true,
    showShortcutError: false,
  },
  argTypes: {
    customScopesEnabled: {
      control: 'boolean',
      description: 'Toggles the ConfigSection switch for ScopeFavoritesEditor',
    },
    customGroupByEnabled: {
      control: 'boolean',
      description: 'Toggles the ConfigSection switch for GroupByFavoritesEditor',
    },
    reorderableGeneric: {
      control: 'boolean',
      description: 'Enables move up/down priority buttons on FavoriteOptionsEditor',
    },
    showShortcutError: {
      control: 'boolean',
      description: 'Surfaces a storage error alert banner inside ShortcutsEditor',
    },
  },
  render: (args) => <QueryConfigEditorsWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="QueryConfigEditors — Controlled Editor Specimens"
      description="Each controlled primitive rendered independently with representative data."
      columns={2}
    >
      <MatrixCell label="FavoriteOptionsEditor (Non-Reorderable)" meta="reorderable={false}" align="stretch">
        <FavoriteOptionsEditor
          values={['benchmark', 'mobility']}
          choices={GENERIC_CHOICES}
          labels={GENERIC_LABELS}
          onChange={() => {}}
          testPrefix="mx-fav"
        />
      </MatrixCell>

      <MatrixCell label="ScopeFavoritesEditor (Reorderable)" meta="SOURCE_OPTIONS" align="stretch">
        <ScopeFavoritesEditor
          values={['journal', 'notebooks']}
          choices={SOURCE_OPTIONS}
          onChange={() => {}}
          testPrefix="mx-scope"
        />
      </MatrixCell>

      <MatrixCell label="GroupByFavoritesEditor" meta="GROUP_BY_DIMENSIONS" align="stretch">
        <GroupByFavoritesEditor
          values={['week', 'month']}
          onChange={() => {}}
          testPrefix="mx-group"
        />
      </MatrixCell>

      <MatrixCell label="ConfigSection (Off vs On)" meta="Switch gate" align="stretch">
        <ConfigSection
          label="System default active"
          enabled={false}
          onEnabledChange={() => {}}
          testId="mx-section-off"
        >
          <p className="text-xs text-muted-foreground">
            Using the surface&apos;s built-in defaults.
          </p>
        </ConfigSection>
      </MatrixCell>

      <MatrixCell label="ShortcutsEditor (With Error Alert)" meta="4 shortcuts" align="stretch" className="md:col-span-2">
        <ShortcutsEditor
          shortcuts={INITIAL_SHORTCUTS}
          icons={SHORTCUT_ICONS}
          landingId={ALL_SHORTCUT_ID}
          onEdit={() => {}}
          onDelete={() => {}}
          onCreate={() => {}}
          error="Delete failed — storage is unavailable. Nothing was lost."
          testPrefix="mx-shortcuts"
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ReorderAndRemoveChips: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <QueryConfigEditorsWorkbenchHarness
      customScopesEnabled
      customGroupByEnabled={false}
      reorderableGeneric
      showShortcutError={false}
    />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByTestId('wb-generic-add-conditioning'));
    await expect(canvas.getByTestId('wb-generic-chip-conditioning')).toBeVisible();
    await userEvent.click(canvas.getByTestId('wb-generic-remove-benchmark'));
    await expect(canvas.queryByTestId('wb-generic-chip-benchmark')).toBeNull();
  },
};
