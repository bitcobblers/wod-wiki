import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { DomainWorldInput } from '@bitcobblers/wod-wiki-core/testing';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { TagsPage } from '@app/pages/TagsPage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

const tagsWorld: DomainWorldInput = {
  notes: [
    {
      id: 'note-tagged-fran',
      title: 'Fran (Benchmark)',
      rawContent: '# Fran (Benchmark)\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n',
      createdAt: 1790236800000,
      tags: ['benchmark', 'sprint'],
      notebookIds: ['notebook/journal'],
    },
  ],
};

interface TagsPageWorkbenchArgs {
  initialType: 'general' | 'effort' | 'equipment';
  initialTag: '' | 'benchmark' | 'sprint';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<TagsPageWorkbenchArgs> = {
  title: '5. Pages/TagsPage',
  component: TagsPage,
  tags: ['autodocs'],
  parameters: {
    domainState: tagsWorld,
    layout: 'fullscreen',
    route: '/t/general/benchmark',
    routePath: '/t/:type/:tag',
  },
};

export default meta;

export const Workbench: StoryObj<TagsPageWorkbenchArgs> = {
  args: {
    initialType: 'general',
    initialTag: 'benchmark',
    frameWidth: 'full',
    showStateBar: true,
  },
  argTypes: {
    initialType: {
      control: 'select',
      options: ['general', 'effort', 'equipment'],
      description: 'Tag category slug (`/t/:type`)',
    },
    initialTag: {
      control: 'select',
      options: ['', 'benchmark', 'sprint'],
      description: 'Specific tag slug to inspect (empty string shows category/new-tag view)',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['md', 'lg', 'xl', 'full'],
      description: 'Container width of the tag editor stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show active tag category and slug in footer StateBar',
    },
  },
  render: ({ initialType, initialTag, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="TagsPage"
        description="Tag definition, contribution bundle, and tagged-notes drill-down page (/t/:type/:tag)."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'category', value: initialType, tone: 'primary' },
                { label: 'tag', value: initialTag || '(none)' },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[520px] bg-background">
          <TagsPage
            key={`${initialType}-${initialTag}`}
            initialType={initialType}
            initialTag={initialTag || undefined}
          />
        </div>
      </WorkbenchStage>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: tagsWorld,
    route: '/t/general/benchmark',
    routePath: '/t/:type/:tag',
  },
  render: () => (
    <VariantMatrix
      title="TagsPage — Tag Detail vs Category Authoring"
      description="Compare inspecting #benchmark against opening the category/new-tag creation view."
      columns={2}
    >
      <MatrixCell label="Tag Detail (#benchmark)" meta="initialTag='benchmark'" align="stretch">
        <div className="max-h-[500px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <TagsPage initialType="general" initialTag="benchmark" />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Category / New Tag" meta="initialType='general' · no tag" align="stretch">
        <div className="max-h-[500px] overflow-auto rounded-md border border-border bg-background">
          <IsolatedNav>
            <TagsPage initialType="general" />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const RendersNewTagFormAndDetail: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: tagsWorld,
    layout: 'fullscreen',
    route: '/t/general/benchmark',
    routePath: '/t/:type/:tag',
  },
  render: () => <TagsPage initialType="general" initialTag="benchmark" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    await expect(canvas.findByRole('heading', { name: '#benchmark' })).resolves.toBeVisible();
  },
};
