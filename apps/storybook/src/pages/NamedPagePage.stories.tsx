import { useMemo, type ReactNode } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, within } from 'storybook/test';
import type { DomainWorldInput } from '@bitcobblers/wod-wiki-core/testing';
import { NavProvider } from '@app/nav/NavContext';
import { buildAppNavTree } from '@app/nav/appNavTree';
import { NamedPagePage } from '@app/pages/NamedPagePage';
import { storyActions } from '../testing/storyActions';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
  type WorkbenchMaxWidth,
} from '../testing/workbench';

const namedPageWorld: DomainWorldInput = {
  notes: [
    {
      id: 'note-hero-murph',
      title: 'Murph (Hero WOD)',
      rawContent: '# Murph (Hero WOD)\n\n```time\n1 mi Run\n100 Pull-ups\n200 Push-ups\n300 Squats\n1 mi Run\n```\n',
      createdAt: 1790236800000,
      tags: ['hero', 'benchmark'],
    },
    {
      id: 'note-girl-fran',
      title: 'Fran (21-15-9)',
      rawContent: '# Fran (21-15-9)\n\n```time\n21-15-9\n  Thrusters 95lb\n  Pull-ups\n```\n',
      createdAt: 1790240000000,
      tags: ['benchmark'],
    },
  ],
  pages: [
    {
      id: 'page-benchmarks',
      slug: 'benchmarks',
      title: 'Benchmarks',
      createdAt: 1790236800000,
    },
  ],
  pageNotes: [
    {
      id: 'pn-bench-1',
      pageId: 'page-benchmarks',
      noteId: 'note-hero-murph',
      position: 0,
      createdAt: 1790236800000,
    },
    {
      id: 'pn-bench-2',
      pageId: 'page-benchmarks',
      noteId: 'note-girl-fran',
      position: 1,
      createdAt: 1790240000000,
    },
  ],
};

interface NamedPagePageWorkbenchArgs {
  slug: 'benchmarks' | 'unpopulated-page';
  frameWidth: WorkbenchMaxWidth;
  showStateBar: boolean;
}

function IsolatedNav({ children }: { children: ReactNode }) {
  const tree = useMemo(() => buildAppNavTree(() => {}, []), []);
  return <NavProvider tree={tree}>{children}</NavProvider>;
}

const meta: Meta<NamedPagePageWorkbenchArgs> = {
  title: '5. Pages/NamedPagePage',
  component: NamedPagePage,
  tags: ['autodocs'],
  parameters: {
    domainState: namedPageWorld,
    layout: 'fullscreen',
    route: '/page/benchmarks',
    routePath: '/page/:slug',
  },
};

export default meta;

export const Workbench: StoryObj<NamedPagePageWorkbenchArgs> = {
  args: {
    slug: 'benchmarks',
    frameWidth: 'lg',
    showStateBar: true,
  },
  argTypes: {
    slug: {
      control: 'inline-radio',
      options: ['benchmarks', 'unpopulated-page'],
      description: 'Named page slug passed to NamedPagePage',
    },
    frameWidth: {
      control: 'inline-radio',
      options: ['sm', 'md', 'lg', 'xl', 'full'],
      description: 'Container width of the named page stage',
    },
    showStateBar: {
      control: 'boolean',
      description: 'Show slug and state readout in the footer',
    },
  },
  render: ({ slug, frameWidth, showStateBar }) => (
    <div className="min-h-screen bg-background p-4">
      <WorkbenchStage
        title="NamedPagePage"
        description="Canonical named page listing (/page/:slug) displaying placed notes in order."
        maxWidth={frameWidth}
        padding="none"
        footer={
          showStateBar ? (
            <StateBar
              items={[
                { label: 'slug', value: slug, tone: 'primary' },
                { label: 'route', value: `/page/${slug}` },
              ]}
            />
          ) : undefined
        }
      >
        <div className="min-h-[320px] bg-background">
          <NamedPagePage slug={slug} />
        </div>
      </WorkbenchStage>
    </div>
  ),
};

export const Matrix: StoryObj = {
  parameters: {
    controls: { disable: true },
    layout: 'padded',
    domainState: namedPageWorld,
    route: '/page/benchmarks',
    routePath: '/page/:slug',
  },
  render: () => (
    <VariantMatrix
      title="NamedPagePage — Populated vs Empty Slug"
      description="Compare a populated named page listing with an empty page slug."
      columns={2}
    >
      <MatrixCell label="Populated Page" meta="slug='benchmarks' · 2 notes" align="stretch">
        <div className="rounded-md border border-border bg-background">
          <IsolatedNav>
            <NamedPagePage slug="benchmarks" />
          </IsolatedNav>
        </div>
      </MatrixCell>
      <MatrixCell label="Empty Page" meta="slug='unpopulated-page' · 0 notes" align="stretch">
        <div className="rounded-md border border-border bg-background">
          <IsolatedNav>
            <NamedPagePage slug="unpopulated-page" />
          </IsolatedNav>
        </div>
      </MatrixCell>
    </VariantMatrix>
  ),
};

export const ListsPlacedNotes: StoryObj = {
  tags: ['!dev'],
  parameters: {
    controls: { disable: true },
    domainState: namedPageWorld,
    layout: 'fullscreen',
    route: '/page/benchmarks',
    routePath: '/page/:slug',
  },
  render: () => <NamedPagePage slug="benchmarks" />,
  play: async ({ canvasElement }) => {
    await storyActions.waitForHydrated(canvasElement);
    const canvas = within(canvasElement);
    // WW-386: the shell renders a humanized title, with the raw route as a muted eyebrow.
    await expect(canvas.getByRole('heading', { name: 'Benchmarks' })).toBeVisible();
    await expect(canvas.queryByRole('heading', { name: /\/page\// })).toBeNull();
    await expect(canvas.getByText('/page/benchmarks')).toBeVisible();
    await expect(canvas.findByText('Murph (Hero WOD)')).resolves.toBeVisible();
    await expect(canvas.getByText('Fran (21-15-9)')).toBeVisible();
  },
};
