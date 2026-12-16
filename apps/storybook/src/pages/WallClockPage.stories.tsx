import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { WallClockPage } from '@app/pages/WallClockPage';
import { clearParkedRun, pendingRuntimes } from '@app/runtimeStore';
import type { ScriptBlock } from '@/components/Editor/types';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

const SAMPLE_RUN_ID = 'story-wallclock-active-1';
const MISSING_RUN_ID = 'story-wallclock-missing';

const SAMPLE_BLOCK: ScriptBlock = {
  id: 'story-block-fran',
  dialect: 'time',
  startLine: 0,
  endLine: 4,
  content: '21-15-9\n  Thrusters 95lb\n  Pull-ups',
  statements: [],
  state: 'idle',
  version: 1,
  createdAt: 1790236800000,
  widgetIds: {},
  label: 'Fran (21-15-9)',
};

interface WallClockPageWorkbenchArgs {
  mode: 'missing' | 'active';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function WallClockWorkbenchHost({
  mode,
  frameWidth,
  showStateBar,
}: WallClockPageWorkbenchArgs) {
  const location = useLocation();
  const navigate = useNavigate();
  const targetRoute = mode === 'active' ? `/run/${SAMPLE_RUN_ID}` : `/run/${MISSING_RUN_ID}`;

  useEffect(() => {
    if (mode === 'active') {
      pendingRuntimes.set(SAMPLE_RUN_ID, {
        block: SAMPLE_BLOCK,
        noteId: 'note-active-fran',
        origin: 'journal',
        sessionDate: '2026-09-24',
        returnTo: '/journal',
      });
    } else {
      pendingRuntimes.delete(SAMPLE_RUN_ID);
      clearParkedRun(SAMPLE_RUN_ID);
    }

    if (location.pathname !== targetRoute) {
      void navigate(targetRoute, { replace: true });
    }

    return () => {
      pendingRuntimes.delete(SAMPLE_RUN_ID);
      clearParkedRun(SAMPLE_RUN_ID);
    };
  }, [mode, location.pathname, navigate, targetRoute]);

  return (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="WallClockPage"
        description="Full-screen workout execution route (/run/:runtimeId) with live timer, cue drawer, and missing-runtime recovery."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'mode', value: mode, tone: mode === 'active' ? 'primary' : 'warning' },
                { label: 'route', value: targetRoute },
              ]}
            />
          ) : undefined
        }
      >
        <div className="h-[520px] overflow-hidden bg-background">
          <WallClockPage />
        </div>
      </WorkbenchStage>
    </div>
  );
}

const meta: Meta<WallClockPageWorkbenchArgs> = {
  title: '5. Pages/WallClockPage',
  component: WallClockPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'activeSession',
    layout: 'fullscreen',
    route: `/run/${MISSING_RUN_ID}`,
    routePath: '/run/:runtimeId',
  },
};

export default meta;

export const Workbench: StoryObj<WallClockPageWorkbenchArgs> = {
  args: {
    mode: 'missing',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    mode: {
      control: 'inline-radio',
      options: ['missing', 'active'],
      description: 'Inspect the missing-runtime recovery screen or a live seeded workout runtime',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the runner stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active runtime mode and route in footer StateBar',
    },
  },
  render: (args) => <WallClockWorkbenchHost {...args} />,
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'activeSession',
    route: `/run/${MISSING_RUN_ID}`,
    routePath: '/run/:runtimeId',
  },
  render: () => (
    <VariantMatrix
      title="WallClockPage — Recovery Framing"
      description="Missing-runtime recovery view across desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Recovery" meta="/run/missing · fluid" align="stretch">
        <div className="h-[420px] overflow-hidden rounded-md border border-border bg-background">
          <WallClockPage />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /run/missing" align="stretch">
        <div className="mx-auto h-[420px] w-[375px] max-w-full overflow-hidden rounded-md border border-border bg-background">
          <WallClockPage />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersMissingRuntimeRecovery: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'activeSession',
    layout: 'fullscreen',
    route: `/run/${MISSING_RUN_ID}`,
    routePath: '/run/:runtimeId',
  },
  render: () => <WallClockPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('heading', { name: 'Workout session not found' }),
    ).toBeVisible();
    await expect(canvas.getByTestId('run-notfound-go-home')).toBeVisible();
  },
};
