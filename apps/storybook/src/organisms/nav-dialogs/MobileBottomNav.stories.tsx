import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { MobileBottomNav } from '@app/nav/MobileBottomNav';
import { NavProvider, useNav } from '@app/nav/NavContext';
import { appNavTree } from '@app/nav/appNavTree';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type RouteOption = '/journal' | '/notes' | '/sessions' | '/efforts';

interface MobileBottomNavWorkbenchArgs {
  route: RouteOption;
  moreOpen: boolean;
}

function MobileBottomNavStage({
  initialRoute,
  moreOpen,
}: {
  initialRoute: RouteOption;
  moreOpen: boolean;
}) {
  const [moreClicks, setMoreClicks] = useState(0);
  const [createClicks, setCreateClicks] = useState(0);

  return (
    <MemoryRouter key={initialRoute} initialEntries={[initialRoute]}>
      <NavProvider tree={appNavTree}>
        <MobileBottomNavInner
          moreOpen={moreOpen}
          moreClicks={moreClicks}
          createClicks={createClicks}
          onMoreClick={() => setMoreClicks((n) => n + 1)}
          onCreateClick={() => setCreateClicks((n) => n + 1)}
        />
      </NavProvider>
    </MemoryRouter>
  );
}

function MobileBottomNavInner({
  moreOpen,
  moreClicks,
  createClicks,
  onMoreClick,
  onCreateClick,
}: {
  moreOpen: boolean;
  moreClicks: number;
  createClicks: number;
  onMoreClick: () => void;
  onCreateClick: () => void;
}) {
  const location = useLocation();
  const { registerCreateJournal } = useNav();

  useEffect(() => {
    registerCreateJournal(() => {
      onCreateClick();
    });
  }, [registerCreateJournal, onCreateClick]);

  return (
    <WorkbenchStage
      title="MobileBottomNav"
      description="5-slot gym-floor bottom navigation bar (<1024px) framed inline for inspection."
      maxWidth="sm"
      padding="sm"
      footer={
        <StateBar
          items={[
            { label: 'Route', value: location.pathname, tone: 'primary' },
            { label: 'More open', value: String(moreOpen) },
            { label: '+ New taps', value: createClicks },
            { label: 'More taps', value: moreClicks },
          ]}
        />
      }
    >
      <div className="overflow-hidden rounded-lg border border-border bg-background pt-6 [&>nav]:static [&>nav]:lg:block">
        <div className="px-4 pb-4 text-xs text-muted-foreground">
          Active route preview: <code className="font-mono text-foreground">{location.pathname}</code>
        </div>
        <MobileBottomNav onOpenMore={onMoreClick} moreOpen={moreOpen} />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof MobileBottomNav> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/MobileBottomNav',
  component: MobileBottomNav,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<MobileBottomNavWorkbenchArgs> = {
  args: {
    route: '/journal',
    moreOpen: false,
  },
  argTypes: {
    route: {
      control: 'select',
      options: ['/journal', '/notes', '/sessions', '/efforts'],
      description: 'Active route driving tab highlight state',
    },
    moreOpen: {
      control: 'boolean',
      description: 'Highlights the More button and sets aria-expanded when the drawer is open',
    },
  },
  render: ({ route, moreOpen }) => (
    <MobileBottomNavStage initialRoute={route} moreOpen={moreOpen} />
  ),
};

const MATRIX_SCENARIOS: ReadonlyArray<{
  label: string;
  meta: string;
  route: RouteOption;
  moreOpen?: boolean;
}> = [
  { label: 'Journal Active', meta: '/journal', route: '/journal' },
  { label: 'Library Active', meta: '/notes', route: '/notes' },
  { label: 'Analyze Active', meta: '/sessions', route: '/sessions' },
  { label: 'More Drawer Open', meta: 'moreOpen=true', route: '/efforts', moreOpen: true },
];

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="MobileBottomNav States"
      description="All four primary navigation zones and the More drawer active state."
      columns={2}
    >
      {MATRIX_SCENARIOS.map((scenario) => (
        <MatrixCell
          key={scenario.label}
          label={scenario.label}
          meta={scenario.meta}
          align="stretch"
        >
          <MemoryRouter initialEntries={[scenario.route]}>
            <NavProvider tree={appNavTree}>
              <div className="overflow-hidden rounded-lg border border-border bg-background [&>nav]:static [&>nav]:lg:block">
                <MobileBottomNav
                  onOpenMore={() => {}}
                  moreOpen={Boolean(scenario.moreOpen)}
                />
              </div>
            </NavProvider>
          </MemoryRouter>
        </MatrixCell>
      ))}
    </VariantMatrix>
  ),
};
