import { useEffect, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { FacetProperties } from '@app/nav/panels/FacetProperties';
import { publishStreamResults } from '@app/views/stream/streamResults';
import type { Entry } from '@app/lib/entryMapper';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type FacetTarget = 'note' | 'session' | 'effort';

interface FacetPropertiesWorkbenchArgs {
  target: FacetTarget;
  heading: string;
  hideHeading: boolean;
}

const TARGET_META: Record<FacetTarget, { route: string; defaultQuery: string }> = {
  note: { route: '/notes', defaultQuery: ':note{source:journal}' },
  session: { route: '/sessions', defaultQuery: ':session{}' },
  effort: { route: '/efforts', defaultQuery: ':effort{}' },
};

const NOTE_SAMPLE_ENTRIES: Entry[] = [
  {
    id: 'note-fran',
    kind: 'note',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-fran',
    title: 'Fran Benchmark',
    date: '2026-09-24',
    notebookId: 'notebook/journal',
    notebookIds: ['notebook/journal'],
    tags: ['benchmark', 'hero'],
  },
  {
    id: 'note-helen',
    kind: 'note',
    sourceNotebook: 'notebook/crossfit-girls',
    sourceNote: 'note-helen',
    sourceId: 'notebook:crossfit-girls/helen',
    title: 'Helen',
    date: null,
    notebookId: 'notebook/crossfit-girls',
    notebookIds: ['notebook/crossfit-girls'],
    tags: ['benchmark'],
  },
  {
    id: 'note-squat',
    kind: 'note',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-squat',
    title: 'Back Squat 5x5',
    date: '2026-09-22',
    notebookId: 'notebook/journal',
    notebookIds: ['notebook/journal'],
    tags: ['strength'],
  },
];

const SESSION_SAMPLE_ENTRIES: Entry[] = [
  {
    id: 'sess-1',
    kind: 'result',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-fran',
    title: 'Fran — 3:42',
    date: '2026-09-24',
    execution: {
      resultId: 'sess-1',
      noteId: 'note-fran',
      timestamp: 1790236800000,
      outputType: 'session',
      elapsedMs: 222_000,
    },
  },
  {
    id: 'sess-2',
    kind: 'result',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-squat',
    title: 'Back Squat 5x5',
    date: '2026-09-22',
    execution: {
      resultId: 'sess-2',
      noteId: 'note-squat',
      timestamp: 1790064000000,
      outputType: 'session',
      elapsedMs: 1_800_000,
    },
  },
];

const EFFORT_SAMPLE_ENTRIES: Entry[] = [
  {
    id: 'effort-kb-swing',
    kind: 'effort',
    sourceNotebook: 'catalog/efforts',
    sourceNote: 'kettlebell-swing',
    title: 'Kettlebell Swing',
    date: null,
    effort: {
      slug: 'kettlebell-swing',
      label: 'Kettlebell Swing',
      discipline: 'strength',
      met: 8.0,
    },
  },
  {
    id: 'effort-run',
    kind: 'effort',
    sourceNotebook: 'catalog/efforts',
    sourceNote: 'run',
    title: 'Run',
    date: null,
    effort: {
      slug: 'run',
      label: 'Run',
      discipline: 'cardio',
      met: 9.8,
    },
  },
];

function entriesForTarget(target: FacetTarget): Entry[] {
  if (target === 'session') return SESSION_SAMPLE_ENTRIES;
  if (target === 'effort') return EFFORT_SAMPLE_ENTRIES;
  return NOTE_SAMPLE_ENTRIES;
}

function FacetPropertiesWorkbenchHarness({
  target,
  heading,
  hideHeading,
}: FacetPropertiesWorkbenchArgs) {
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState(TARGET_META[target].defaultQuery);

  useEffect(() => {
    const meta = TARGET_META[target];
    setQuery(meta.defaultQuery);
    if (location.pathname !== meta.route) {
      void navigate(meta.route, { replace: true });
    }
  }, [target, navigate, location.pathname]);

  useEffect(() => {
    publishStreamResults({
      pathname: location.pathname,
      query,
      entries: entriesForTarget(target),
    });
  }, [location.pathname, query, target]);

  return (
    <WorkbenchStage
      title="FacetProperties"
      description="Guided tri-state Include / Exclude / Off WQL condition accordions driven by committed stream results."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Target', value: target, tone: 'primary' },
            { label: 'WQL', value: query },
          ]}
        />
      }
    >
      <div className="w-72 rounded-lg border border-border bg-card p-3">
        <FacetProperties
          query={query}
          onQueryChange={setQuery}
          heading={hideHeading ? null : heading}
        />
      </div>
    </WorkbenchStage>
  );
}

function MatrixFacetCell({
  route,
  initialQuery,
  heading,
}: {
  route: string;
  initialQuery: string;
  heading?: string | null;
}) {
  const [query, setQuery] = useState(initialQuery);
  return (
    <MemoryRouter initialEntries={[route]}>
      <div className="w-full space-y-2 rounded-lg border border-border bg-card p-3">
        <FacetProperties query={query} onQueryChange={setQuery} heading={heading} />
        <div className="border-t border-border/60 pt-2 font-mono text-xs text-muted-foreground">
          {query}
        </div>
      </div>
    </MemoryRouter>
  );
}

const meta: Meta<typeof FacetProperties> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/FacetProperties',
  component: FacetProperties,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<FacetPropertiesWorkbenchArgs> = {
  parameters: {
    domainState: 'populatedJournal',
    route: '/notes',
  },
  args: {
    target: 'note',
    heading: 'Filters',
    hideHeading: false,
  },
  argTypes: {
    target: {
      control: 'inline-radio',
      options: ['note', 'session', 'effort'],
      description: 'WQL find target determining available facet sections',
    },
    heading: {
      control: 'text',
      description: 'Section heading rendered above the facet accordions',
    },
    hideHeading: {
      control: 'boolean',
      description: 'Passes heading={null} for titled popovers and sheets',
    },
  },
  render: (args) => <FacetPropertiesWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="FacetProperties Query Configurations"
      description="Notes with include/exclude clauses, Sessions target facets, and headless popover presentation."
      columns={3}
    >
      <MatrixCell label="Notes Include + Exclude" meta=":note{source:journal, !tags:draft}" align="stretch">
        <MatrixFacetCell
          route="/notes"
          initialQuery=":note{source:journal, !tags:draft}"
          heading="Filters"
        />
      </MatrixCell>

      <MatrixCell label="Sessions Target" meta=":session{}" align="stretch">
        <MatrixFacetCell
          route="/sessions"
          initialQuery=":session{}"
          heading="Session Filters"
        />
      </MatrixCell>

      <MatrixCell label="Headless Popover Mode" meta="heading={null}" align="stretch">
        <MatrixFacetCell
          route="/notes"
          initialQuery=":note{text:fran}"
          heading={null}
        />
      </MatrixCell>
    </VariantMatrix>
  ),
};
