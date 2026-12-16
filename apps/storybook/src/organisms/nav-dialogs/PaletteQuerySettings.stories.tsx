import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { PaletteQuerySettings } from '@app/components/organisms/wql/PaletteQuerySettings';
import { PALETTE_SURFACE } from '@app/lib/queryConfigSurfaces';
import {
  clearRouteWqlConfig,
  writeRouteWqlConfig,
} from '@app/lib/routeWqlConfig';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type PalettePreset = 'system-default' | 'custom-query' | 'custom-scopes';

interface PaletteQuerySettingsWorkbenchArgs {
  preset: PalettePreset;
  maxWidth: 'sm' | 'md' | 'lg';
  showPaletteChrome: boolean;
}

function PaletteQuerySettingsWorkbenchHarness({
  preset,
  maxWidth,
  showPaletteChrome,
}: PaletteQuerySettingsWorkbenchArgs) {
  const [readyKey, setReadyKey] = useState(0);

  useEffect(() => {
    let active = true;
    const apply = async () => {
      if (preset === 'system-default') {
        await clearRouteWqlConfig(PALETTE_SURFACE.id);
      } else if (preset === 'custom-query') {
        await writeRouteWqlConfig(PALETTE_SURFACE.id, {
          defaultWql: ':note{source:journal} last 4w',
        });
      } else {
        await writeRouteWqlConfig(PALETTE_SURFACE.id, {
          defaultWql: ':note{source:notebooks}',
          typeOptions: ['journal', 'notebooks'],
        });
      }
      if (active) setReadyKey((k) => k + 1);
    };
    void apply();
    return () => {
      active = false;
      void clearRouteWqlConfig(PALETTE_SURFACE.id);
    };
  }, [preset]);

  return (
    <WorkbenchStage
      title="PaletteQuerySettings"
      description="Inline query settings embedded inside the ⌘/ command palette without spawning a nested modal."
      maxWidth={maxWidth}
      footer={
        <StateBar
          items={[
            { label: 'surface', value: PALETTE_SURFACE.id, tone: 'primary' },
            { label: 'preset', value: preset },
            { label: 'chrome', value: showPaletteChrome ? 'palette-shell' : 'bare-panel' },
          ]}
        />
      }
    >
      <div
        className={
          showPaletteChrome
            ? 'rounded-xl border border-border bg-background p-4 space-y-3'
            : undefined
        }
      >
        {showPaletteChrome && (
          <div className="flex items-center justify-between border-b border-border pb-2 text-xs text-muted-foreground">
            <span className="font-semibold text-foreground">⌘/ Command Palette · Query Settings</span>
            <code className="font-mono">{PALETTE_SURFACE.id}</code>
          </div>
        )}
        <PaletteQuerySettings key={`${preset}-${readyKey}`} />
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof PaletteQuerySettings> = {
  title: '3. Organisms/Analytics & WQL/PaletteQuerySettings',
  component: PaletteQuerySettings,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<PaletteQuerySettingsWorkbenchArgs> = {
  args: {
    preset: 'system-default',
    maxWidth: 'md',
    showPaletteChrome: true,
  },
  argTypes: {
    preset: {
      control: 'inline-radio',
      options: ['system-default', 'custom-query', 'custom-scopes'],
      description: 'Seeds stored routeWqlConfig state for the command palette surface',
    },
    maxWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg'],
      description: 'Constrains the stage width to simulate narrow palette popovers vs wide panels',
    },
    showPaletteChrome: {
      control: 'boolean',
      description: 'Wraps the settings panel in a simulated ⌘/ palette container header',
    },
  },
  render: (args) => <PaletteQuerySettingsWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="PaletteQuerySettings — Embedded Width Comparisons"
      description="Inspects how the inline palette settings adapt across compact popover and spacious desktop widths."
      columns={2}
    >
      <MatrixCell label="Compact Palette Column" meta="max-w-sm" align="stretch">
        <div className="max-w-sm rounded-lg border border-border bg-background p-3">
          <PaletteQuerySettings />
        </div>
      </MatrixCell>

      <MatrixCell label="Full Dialog Body Width" meta="w-full" align="stretch">
        <div className="rounded-lg border border-border bg-background p-4">
          <PaletteQuerySettings />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
