import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { PlaygroundNotePage } from '@app/pages/PlaygroundNotePage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

interface PlaygroundNotePageWorkbenchArgs {
  theme: 'vs' | 'dark';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<PlaygroundNotePageWorkbenchArgs> = {
  title: '5. Pages/PlaygroundNotePage',
  component: PlaygroundNotePage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/playground',
    routePath: '/playground',
  },
};

export default meta;

export const Workbench: StoryObj<PlaygroundNotePageWorkbenchArgs> = {
  args: {
    theme: 'vs',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    theme: {
      control: 'inline-radio',
      options: ['vs', 'dark'],
      description: 'CodeMirror editor theme token',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the playground note stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show route and theme readout in the footer StateBar',
    },
  },
  render: ({ theme, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="PlaygroundNotePage"
        description="Personal scratchpad note route (/playground/:id) with CodeMirror editor, widgets, and BlockHistory."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'route', value: '/playground', tone: 'primary' },
                { label: 'editorTheme', value: theme },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[540px] bg-background">
          <PlaygroundNotePage theme={theme} />
        </div>
      </WorkbenchStage>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'populatedJournal',
    route: '/playground',
    routePath: '/playground',
  },
  render: () => (
    <VariantMatrix
      title="PlaygroundNotePage — Desktop vs Compact"
      description="Default playground scratchpad note rendered across desktop and compact phone containers."
      columns={2}
    >
      <MatrixCell label="Desktop Stage" meta="/playground · vs theme" align="stretch">
        <div className="max-h-[520px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <PlaygroundNotePage theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Compact Phone" meta="375px · /playground" align="stretch">
        <div className="mx-auto max-h-[520px] w-[375px] max-w-full overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <PlaygroundNotePage theme="vs" />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const MountsDefaultPlaygroundEditor: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'populatedJournal',
    layout: 'fullscreen',
    route: '/playground',
    routePath: '/playground',
  },
  render: () => <PlaygroundNotePage theme="vs" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    const matches = await canvas.findAllByText(/Playground/i);
    await expect(matches[0]).toBeVisible();
  },
};
