import type { Meta, StoryObj } from '@storybook/react-vite';
import { QuickUtilityPopover } from '@app/nav/QuickUtilityPopover';
import { AudioProvider } from '@/contexts/AudioContext';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface QuickUtilityPopoverWorkbenchArgs {
  variant: 'rail' | 'mobile-list';
  showAudioControl: boolean;
}

const meta: Meta<typeof QuickUtilityPopover> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/QuickUtilityPopover',
  component: QuickUtilityPopover,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<QuickUtilityPopoverWorkbenchArgs> = {
  args: {
    variant: 'rail',
    showAudioControl: true,
  },
  argTypes: {
    variant: {
      control: 'inline-radio',
      options: ['rail', 'mobile-list'],
      description: 'Compact AppRail icon trigger or full-width mobile list row',
    },
    showAudioControl: {
      control: 'boolean',
      description: 'Wraps in AudioProvider so the Timer Sound mute toggle appears inside the popover',
    },
  },
  render: ({ variant, showAudioControl }) => {
    const trigger = (
      <div
        className={
          variant === 'rail'
            ? 'flex w-20 justify-center rounded-lg border border-border bg-muted/30 py-3'
            : 'w-full max-w-xs rounded-lg border border-border bg-muted/30 p-2'
        }
      >
        <QuickUtilityPopover variant={variant} />
      </div>
    );

    return (
      <WorkbenchStage
        title="QuickUtilityPopover"
        description="Compact gym-floor controls for Theme (Light/Dark/Auto), Units (kg/lb), and Timer sound."
        maxWidth="md"
        footer={
          <StateBar
            items={[
              { label: 'Variant', value: variant, tone: 'primary' },
              { label: 'AudioProvider', value: showAudioControl ? 'Mounted' : 'Omitted' },
            ]}
          />
        }
      >
        {showAudioControl ? <AudioProvider>{trigger}</AudioProvider> : trigger}
      </WorkbenchStage>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="QuickUtilityPopover Variants"
      description="Rail trigger vs mobile list row, with and without AudioProvider sound controls."
      columns={2}
    >
      <MatrixCell label="Rail + Audio" meta='variant="rail" + AudioProvider' align="center">
        <AudioProvider>
          <div className="flex w-20 justify-center rounded-lg border border-border bg-muted/30 py-2">
            <QuickUtilityPopover variant="rail" />
          </div>
        </AudioProvider>
      </MatrixCell>

      <MatrixCell label="Rail (No Audio)" meta='variant="rail"' align="center">
        <div className="flex w-20 justify-center rounded-lg border border-border bg-muted/30 py-2">
          <QuickUtilityPopover variant="rail" />
        </div>
      </MatrixCell>

      <MatrixCell label="Mobile List + Audio" meta='variant="mobile-list" + AudioProvider' align="stretch">
        <AudioProvider>
          <div className="rounded-lg border border-border bg-muted/30 p-2">
            <QuickUtilityPopover variant="mobile-list" />
          </div>
        </AudioProvider>
      </MatrixCell>

      <MatrixCell label="Mobile List (No Audio)" meta='variant="mobile-list"' align="stretch">
        <div className="rounded-lg border border-border bg-muted/30 p-2">
          <QuickUtilityPopover variant="mobile-list" />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
