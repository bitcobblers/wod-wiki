import { useEffect, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { LoadZipPage } from '@app/pages/LoadZipPage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface LoadZipPageWorkbenchArgs {
  mode: 'intake' | 'processing';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function RouteSync({ to, children }: { to: string; children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();

  useEffect(() => {
    const current = `${location.pathname}${location.search}`;
    if (current !== to) {
      void navigate(to, { replace: true });
    }
  }, [location.pathname, location.search, navigate, to]);

  return <>{children}</>;
}

const meta: Meta<LoadZipPageWorkbenchArgs> = {
  title: '5. Pages/LoadZipPage',
  component: LoadZipPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/load',
  },
};

export default meta;

export const Workbench: StoryObj<LoadZipPageWorkbenchArgs> = {
  args: {
    mode: 'intake',
    frameWidth: 'lg',
    showStateBar: true,
  },
  argTypes: {
    mode: {
      control: 'inline-radio',
      options: ['intake', 'processing'],
      description: 'Switch between `/load` bundle intake form and `/load?zip=...` decoding progress',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl', 'full'],
      description: 'Container width of the page stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active route mode in the stage footer',
    },
  },
  render: ({ mode, frameWidth, showStateBar }) => {
    const targetRoute = mode === 'processing' ? '/load?zip=preview-bundle' : '/load';
    return (
      <RouteSync to={targetRoute}>
        <div className="min-h-screen bg-background p-4">
          <WorkbenchStage
            title="LoadZipPage"
            description="Portable bundle intake page (/load) for importing .zip, .md, .jsonl, and .csv archives."
            maxWidth={frameWidth}
            padding="none"
            footer={
              showStateBar ? (
                <StateBar
                  items={[
                    { label: 'route', value: targetRoute, tone: 'primary' },
                    { label: 'mode', value: mode },
                  ]}
                />
              ) : undefined
            }
          >
            <div className="flex min-h-[360px] bg-background">
              <LoadZipPage key={mode} />
            </div>
          </WorkbenchStage>
        </div>
      </RouteSync>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: '/load',
  },
  render: () => (
    <VariantMatrix
      title="LoadZipPage — Responsive Intake Layout"
      description="Portable bundle upload dropzone across desktop and 375px phone widths."
      columns={2}
    >
      <MatrixCell label="Desktop Intake" meta="/load · fluid" align="stretch">
        <div className="rounded-md border border-border bg-background">
          <LoadZipPage />
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /load" align="stretch">
        <div className="mx-auto w-[375px] max-w-full rounded-md border border-border bg-background">
          <LoadZipPage />
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersPortableBundleIntake: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/load',
  },
  render: () => <LoadZipPage />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.getByTestId('load-zip-intake')).toBeVisible();
    await expect(canvas.getByRole('heading', { name: 'Import Workout Bundle' })).toBeVisible();
    await expect(canvas.getByTestId('bundle-file-input')).toBeVisible();
  },
};
