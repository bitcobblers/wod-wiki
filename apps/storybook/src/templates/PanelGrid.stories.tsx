import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { PanelGrid } from '@/panels/panel-system/PanelGrid';
import type { PanelDescriptor, PanelLayoutState } from '@/panels/panel-system/types';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../testing/workbench';

interface PanelGridWorkbenchArgs {
  primarySpan: 1 | 2 | 3;
  expandedPanelId: 'none' | 'plan' | 'preview';
  hideSecondaryOnMobile: boolean;
}

function buildPanels(primarySpan: number, hideSecondaryOnMobile: boolean): PanelDescriptor[] {
  return [
    {
      id: 'plan',
      defaultSpan: primarySpan,
      content: (
        <div className="flex h-full flex-col justify-between border-r border-border bg-card p-4" data-testid="grid-panel-plan">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Plan Editor</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Primary authoring column ({primarySpan}u flex span).
            </p>
          </div>
          <code className="font-mono text-xs text-muted-foreground">panelId: plan</code>
        </div>
      ),
    },
    {
      id: 'preview',
      defaultSpan: 1,
      hideOnMobile: hideSecondaryOnMobile,
      content: (
        <div className="flex h-full flex-col justify-between bg-muted/30 p-4" data-testid="grid-panel-preview">
          <div>
            <h3 className="text-sm font-semibold text-foreground">Live Preview</h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Companion telemetry and compiled block summary.
            </p>
          </div>
          <code className="font-mono text-xs text-muted-foreground">panelId: preview</code>
        </div>
      ),
    },
  ];
}

const meta: Meta = {
  title: '4. Templates/PanelGrid',
  component: PanelGrid,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PanelGridWorkbenchArgs> = {
  args: {
    primarySpan: 2,
    expandedPanelId: 'none',
    hideSecondaryOnMobile: false,
  },
  argTypes: {
    primarySpan: {
      control: 'inline-radio',
      options: [1, 2, 3],
      description: 'Flex span unit assigned to the primary Plan panel',
    },
    expandedPanelId: {
      control: 'inline-radio',
      options: ['none', 'plan', 'preview'],
      description: 'Expand one panel to 100% width and hide siblings',
    },
    hideSecondaryOnMobile: {
      control: 'boolean',
      description: 'Hide the secondary preview panel below mobile breakpoint',
    },
  },
  render: ({ primarySpan, expandedPanelId, hideSecondaryOnMobile }) => {
    const panels = buildPanels(primarySpan, hideSecondaryOnMobile);
    const layoutState: PanelLayoutState = {
      viewId: 'plan',
      panelSpans: { plan: primarySpan, preview: 1 },
      expandedPanelId: expandedPanelId === 'none' ? null : expandedPanelId,
    };

    return (
      <WorkbenchStage
        title="PanelGrid"
        description="Responsive flex panel grid honoring span ratios and single-panel expansion."
        maxWidth="xl"
        padding="none"
        footer={
          <StateBar
            items={[
              { label: 'primarySpan', value: primarySpan, tone: 'primary' },
              { label: 'expanded', value: expandedPanelId },
              { label: 'hideOnMobile', value: String(hideSecondaryOnMobile) },
            ]}
          />
        }
      >
        <div className="h-[320px]">
          <PanelGrid panels={panels} layoutState={layoutState} />
        </div>
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
  },
  render: () => (
    <VariantMatrix
      title="PanelGrid — Split vs Expanded"
      description="Compare a 2:1 authoring split against a maximized single-panel layout."
      columns={2}
    >
      <MatrixCell label="2:1 Authoring Split" meta="expandedPanelId=null" align="stretch">
        <div className="h-[220px] overflow-hidden rounded-md border border-border">
          <PanelGrid
            panels={buildPanels(2, false)}
            layoutState={{
              viewId: 'plan',
              panelSpans: { plan: 2, preview: 1 },
              expandedPanelId: null,
            }}
          />
        </div>
      </MatrixCell>
      <MatrixCell label="Expanded Primary" meta="expandedPanelId='plan'" align="stretch">
        <div className="h-[220px] overflow-hidden rounded-md border border-border">
          <PanelGrid
            panels={buildPanels(2, false)}
            layoutState={{
              viewId: 'plan',
              panelSpans: { plan: 2, preview: 1 },
              expandedPanelId: 'plan',
            }}
          />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ExpandedPanelHidesSiblings: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'padded',
  },
  render: () => (
    <div className="h-[240px]">
      <PanelGrid
        panels={buildPanels(2, false)}
        layoutState={{
          viewId: 'plan',
          panelSpans: { plan: 2, preview: 1 },
          expandedPanelId: 'plan',
        }}
      />
    </div>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('grid-panel-plan')).toBeVisible();
    await expect(canvas.getByTestId('grid-panel-preview')).not.toBeVisible();
  },
};
