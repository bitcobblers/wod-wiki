import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { CastButtonRpc } from '@/components/organisms/cast/CastButtonRpc';
import { TvMenuButton, TvSideMenu } from '@/components/organisms/cast/TvSideMenu';
import { ReceiverStackPanel } from '@/panels/track-panel-chromecast';
import { PanelSizeProvider } from '@/panels/panel-system/PanelSizeContext';
import type { CastReceiverTheme } from '@/services/cast/rpc/RpcMessages';
import type { ClockKeyMode } from '@/clock/clockCommands';
import { MatrixCell, StateBar, VariantMatrix, WorkbenchStage } from '../../testing/workbench';

const MockStackSlot = () => (
  <div className="space-y-2 rounded-lg border border-border bg-card p-4 text-xs text-foreground">
    <div className="flex items-center justify-between border-b border-border pb-2">
      <span className="font-semibold">Receiver Runtime Stack</span>
      <span className="font-mono text-muted-foreground">depth 2</span>
    </div>
    <div className="rounded-md border border-border bg-background px-3 py-2 font-mono">
      Round 2 / 3 · Helen
    </div>
    <div className="ml-4 rounded-md border border-primary/40 bg-primary/10 px-3 py-2 font-mono text-primary">
      21 Kettlebell Swings @24kg
    </div>
  </div>
);

interface CastControlsArgs {
  menuOpen: boolean;
  tvTheme: CastReceiverTheme;
  controlMode: ClockKeyMode;
  canReturnHome: boolean;
}

function CastControlsWorkbench({
  menuOpen,
  tvTheme,
  controlMode,
  canReturnHome,
}: CastControlsArgs) {
  const [open, setOpen] = useState(menuOpen);
  const [theme, setTheme] = useState<CastReceiverTheme>(tvTheme);
  const [mode, setMode] = useState<ClockKeyMode>(controlMode);
  const [lastAction, setLastAction] = useState('ready');

  return (
    <PanelSizeProvider>
      <WorkbenchStage
        title="Cast Controls & TV Navigation"
        description="Sender-side CastButtonRpc, Chromecast receiver TvMenuButton + TvSideMenu drawer, and ReceiverStackPanel."
        maxWidth="lg"
        toolbar={
          <div className="flex items-center gap-2">
            <CastButtonRpc />
            <TvMenuButton onOpen={() => setOpen(true)} />
          </div>
        }
        footer={
          <StateBar
            items={[
              { label: 'TV Theme', value: theme, tone: 'primary' },
              { label: 'Control Mode', value: mode },
              { label: 'Menu', value: open ? 'open' : 'closed' },
              { label: 'Action', value: lastAction },
            ]}
          />
        }
      >
        <ReceiverStackPanel VisualStateSlot={MockStackSlot} />

        <TvSideMenu
          open={open}
          theme={theme}
          controlMode={mode}
          canReturnHome={canReturnHome}
          onClose={() => {
            setOpen(false);
            setLastAction('close');
          }}
          onBackToLibrary={() => {
            setOpen(false);
            setLastAction('back-to-library');
          }}
          onToggleTheme={() => {
            setTheme((t) => (t === 'dark' ? 'light' : 'dark'));
            setLastAction('toggle-theme');
          }}
          onToggleControlMode={() => {
            setMode((m) => (m === 'navigation' ? 'keypad' : 'navigation'));
            setLastAction('toggle-control-mode');
          }}
          onOpenKeyCheck={() => {
            setOpen(false);
            setLastAction('open-key-check');
          }}
          onDisconnect={() => {
            setOpen(false);
            setLastAction('disconnect');
          }}
        />
      </WorkbenchStage>
    </PanelSizeProvider>
  );
}

const meta: Meta<CastControlsArgs> = {
  title: '3. Organisms/Timer & Cast/Cast Controls & TV Menu',
  component: CastControlsWorkbench,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
    domainState: 'activeSession',
  },
  args: {
    menuOpen: false,
    tvTheme: 'dark',
    controlMode: 'navigation',
    canReturnHome: true,
  },
  argTypes: {
    menuOpen: { control: 'boolean', description: 'Open the 10-foot TvSideMenu drawer' },
    tvTheme: {
      control: 'inline-radio',
      options: ['dark', 'light'],
      description: 'Receiver appearance shown inside TvSideMenu',
    },
    controlMode: {
      control: 'inline-radio',
      options: ['navigation', 'keypad'],
      description: 'TV input control mode',
    },
    canReturnHome: { control: 'boolean', description: 'Enable Back to Library action inside TvSideMenu' },
  },
};

export default meta;
type Story = StoryObj<CastControlsArgs>;

export const Workbench: Story = {
  render: (args) => (
    <CastControlsWorkbench
      key={`${args.menuOpen}-${args.tvTheme}-${args.controlMode}-${args.canReturnHome}`}
      {...args}
    />
  ),
};

export const Matrix: Story = {
  parameters: { controls: { disable: true } },
  render: () => (
    <PanelSizeProvider>
      <VariantMatrix
        title="Cast Sender & Receiver Controls"
        description="CastButtonRpc sender control, TvMenuButton D-pad trigger, and ReceiverStackPanel."
        columns={3}
      >
        <MatrixCell label="CastButtonRpc" meta="sender toolbar" align="center">
          <CastButtonRpc />
        </MatrixCell>
        <MatrixCell label="TvMenuButton" meta="receiver header" align="center">
          <TvMenuButton onOpen={() => {}} />
        </MatrixCell>
        <MatrixCell label="ReceiverStackPanel" meta="VisualStateSlot" align="stretch">
          <ReceiverStackPanel VisualStateSlot={MockStackSlot} />
        </MatrixCell>
      </VariantMatrix>
    </PanelSizeProvider>
  ),
};
