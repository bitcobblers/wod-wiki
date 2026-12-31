import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { WorkoutEditorPage } from '@app/pages/WorkoutEditorPage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

const HELEN_MARKDOWN = `# Helen

Classic 3-round metabolic conditioning benchmark.

\`\`\`time
3 Rounds
  400m Run
  21 Kettlebell Swings 24kg
  12 Pull-ups
\`\`\`
`;

const FRAN_MARKDOWN = `# Fran

21-15-9 benchmark sprint.

\`\`\`time
21-15-9
  Thrusters 95lb
  Pull-ups
\`\`\`
`;

interface WorkoutEditorPageWorkbenchArgs {
  workout: 'helen' | 'fran' | 'unavailable';
  theme: 'vs' | 'dark';
  runMode: 'inline' | 'journal';
  hidePlanningCommands: boolean;
  frameWidth: WorkbenchMaxWidth;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta = {
  title: '5. Pages/WorkoutEditorPage',
  component: WorkoutEditorPage,
  tags: ['autodocs'],
  parameters: {
    domainState: 'readOnlyFeedNote',
    layout: 'fullscreen',
    route: '/notebook/crossfit-girls/helen',
    routePath: '/notebook/:slug/:item',
  },
};

export default meta;

export const Workbench: StoryObj<WorkoutEditorPageWorkbenchArgs> = {
  args: {
    workout: 'helen',
    theme: 'vs',
    runMode: 'inline',
    hidePlanningCommands: false,
    frameWidth: 'full',
  },
  argTypes: {
    workout: {
      control: 'inline-radio',
      options: ['helen', 'fran', 'unavailable'],
      description: 'Bundled workout document or unavailable fallback',
    },
    theme: {
      control: 'inline-radio',
      options: ['vs', 'dark'],
      description: 'CodeMirror editor theme token',
    },
    runMode: {
      control: 'inline-radio',
      options: ['inline', 'journal'],
      description: 'Run-button behavior override',
    },
    hidePlanningCommands: {
      control: 'boolean',
      description: 'Hide Today / Schedule commands from the WOD block action bar',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the stage frame',
    },
  },
  render: ({ workout, theme, runMode, hidePlanningCommands, frameWidth }) => {
    const mdContent =
      workout === 'helen'
        ? HELEN_MARKDOWN
        : workout === 'fran'
          ? FRAN_MARKDOWN
          : '';
    const name = workout === 'helen' ? 'Helen' : workout === 'fran' ? 'Fran' : 'Missing Benchmark';

    return (
      <div className="min-h-screen bg-background p-4">
        <WorkbenchStage
          title="WorkoutEditorPage"
          description="Read-only notebook workout surface (/notebook/:slug/:item) with source/Fork split-button bar, inline runtime, and L3 Start / Log Workout action."
          maxWidth={frameWidth}
          padding="none"
          footer={
            <StateBar
              items={[
                { label: 'workout', value: name, tone: 'primary' },
                { label: 'runMode', value: runMode },
                { label: 'hidePlanning', value: String(hidePlanningCommands) },
              ]}
            />
          }
        >
          <div className="min-h-[520px] bg-background">
            <WorkoutEditorPage
              key={`${workout}-${runMode}-${String(hidePlanningCommands)}`}
              category="crossfit-girls"
              name={name}
              mdContent={mdContent}
              theme={theme}
              runMode={runMode}
              hidePlanningCommands={hidePlanningCommands}
            />
          </div>
        </WorkbenchStage>
      </div>
    );
  },
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: 'readOnlyFeedNote',
    route: '/notebook/crossfit-girls/helen',
    routePath: '/notebook/:slug/:item',
  },
  render: () => (
    <VariantMatrix
      title="WorkoutEditorPage — Bundled Workout vs Unavailable"
      description="Compare a loaded notebook benchmark against the unavailable workout recovery state."
      columns={2}
    >
      <MatrixCell label="Bundled Benchmark" meta="Helen · inline runtime" align="stretch">
        <div className="max-h-[500px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <WorkoutEditorPage
              category="crossfit-girls"
              name="Helen"
              mdContent={HELEN_MARKDOWN}
              theme="vs"
              runMode="inline"
            />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Unavailable Fallback" meta="mdContent='' · recovery CTA" align="stretch">
        <div className="max-h-[500px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <WorkoutEditorPage
              category="crossfit-girls"
              name="Missing Benchmark"
              mdContent=""
              theme="vs"
            />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersWorkoutAndForkAction: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: 'readOnlyFeedNote',
    layout: 'fullscreen',
    route: '/notebook/crossfit-girls/helen',
    routePath: '/notebook/:slug/:item',
  },
  render: () => (
    <WorkoutEditorPage
      category="crossfit-girls"
      name="Helen"
      mdContent={HELEN_MARKDOWN}
      theme="vs"
      runMode="inline"
    />
  ),
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByRole('button', { name: /Fork to My Notes/i })).resolves.toBeVisible();
  },
};
