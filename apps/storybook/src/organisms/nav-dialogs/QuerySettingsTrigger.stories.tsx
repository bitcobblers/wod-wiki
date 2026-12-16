import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, userEvent, within } from 'storybook/test';
import { QuerySettingsTrigger } from '@app/components/organisms/wql/QuerySettingsTrigger';
import { NavigationDrawerProvider } from '@app/nav/NavigationDrawerContext';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

interface QuerySettingsTriggerWorkbenchArgs {
  insideNavigationDrawer: boolean;
  railWidth: 'narrow' | 'standard' | 'wide';
}

const RAIL_WIDTH_CLASSES: Record<QuerySettingsTriggerWorkbenchArgs['railWidth'], string> = {
  narrow: 'w-40',
  standard: 'w-60',
  wide: 'w-80',
};

function QuerySettingsTriggerWorkbenchHarness({
  insideNavigationDrawer,
  railWidth,
}: QuerySettingsTriggerWorkbenchArgs) {
  const [openClicks, setOpenClicks] = useState(0);
  const [drawerDismisses, setDrawerDismisses] = useState(0);

  const trigger = (
    <div className={RAIL_WIDTH_CLASSES[railWidth]}>
      <QuerySettingsTrigger onOpen={() => setOpenClicks((c) => c + 1)} />
    </div>
  );

  return (
    <WorkbenchStage
      title="QuerySettingsTrigger"
      description="Sidebar footer button that closes an active mobile navigation drawer before opening per-surface query settings."
      maxWidth="md"
      centered
      footer={
        <StateBar
          items={[
            { label: 'drawerContext', value: insideNavigationDrawer ? 'active' : 'desktop-noop', tone: insideNavigationDrawer ? 'primary' : 'default' },
            { label: 'railWidth', value: railWidth },
            { label: 'onOpen', value: openClicks, tone: openClicks > 0 ? 'success' : 'default' },
            { label: 'drawerClosed', value: drawerDismisses },
          ]}
        />
      }
    >
      {insideNavigationDrawer ? (
        <NavigationDrawerProvider close={() => setDrawerDismisses((c) => c + 1)}>
          {trigger}
        </NavigationDrawerProvider>
      ) : (
        trigger
      )}
    </WorkbenchStage>
  );
}

const meta: Meta<typeof QuerySettingsTrigger> = {
  title: '3. Organisms/Analytics & WQL/QuerySettingsTrigger',
  component: QuerySettingsTrigger,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<QuerySettingsTriggerWorkbenchArgs> = {
  args: {
    insideNavigationDrawer: true,
    railWidth: 'standard',
  },
  argTypes: {
    insideNavigationDrawer: {
      control: 'boolean',
      description: 'Wraps trigger in NavigationDrawerProvider to observe mobile drawer dismissal on click',
    },
    railWidth: {
      control: 'inline-radio',
      options: ['narrow', 'standard', 'wide'],
      description: 'Simulated navigation sidebar column width',
    },
  },
  render: (args) => <QuerySettingsTriggerWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="QuerySettingsTrigger — Sidebar Rail Widths"
      description="Verifies truncation, icon alignment, and touch-target sizing across desktop and drawer widths."
      columns={3}
    >
      <MatrixCell label="Narrow Rail" meta="w-36" align="stretch">
        <div className="w-36">
          <QuerySettingsTrigger onOpen={() => {}} />
        </div>
      </MatrixCell>

      <MatrixCell label="Standard L2 Sidebar" meta="w-56" align="stretch">
        <div className="w-56">
          <QuerySettingsTrigger onOpen={() => {}} />
        </div>
      </MatrixCell>

      <MatrixCell label="Mobile Drawer Footer" meta="w-full + DrawerProvider" align="stretch">
        <NavigationDrawerProvider close={() => {}}>
          <QuerySettingsTrigger onOpen={() => {}} />
        </NavigationDrawerProvider>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ClickClosesDrawerAndOpensSettings: StoryObj = {
  tags: ['!dev'],
  parameters: { controls: { disable: true } },
  render: () => (
    <QuerySettingsTriggerWorkbenchHarness insideNavigationDrawer railWidth="standard" />
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const btn = canvas.getByTestId('query-settings-trigger');
    await userEvent.click(btn);
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('onOpen:1');
    await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('drawerClosed:1');
  },
};
