import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { Calendar, ChevronDown, Play, Settings2 } from 'lucide-react';
import { ButtonGroup } from '@/components/molecules/ButtonGroup';
import type { INavActivation } from '@/nav/navTypes';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../testing/workbench';

interface ButtonGroupWorkbenchArgs {
  variant: 'default' | 'primary';
  size: 'xs' | 'sm' | 'default';
  primaryLabel: string;
  secondaryLabel: string;
  onPrimary: () => void;
  onSecondary: () => void;
}

function ButtonGroupWorkbench(args: ButtonGroupWorkbenchArgs) {
  const [lastTriggered, setLastTriggered] = useState('none');

  const primary: INavActivation = {
    id: 'primary-action',
    label: args.primaryLabel,
    icon: args.variant === 'primary' ? Play : Calendar,
    action: {
      type: 'call',
      handler: () => {
        setLastTriggered(`primary:${args.primaryLabel}`);
        args.onPrimary();
      },
    },
  };

  const secondary: INavActivation = {
    id: 'secondary-action',
    label: args.secondaryLabel,
    icon: args.variant === 'primary' ? Settings2 : ChevronDown,
    action: {
      type: 'call',
      handler: () => {
        setLastTriggered(`secondary:${args.secondaryLabel}`);
        args.onSecondary();
      },
    },
  };

  return (
    <WorkbenchStage
      title="ButtonGroup"
      description="Two-sided split pill button pairing a primary labeled action with a secondary icon trigger."
      maxWidth="md"
      centered
      footer={
        <StateBar
          items={[
            { label: 'variant', value: args.variant },
            { label: 'size', value: args.size },
            { label: 'lastTriggered', value: lastTriggered, tone: lastTriggered !== 'none' ? 'primary' : 'default' },
          ]}
        />
      }
    >
      <ButtonGroup
        primary={primary}
        secondary={secondary}
        variant={args.variant}
        size={args.size}
      />
    </WorkbenchStage>
  );
}

const meta: Meta<typeof ButtonGroup> = {
  title: '2. Molecules/ButtonGroup',
  component: ButtonGroup,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    a11y: { test: 'error' },
  },
};

export default meta;

export const Workbench: StoryObj<ButtonGroupWorkbenchArgs> = {
  args: {
    variant: 'primary',
    size: 'default',
    primaryLabel: 'Start Timer',
    secondaryLabel: 'Timer options',
    onPrimary: fn(),
    onSecondary: fn(),
  },
  argTypes: {
    variant: { control: 'inline-radio', options: ['default', 'primary'] },
    size: { control: 'inline-radio', options: ['xs', 'sm', 'default'] },
    primaryLabel: { control: 'text' },
    secondaryLabel: { control: 'text' },
  },
  render: (args) => <ButtonGroupWorkbench {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => {
    const noopPrimary: INavActivation = {
      id: 'run',
      label: 'Run Workout',
      icon: Play,
      action: { type: 'call', handler: () => {} },
    };
    const noopSecondary: INavActivation = {
      id: 'opts',
      label: 'More options',
      icon: ChevronDown,
      action: { type: 'call', handler: () => {} },
    };
    return (
      <VariantMatrix
        title="ButtonGroup Variants × Sizes"
        description="Default subtle pill and primary hero CTA across xs, sm, and default sizes."
        columns={3}
      >
        {(['xs', 'sm', 'default'] as const).map((size) => (
          <MatrixCell key={`default-${size}`} label={`Default (${size})`} meta={`size="${size}"`} align="center">
            <ButtonGroup primary={noopPrimary} secondary={noopSecondary} variant="default" size={size} />
          </MatrixCell>
        ))}
        {(['xs', 'sm', 'default'] as const).map((size) => (
          <MatrixCell key={`primary-${size}`} label={`Primary (${size})`} meta={`size="${size}"`} align="center">
            <ButtonGroup primary={noopPrimary} secondary={noopSecondary} variant="primary" size={size} />
          </MatrixCell>
        ))}
      </VariantMatrix>
    );
  },
};

export const DualActionInteraction: StoryObj<ButtonGroupWorkbenchArgs> = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  args: {
    variant: 'primary',
    size: 'default',
    primaryLabel: 'Start Timer',
    secondaryLabel: 'Timer options',
    onPrimary: fn(),
    onSecondary: fn(),
  },
  render: (args) => <ButtonGroupWorkbench {...args} />,
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    await userEvent.click(canvas.getByRole('button', { name: 'Start Timer' }));
    await expect(args.onPrimary).toHaveBeenCalledTimes(1);
    await userEvent.click(canvas.getByRole('button', { name: 'Timer options' }));
    await expect(args.onSecondary).toHaveBeenCalledTimes(1);
  },
};
