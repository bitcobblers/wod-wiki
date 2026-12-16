import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { TEST_IDS } from '@/lib/testIds';
import {
  getDefaultVisibleFieldIds,
  type EntityLevel,
} from '@app/lib/fieldProjection';
import {
  LAYOUT_MODES,
  type LayoutMode,
  type ViewSettings,
} from '@app/lib/viewSettingsStorage';
import { StreamViewPopover } from '@app/views/stream/StreamViewPopover';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface StreamViewPopoverWorkbenchArgs {
  level: EntityLevel;
  layout: LayoutMode;
  layoutCount: 2 | 3 | 4 | 5;
  showAddAction: boolean;
  addActionLabel: string;
  showAddToDashboard: boolean;
  addToDashboardDisabled: boolean;
  showQuerySettings: boolean;
}

function StreamViewPopoverHarness({
  level,
  layout: initialLayout,
  layoutCount,
  showAddAction,
  addActionLabel,
  showAddToDashboard,
  addToDashboardDisabled,
  showQuerySettings,
}: StreamViewPopoverWorkbenchArgs) {
  const availableLayouts = LAYOUT_MODES.slice(0, layoutCount);
  const resolvedInitialLayout = availableLayouts.includes(initialLayout)
    ? initialLayout
    : availableLayouts[0]!;

  const [settings, setSettings] = useState<ViewSettings>(() => ({
    level,
    layout: resolvedInitialLayout,
    visibleFields: getDefaultVisibleFieldIds(level),
  }));
  const [lastAction, setLastAction] = useState('none');

  useEffect(() => {
    setSettings({
      level,
      layout: availableLayouts.includes(initialLayout) ? initialLayout : availableLayouts[0]!,
      visibleFields: getDefaultVisibleFieldIds(level),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [level, initialLayout, layoutCount]);

  const handleToggleField = (fieldId: string) => {
    setSettings((prev) => {
      const exists = prev.visibleFields.includes(fieldId);
      const nextFields = exists
        ? prev.visibleFields.filter((id) => id !== fieldId)
        : [...prev.visibleFields, fieldId];
      return { ...prev, visibleFields: nextFields };
    });
    setLastAction(`toggle:${fieldId}`);
  };

  return (
    <WorkbenchStage
      title="StreamViewPopover"
      description="View configuration popover controlling stream layout mode, visible entity fields, and optional add/dashboard/settings actions."
      footer={
        <StateBar
          items={[
            { label: 'level', value: level },
            { label: 'layout', value: settings.layout, tone: 'primary' },
            { label: 'visibleFields', value: settings.visibleFields.length },
            { label: 'lastAction', value: lastAction },
          ]}
        />
      }
    >
      <div className="flex items-center justify-between gap-4">
        <span className="text-xs text-muted-foreground">
          Open the View popover to switch layouts or toggle visible columns.
        </span>
        <StreamViewPopover
          level={level}
          settings={settings}
          layout={settings.layout}
          availableLayouts={availableLayouts}
          onLayoutChange={(next) => {
            setSettings((prev) => ({ ...prev, layout: next }));
            setLastAction(`layout:${next}`);
          }}
          onToggleField={handleToggleField}
          addActionLabel={addActionLabel}
          onAddAction={showAddAction ? () => setLastAction('add-action') : undefined}
          onAddToDashboard={showAddToDashboard ? () => setLastAction('add-to-dashboard') : undefined}
          addToDashboardDisabled={addToDashboardDisabled}
          onOpenQuerySettings={showQuerySettings ? () => setLastAction('query-settings') : undefined}
        />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof StreamViewPopover> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/StreamViewPopover',
  component: StreamViewPopover,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<StreamViewPopoverWorkbenchArgs> = {
  args: {
    level: 'note',
    layout: 'cards',
    layoutCount: 5,
    showAddAction: true,
    addActionLabel: 'New Journal Entry',
    showAddToDashboard: true,
    addToDashboardDisabled: false,
    showQuerySettings: true,
  },
  argTypes: {
    level: {
      control: 'select',
      options: ['note', 'session', 'result', 'segment', 'effort'],
      description: 'Entity projection level controlling available fields',
    },
    layout: {
      control: 'select',
      options: [...LAYOUT_MODES],
    },
    layoutCount: {
      control: 'inline-radio',
      options: [2, 3, 4, 5],
      description: 'Number of available layout buttons (adapts grid columns)',
    },
    showAddAction: { control: 'boolean' },
    addActionLabel: { control: 'text' },
    showAddToDashboard: { control: 'boolean' },
    addToDashboardDisabled: { control: 'boolean' },
    showQuerySettings: { control: 'boolean' },
  },
  render: (args) => <StreamViewPopoverHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByTestId(TEST_IDS.STREAM_VIEW_POPOVER_TRIGGER);
    await userEvent.click(trigger);
    const body = within(canvasElement.ownerDocument.body);
    const content = await body.findByTestId(TEST_IDS.STREAM_VIEW_POPOVER_CONTENT);
    await expect(content).toBeVisible();
    await userEvent.click(within(content).getByRole('button', { name: 'Table' }));
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('layout:rows');
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="StreamViewPopover Surface Presets"
      description="Compares 5-layout calendar streams, 3-layout result tables, and 2-layout catalog indexes."
      columns={3}
    >
      <MatrixCell label="5-Layout Calendar Stream" meta="level=note · 5 layouts">
        <StreamViewPopover
          level="note"
          settings={{ level: 'note', layout: 'cards', visibleFields: getDefaultVisibleFieldIds('note') }}
          availableLayouts={['cards', 'rows', 'feed', 'agenda', 'planner']}
          onLayoutChange={() => {}}
          onToggleField={() => {}}
          addActionLabel="New Journal Entry"
          onAddAction={() => {}}
          onAddToDashboard={() => {}}
          onOpenQuerySettings={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="3-Layout Results Stream" meta="level=result · 3 layouts">
        <StreamViewPopover
          level="result"
          settings={{ level: 'result', layout: 'rows', visibleFields: getDefaultVisibleFieldIds('result') }}
          availableLayouts={['cards', 'rows', 'feed']}
          onLayoutChange={() => {}}
          onToggleField={() => {}}
          onAddToDashboard={() => {}}
        />
      </MatrixCell>

      <MatrixCell label="2-Layout Effort Reference" meta="level=effort · minimal footer">
        <StreamViewPopover
          level="effort"
          settings={{ level: 'effort', layout: 'cards', visibleFields: getDefaultVisibleFieldIds('effort') }}
          availableLayouts={['cards', 'rows']}
          onLayoutChange={() => {}}
          onToggleField={() => {}}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
