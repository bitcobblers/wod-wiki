import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { QueryToDashboardDialog } from '@app/views/analytics/QueryToDashboardDialog';
import { TEST_IDS } from '@/lib/testIds';
import { storyActions } from '../../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface QueryToDashboardWorkbenchArgs {
  open: boolean;
  initialQuery: string;
  useSubsetQuery: boolean;
  subsetQuery: string;
  preferredUnit: 'lb' | 'kg';
}

function QueryToDashboardWorkbenchHarness({
  open: initialOpen,
  initialQuery,
  useSubsetQuery,
  subsetQuery,
  preferredUnit,
}: QueryToDashboardWorkbenchArgs) {
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    setOpen(initialOpen);
  }, [initialOpen]);

  return (
    <WorkbenchStage
      title="QueryToDashboardDialog"
      description="Explorer Save -> Add to dashboard flow combining WidgetComposerDialog with destination dashboard selection or creation."
      maxWidth="lg"
      toolbar={
        <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
          Open Add to Dashboard
        </Button>
      }
      footer={
        <StateBar
          items={[
            { label: 'open', value: String(open), tone: open ? 'success' : 'default' },
            { label: 'subset', value: useSubsetQuery ? 'scoped' : 'whole-store', tone: 'primary' },
            { label: 'unit', value: preferredUnit },
          ]}
        />
      }
    >
      <p className="text-xs text-muted-foreground">
        Hydrated with <code className="font-mono text-foreground">populatedJournal</code> so dashboard destinations, prebuilt clone targets, and live WQL execution previews are available.
      </p>
      <QueryToDashboardDialog
        open={open}
        onOpenChange={setOpen}
        initialQuery={initialQuery}
        subsetQuery={useSubsetQuery ? subsetQuery : null}
        preferredUnit={preferredUnit}
      />
    </WorkbenchStage>
  );
}

interface MatrixQueryPreset {
  id: string;
  initialQuery: string;
  subsetQuery: string | null;
  preferredUnit?: string;
}

function QueryToDashboardMatrixHarness() {
  const [active, setActive] = useState<MatrixQueryPreset | null>(null);

  return (
    <>
      <VariantMatrix
        title="QueryToDashboardDialog — Query & Scope Scenarios"
        description="Launch each Explorer-to-Dashboard save scenario to inspect subset pinning, whole-store aggregates, and destination picking."
        columns={3}
      >
        <MatrixCell label="Scoped Movement Volume" meta="subsetQuery set">
          <p className="text-xs text-muted-foreground">
            Saves a weekly back-squat volume calculation pinned to a strength-tagged find subset.
          </p>
          <Button
            size="sm"
            onClick={() =>
              setActive({
                id: 'scoped-volume',
                initialQuery: 'sum:totalVolume{effort:back-squat} by {week} in lb',
                subsetQuery: ':note{tags:strength}',
                preferredUnit: 'lb',
              })
            }
          >
            Launch Scoped Save
          </Button>
        </MatrixCell>

        <MatrixCell label="Whole-Store Session Count" meta="subsetQuery={null}">
          <p className="text-xs text-muted-foreground">
            Saves an aggregate over the entire vault without a narrowed dataset subset.
          </p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() =>
              setActive({
                id: 'whole-store',
                initialQuery: 'sum:sessionLoad{} by {week} last 16w',
                subsetQuery: null,
              })
            }
          >
            Launch Whole-Store Save
          </Button>
        </MatrixCell>

        <MatrixCell label="Metric Unit Preference (kg)" meta="preferredUnit='kg'">
          <p className="text-xs text-muted-foreground">
            Seeds kettlebell swing reps &amp; volume with kilogram conversion preference.
          </p>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              setActive({
                id: 'kg-unit',
                initialQuery: 'sum:reps{effort:kettlebell-swing} by {week}',
                subsetQuery: ':note{tags:kettlebell}',
                preferredUnit: 'kg',
              })
            }
          >
            Launch Metric Save
          </Button>
        </MatrixCell>
      </VariantMatrix>

      {active && (
        <QueryToDashboardDialog
          key={active.id}
          open
          onOpenChange={(next) => {
            if (!next) setActive(null);
          }}
          initialQuery={active.initialQuery}
          subsetQuery={active.subsetQuery}
          preferredUnit={active.preferredUnit}
        />
      )}
    </>
  );
}

const meta: Meta<typeof QueryToDashboardDialog> = {
  title: '3. Organisms/Analytics & WQL/QueryToDashboardDialog',
  component: QueryToDashboardDialog,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<QueryToDashboardWorkbenchArgs> = {
  args: {
    open: true,
    initialQuery: 'sum:totalVolume{} by {week} last 8w',
    useSubsetQuery: true,
    subsetQuery: ':note{tags:benchmark}',
    preferredUnit: 'lb',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls visibility of the Explorer save-to-dashboard sheet',
    },
    initialQuery: {
      control: 'text',
      description: 'Verbatim WQL draft seeded from the analytics explorer',
    },
    useSubsetQuery: {
      control: 'boolean',
      description: 'Toggles between a scoped dataset subset and whole-store calculation',
    },
    subsetQuery: {
      control: 'text',
      description: 'Read-only dataset find WQL shown when useSubsetQuery is enabled',
    },
    preferredUnit: {
      control: 'inline-radio',
      options: ['lb', 'kg'],
      description: 'Preferred load unit passed to the preview executor',
    },
  },
  render: (args) => <QueryToDashboardWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => <QueryToDashboardMatrixHarness />,
};

export const SelectNewDashboardAndCancel: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <QueryToDashboardWorkbenchHarness
      open
      initialQuery="sum:totalVolume{} by {week} last 8w"
      useSubsetQuery={false}
      subsetQuery=""
      preferredUnit="lb"
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    await userEvent.click(await body.findByTestId(TEST_IDS.ADD_DASHBOARD_STEP_NEXT));
    const newDashBtn = await body.findByTestId(TEST_IDS.DASHBOARD_DEST_NEW);
    await userEvent.click(newDashBtn);
    await expect(await body.findByTestId(TEST_IDS.DASHBOARD_NEW_TITLE)).toBeVisible();
    await userEvent.click(body.getByRole('button', { name: 'Cancel' }));
  },
};
