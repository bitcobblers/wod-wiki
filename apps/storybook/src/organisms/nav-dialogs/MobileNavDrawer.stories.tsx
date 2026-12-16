import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Menu } from 'lucide-react';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { MobileNavDrawer } from '@app/nav/MobileNavDrawer';
import { NavProvider } from '@app/nav/NavContext';
import { appNavTree } from '@app/nav/appNavTree';
import type { NavItem } from '@app/nav/navTypes';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type DrawerRoute = '/journal' | '/notes' | '/sessions' | '/settings/appearance';
type DrawerTreeMode = 'full-app' | 'empty-fallback';

interface MobileNavDrawerWorkbenchArgs {
  open: boolean;
  route: DrawerRoute;
  treeMode: DrawerTreeMode;
}

const EMPTY_TREE: NavItem[] = [];

function DrawerWorkbenchHarness({
  open: controlledOpen,
  route,
  treeMode,
}: MobileNavDrawerWorkbenchArgs) {
  const [open, setOpen] = useState(controlledOpen);
  const [searchCount, setSearchCount] = useState(0);

  useEffect(() => {
    setOpen(controlledOpen);
  }, [controlledOpen]);

  const tree = treeMode === 'full-app' ? appNavTree : EMPTY_TREE;

  return (
    <MemoryRouter key={`${route}-${treeMode}`} initialEntries={[route]}>
      <NavProvider tree={tree}>
        <DrawerWorkbenchInner
          open={open}
          onOpen={() => setOpen(true)}
          onClose={() => setOpen(false)}
          treeMode={treeMode}
          searchCount={searchCount}
          onSearch={() => setSearchCount((n) => n + 1)}
        />
      </NavProvider>
    </MemoryRouter>
  );
}

function DrawerWorkbenchInner({
  open,
  onOpen,
  onClose,
  treeMode,
  searchCount,
  onSearch,
}: {
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  treeMode: DrawerTreeMode;
  searchCount: number;
  onSearch: () => void;
}) {
  const location = useLocation();

  return (
    <WorkbenchStage
      title="MobileNavDrawer"
      description="Single-column drill-down mobile drawer (<1024px) with quick theme/unit utilities. Best viewed at Phone Portrait (375px)."
      maxWidth="md"
      footer={
        <StateBar
          items={[
            { label: 'Drawer', value: open ? 'Open' : 'Closed', tone: open ? 'primary' : 'default' },
            { label: 'Route', value: location.pathname },
            { label: 'Tree', value: treeMode },
            { label: 'Find taps', value: searchCount },
          ]}
        />
      }
    >
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" onClick={onOpen}>
          <Menu className="size-4" aria-hidden="true" />
          Open Navigation Drawer
        </Button>
        <p className="text-xs text-muted-foreground">
          The drawer portal applies <code className="font-mono">lg:hidden</code>; switch Storybook viewport to Phone Portrait (375px) to inspect the slide-over panel.
        </p>
      </div>

      <MobileNavDrawer open={open} close={onClose} onSearch={onSearch}>
        <div className="p-4 text-xs text-muted-foreground">
          Drilled L2 panel content renders here when an item with children or a panel is selected.
        </div>
      </MobileNavDrawer>
    </WorkbenchStage>
  );
}

function MatrixDrawerTrigger({
  route,
  tree,
  buttonLabel,
  childCopy,
}: {
  route: DrawerRoute;
  tree: NavItem[];
  buttonLabel: string;
  childCopy: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <MemoryRouter initialEntries={[route]}>
      <NavProvider tree={tree}>
        <div className="flex flex-col gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
            <Menu className="size-4" aria-hidden="true" />
            {buttonLabel}
          </Button>
          <span className="font-mono text-xs text-muted-foreground">
            state: {open ? 'open' : 'closed'}
          </span>
          <MobileNavDrawer open={open} close={() => setOpen(false)} onSearch={() => setOpen(false)}>
            <div className="p-4 text-xs text-muted-foreground">{childCopy}</div>
          </MobileNavDrawer>
        </div>
      </NavProvider>
    </MemoryRouter>
  );
}

const meta: Meta<typeof MobileNavDrawer> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/MobileNavDrawer',
  component: MobileNavDrawer,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    viewport: { defaultViewport: 'mobilePortrait' },
  },
};

export default meta;

export const Workbench: StoryObj<MobileNavDrawerWorkbenchArgs> = {
  args: {
    open: false,
    route: '/journal',
    treeMode: 'full-app',
  },
  argTypes: {
    open: {
      control: 'boolean',
      description: 'Controls whether the slide-over navigation drawer is open',
    },
    route: {
      control: 'select',
      options: ['/journal', '/notes', '/sessions', '/settings/appearance'],
      description: 'Active route highlighted in the drawer menu',
    },
    treeMode: {
      control: 'inline-radio',
      options: ['full-app', 'empty-fallback'],
      description: 'Switches between the full 5-zone appNavTree and the empty-tree fallback view',
    },
  },
  render: (args) => <DrawerWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="MobileNavDrawer Configurations"
      description="Interactive drawer launchers across routes and nav-tree modes (open on <1024px viewports)."
      columns={3}
    >
      <MatrixCell label="Journal Route" meta="/journal · appNavTree" align="stretch">
        <MatrixDrawerTrigger
          route="/journal"
          tree={appNavTree}
          buttonLabel="Launch Journal Drawer"
          childCopy="Journal L2 drill-down panel content."
        />
      </MatrixCell>

      <MatrixCell label="Settings Route" meta="/settings/appearance" align="stretch">
        <MatrixDrawerTrigger
          route="/settings/appearance"
          tree={appNavTree}
          buttonLabel="Launch Settings Drawer"
          childCopy="Settings L2 drill-down panel content."
        />
      </MatrixCell>

      <MatrixCell label="Empty Tree Fallback" meta="tree=[]" align="stretch">
        <MatrixDrawerTrigger
          route="/notes"
          tree={EMPTY_TREE}
          buttonLabel="Launch Fallback Drawer"
          childCopy="Custom fallback children rendered when no nav tree is supplied."
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
