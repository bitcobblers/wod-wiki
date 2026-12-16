import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter } from 'react-router-dom';
import { Play } from 'lucide-react';
import { expect, userEvent, within } from 'storybook/test';
import { appNavTree } from '@app/nav/appNavTree';
import { NavProvider, useNav } from '@app/nav/NavContext';
import { TEST_IDS } from '@/lib/testIds';
import {
  L3DrawerStateProvider,
  L3DrawerTrigger,
} from '@/panels/page-shells/L3DrawerTrigger';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type NavRailMode = 'details' | 'outline-only';

interface L3DrawerTriggerWorkbenchArgs {
  railHasContent: boolean;
  hasAppliedFilters: boolean;
  navRailMode: NavRailMode;
}

function NavContentSeeder({
  mode,
  children,
}: {
  mode: NavRailMode;
  children: React.ReactNode;
}) {
  const { setL3Items, setL3Actions, setL3Connections } = useNav();

  useEffect(() => {
    setL3Items([
      { id: 'sec-warmup', label: 'Warm-up', action: { type: 'scroll', sectionId: 'sec-warmup' } },
      { id: 'sec-metcon', label: 'Main Metcon', action: { type: 'scroll', sectionId: 'sec-metcon' } },
    ]);
    if (mode === 'details') {
      setL3Actions?.([
        { id: 'run', label: 'Run Workout', icon: Play, group: 'primary', onRun: () => {} },
      ]);
    } else {
      setL3Actions?.([]);
    }
    setL3Connections?.(undefined);
    return () => {
      setL3Items([]);
      setL3Actions?.([]);
      setL3Connections?.(undefined);
    };
  }, [mode, setL3Actions, setL3Connections, setL3Items]);

  return <>{children}</>;
}

function L3DrawerTriggerHarness({
  railHasContent,
  hasAppliedFilters,
  navRailMode,
}: L3DrawerTriggerWorkbenchArgs) {
  const [openClicks, setOpenClicks] = useState(0);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280,
  );

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const inActiveBreakpoint = viewportWidth >= 1024 && viewportWidth < 1520;

  return (
    <NavContentSeeder mode={navRailMode}>
      <L3DrawerStateProvider
        value={{
          railHasContent,
          hasAppliedFilters,
          openRightDrawer: () => setOpenClicks((n) => n + 1),
        }}
      >
        <WorkbenchStage
          title="L3DrawerTrigger & L3DrawerStateProvider"
          description="Header trigger that opens the L3 right-hand slide-over drawer at lg..<2xl viewports (1024px–1519px). Returns null on mobile (<1024px) and wide 2xl+ viewports where the inline rail is already visible."
          footer={
            <StateBar
              items={[
                { label: 'railHasContent', value: String(railHasContent) },
                { label: 'hasAppliedFilters', value: String(hasAppliedFilters), tone: hasAppliedFilters ? 'warning' : 'default' },
                { label: 'expectedLabel', value: navRailMode === 'outline-only' ? 'Outline' : 'Details', tone: 'primary' },
                { label: 'viewport', value: `${viewportWidth}px (${inActiveBreakpoint ? 'lg..2xl visible' : 'hidden by breakpoint'})` },
                { label: 'openClicks', value: openClicks, tone: openClicks > 0 ? 'success' : 'default' },
              ]}
            />
          }
        >
          <div className="flex flex-wrap items-center justify-between gap-4 rounded-lg border border-border bg-background px-4 py-3">
            <span className="text-xs text-muted-foreground">
              {!railHasContent
                ? 'railHasContent=false: trigger intentionally suppresses itself.'
                : inActiveBreakpoint
                  ? 'Trigger active at current desktop width (1024px–1519px).'
                  : 'Resize preview to 1024px–1519px (Desktop 1440px viewport) to see the responsive lg..<2xl button.'}
            </span>
            <L3DrawerTrigger />
          </div>
        </WorkbenchStage>
      </L3DrawerStateProvider>
    </NavContentSeeder>
  );
}

const meta: Meta<typeof L3DrawerTrigger> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/L3DrawerTrigger',
  component: L3DrawerTrigger,
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <MemoryRouter initialEntries={['/journal']}>
        <NavProvider tree={appNavTree}>
          <Story />
        </NavProvider>
      </MemoryRouter>
    ),
  ],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<L3DrawerTriggerWorkbenchArgs> = {
  args: {
    railHasContent: true,
    hasAppliedFilters: true,
    navRailMode: 'details',
  },
  argTypes: {
    railHasContent: {
      control: 'boolean',
      description: 'Provided via L3DrawerStateProvider; false hides the trigger',
    },
    hasAppliedFilters: {
      control: 'boolean',
      description: 'Displays the semantic warning dot when filters are active',
    },
    navRailMode: {
      control: 'inline-radio',
      options: ['details', 'outline-only'],
      description: 'Switches L3 context between Actions+Outline ("Details") and Outline-only ("Outline")',
    },
  },
  render: (args) => <L3DrawerTriggerHarness {...args} />,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('workbench-stage')).toBeVisible();
    const width = window.innerWidth;
    if (width >= 1024 && width < 1520) {
      const trigger = canvas.getByTestId(TEST_IDS.L3_DRAWER_TRIGGER);
      await expect(trigger).toBeVisible();
      await userEvent.click(trigger);
      await expect(canvas.getByTestId('workbench-state-bar')).toHaveTextContent('openClicks:1');
    }
  },
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="L3DrawerTrigger States (Visible at 1024px–1519px)"
      description="Each cell mounts L3DrawerStateProvider + L3DrawerTrigger with distinct content and filter indicator flags."
      columns={3}
    >
      <MatrixCell label="Details Trigger (Idle)" meta="railHasContent=true · no dot">
        <NavProvider tree={appNavTree}>
          <NavContentSeeder mode="details">
            <L3DrawerStateProvider
              value={{ railHasContent: true, hasAppliedFilters: false, openRightDrawer: () => {} }}
            >
              <L3DrawerTrigger />
            </L3DrawerStateProvider>
          </NavContentSeeder>
        </NavProvider>
      </MatrixCell>

      <MatrixCell label="Details Trigger (Active Filters Dot)" meta="hasAppliedFilters=true">
        <NavProvider tree={appNavTree}>
          <NavContentSeeder mode="details">
            <L3DrawerStateProvider
              value={{ railHasContent: true, hasAppliedFilters: true, openRightDrawer: () => {} }}
            >
              <L3DrawerTrigger />
            </L3DrawerStateProvider>
          </NavContentSeeder>
        </NavProvider>
      </MatrixCell>

      <MatrixCell label="Outline-Only Trigger" meta='label="Outline"'>
        <NavProvider tree={appNavTree}>
          <NavContentSeeder mode="outline-only">
            <L3DrawerStateProvider
              value={{ railHasContent: true, hasAppliedFilters: false, openRightDrawer: () => {} }}
            >
              <L3DrawerTrigger />
            </L3DrawerStateProvider>
          </NavContentSeeder>
        </NavProvider>
      </MatrixCell>
    </VariantMatrix>
  ),
};
