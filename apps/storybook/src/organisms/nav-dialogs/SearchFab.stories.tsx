import { useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { SearchFab } from '@app/nav/SearchFab';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type FabPlacement = 'inline' | 'bottom-right' | 'bottom-left';

interface SearchFabWorkbenchArgs {
  placement: FabPlacement;
  showHint: boolean;
}

function SearchFabHarness({ placement, showHint }: SearchFabWorkbenchArgs) {
  const [openCount, setOpenCount] = useState(0);

  return (
    <WorkbenchStage
      title="SearchFab"
      description="Circular 48px mobile search trigger button designed for the shared thumb dock."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Placement', value: placement, tone: 'primary' },
            { label: 'Opens', value: openCount },
          ]}
        />
      }
    >
      <div
        className={
          placement === 'inline'
            ? 'flex items-center gap-3'
            : placement === 'bottom-right'
              ? 'relative h-36 rounded-lg border border-border bg-muted/20 p-4'
              : 'relative h-36 rounded-lg border border-border bg-muted/20 p-4'
        }
      >
        {showHint && (
          <p className="text-xs text-muted-foreground">
            Tap the circular button to trigger the global search palette handler.
          </p>
        )}
        <div
          className={
            placement === 'bottom-right'
              ? 'absolute right-4 bottom-4'
              : placement === 'bottom-left'
                ? 'absolute left-4 bottom-4'
                : undefined
          }
        >
          <SearchFab onOpen={() => setOpenCount((n) => n + 1)} />
        </div>
      </div>
    </WorkbenchStage>
  );
}

const meta: Meta<typeof SearchFab> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/SearchFab',
  component: SearchFab,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<SearchFabWorkbenchArgs> = {
  args: {
    placement: 'bottom-right',
    showHint: true,
  },
  argTypes: {
    placement: {
      control: 'inline-radio',
      options: ['inline', 'bottom-right', 'bottom-left'],
      description: 'Preview container positioning inside the simulated thumb dock',
    },
    showHint: {
      control: 'boolean',
      description: 'Displays contextual helper text inside the preview surface',
    },
  },
  render: (args) => <SearchFabHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="SearchFab Placements"
      description="Resting inline control and thumb-corner dock framings."
      columns={3}
    >
      <MatrixCell label="Standalone Button" meta="48x48px circle" align="center">
        <SearchFab onOpen={() => {}} />
      </MatrixCell>

      <MatrixCell label="Bottom-Right Dock" meta="Right-handed thumb zone" align="stretch">
        <div className="relative h-28 rounded-lg border border-border bg-muted/20 p-3">
          <span className="text-xs text-muted-foreground">Viewport bottom-right</span>
          <div className="absolute right-3 bottom-3">
            <SearchFab onOpen={() => {}} />
          </div>
        </div>
      </MatrixCell>

      <MatrixCell label="Bottom-Left Dock" meta="Left-handed thumb zone" align="stretch">
        <div className="relative h-28 rounded-lg border border-border bg-muted/20 p-3">
          <span className="text-xs text-muted-foreground">Viewport bottom-left</span>
          <div className="absolute left-3 bottom-3">
            <SearchFab onOpen={() => {}} />
          </div>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};
