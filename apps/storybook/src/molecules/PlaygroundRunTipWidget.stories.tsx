import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { PlaygroundRunTipWidget } from '@app/components/molecules/PlaygroundRunTipWidget';
import type { WidgetProps } from '@/components/Editor/widgets/types';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

const BASE_WIDGET_PROPS: WidgetProps = {
  config: {},
  rawContent: '',
  sectionId: 'widget-playground-tip',
};

interface RunTipWorkbenchArgs {
  showAdjacentBlock: boolean;
  narrowContainer: boolean;
}

const meta: Meta<typeof PlaygroundRunTipWidget> = {
  title: '2. Molecules/PlaygroundRunTipWidget',
  component: PlaygroundRunTipWidget,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<RunTipWorkbenchArgs> = {
  args: {
    showAdjacentBlock: true,
    narrowContainer: false,
  },
  argTypes: {
    showAdjacentBlock: {
      control: 'boolean',
      description: 'Render a sample workout block directly below to preview the downward pointer arrow',
    },
    narrowContainer: {
      control: 'boolean',
      description: 'Constrain width to 340px mobile card width',
    },
  },
  render: ({ showAdjacentBlock, narrowContainer }) => (
    <WorkbenchStage
      title="PlaygroundRunTipWidget"
      description="Non-editable onboarding callout pointing toward the next fenced workout block."
      maxWidth={narrowContainer ? 'sm' : 'md'}
      footer={
        <StateBar
          items={[
            { label: 'adjacentBlock', value: showAdjacentBlock ? 'shown' : 'hidden' },
            { label: 'width', value: narrowContainer ? 'compact' : 'default' },
          ]}
        />
      }
    >
      <div className={narrowContainer ? 'max-w-[340px]' : 'w-full'}>
        <PlaygroundRunTipWidget {...BASE_WIDGET_PROPS} />
        {showAdjacentBlock && (
          <div className="mt-4 rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs text-foreground">
            21-15-9 Thrusters 95lb / Pull-ups
          </div>
        )}
      </div>
    </WorkbenchStage>
  ),
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PlaygroundRunTipWidget Contexts"
      description="Standalone callout vs paired above an executable workout block."
      columns={2}
    >
      <MatrixCell label="Standalone Callout" align="stretch">
        <PlaygroundRunTipWidget {...BASE_WIDGET_PROPS} />
      </MatrixCell>
      <MatrixCell label="Paired with Workout Block" align="stretch">
        <div>
          <PlaygroundRunTipWidget {...BASE_WIDGET_PROPS} />
          <div className="mt-4 rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs text-foreground">
            10:00 EMOM · 12 KB Swings 24kg
          </div>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const CopyVisibilityCheck: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => <PlaygroundRunTipWidget {...BASE_WIDGET_PROPS} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText(/Ready to try it\?/i)).toBeVisible();
    await expect(canvas.getByText(/▶ Run/i)).toBeVisible();
  },
};
