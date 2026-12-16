import { useEffect, useMemo } from 'react';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { Calendar, ClipboardList, FileText } from 'lucide-react';
import { createConditionsNavPanel } from '@app/nav/panels/ConditionsNavPanel';
import {
  JOURNAL_STREAM_PROFILE,
  NOTES_STREAM_PROFILE,
  SESSIONS_STREAM_PROFILE,
} from '@app/views/stream/streamProfile';
import { publishStreamResults } from '@app/views/stream/streamResults';
import type { Entry } from '@app/lib/entryMapper';
import {
  MatrixCell,
  StateBar,
  VariantMatrix,
  WorkbenchStage,
} from '../../testing/workbench';

type SurfaceOption = 'notes' | 'sessions' | 'journal';

interface ConditionsNavPanelWorkbenchArgs {
  surface: SurfaceOption;
  hideLandingRow: boolean;
  customQuery: string;
  publishRecent: boolean;
}

const NotesPanel = createConditionsNavPanel({
  landingLabel: 'All notes',
  icon: FileText,
  route: '/notes',
  profile: NOTES_STREAM_PROFILE,
  familyActive: (loc) => loc.pathname === '/notes' || loc.pathname.startsWith('/note/'),
});

const NotesCompactPanel = createConditionsNavPanel({
  landingLabel: 'All notes',
  icon: FileText,
  route: '/notes',
  profile: NOTES_STREAM_PROFILE,
  familyActive: (loc) => loc.pathname === '/notes' || loc.pathname.startsWith('/note/'),
  hideLandingRow: true,
});

const SessionsPanel = createConditionsNavPanel({
  landingLabel: 'All sessions',
  icon: ClipboardList,
  route: '/sessions',
  profile: SESSIONS_STREAM_PROFILE,
  familyActive: (loc) => loc.pathname === '/sessions' || loc.pathname.startsWith('/session/'),
});

const SessionsCompactPanel = createConditionsNavPanel({
  landingLabel: 'All sessions',
  icon: ClipboardList,
  route: '/sessions',
  profile: SESSIONS_STREAM_PROFILE,
  familyActive: (loc) => loc.pathname === '/sessions' || loc.pathname.startsWith('/session/'),
  hideLandingRow: true,
});

const JournalPanel = createConditionsNavPanel({
  landingLabel: 'My Notes',
  icon: Calendar,
  route: '/journal',
  profile: JOURNAL_STREAM_PROFILE,
  familyActive: (loc) => loc.pathname === '/journal' || loc.pathname.startsWith('/day/'),
});

const JournalCompactPanel = createConditionsNavPanel({
  landingLabel: 'My Notes',
  icon: Calendar,
  route: '/journal',
  profile: JOURNAL_STREAM_PROFILE,
  familyActive: (loc) => loc.pathname === '/journal' || loc.pathname.startsWith('/day/'),
  hideLandingRow: true,
});

const SAMPLE_ENTRIES: Entry[] = [
  {
    id: 'note-fran',
    kind: 'note',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-fran',
    title: 'Fran Benchmark',
    date: '2026-09-24',
    tags: ['benchmark', 'hero'],
  },
  {
    id: 'note-squat-day',
    kind: 'note',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-squat-day',
    title: '5x5 Back Squat Progression',
    date: '2026-09-22',
    tags: ['strength'],
  },
  {
    id: 'note-kb-conditioning',
    kind: 'note',
    sourceNotebook: 'notebook/journal',
    sourceNote: 'note-kb-conditioning',
    title: 'Kettlebell EMOM 20:00',
    date: '2026-09-20',
    tags: ['conditioning'],
  },
];

const SURFACE_DEFAULT_WQL: Record<SurfaceOption, string> = {
  notes: NOTES_STREAM_PROFILE.defaultWql,
  sessions: SESSIONS_STREAM_PROFILE.defaultWql,
  journal: JOURNAL_STREAM_PROFILE.defaultWql,
};

function ConditionsWorkbenchInner({
  surface,
  hideLandingRow,
  publishRecent,
}: {
  surface: SurfaceOption;
  hideLandingRow: boolean;
  publishRecent: boolean;
}) {
  const location = useLocation();
  const rawQ = new URLSearchParams(location.search).get('q') ?? '';
  const effectiveQuery = rawQ.trim() || SURFACE_DEFAULT_WQL[surface];

  useEffect(() => {
    publishStreamResults({
      pathname: location.pathname,
      query: effectiveQuery,
      entries: publishRecent ? SAMPLE_ENTRIES : [],
    });
  }, [location.pathname, effectiveQuery, publishRecent]);

  const PanelComponent = useMemo(() => {
    if (surface === 'sessions') return hideLandingRow ? SessionsCompactPanel : SessionsPanel;
    if (surface === 'journal') return hideLandingRow ? JournalCompactPanel : JournalPanel;
    return hideLandingRow ? NotesCompactPanel : NotesPanel;
  }, [surface, hideLandingRow]);

  return (
    <WorkbenchStage
      title="ConditionsNavPanel"
      description="Route-keyed L2 saved views, inline shortcut editor, custom query save/clear bar, and Recent links."
      maxWidth="sm"
      footer={
        <StateBar
          items={[
            { label: 'Surface', value: surface, tone: 'primary' },
            { label: 'Pathname', value: location.pathname },
            { label: 'Query', value: rawQ || 'default' },
            { label: 'Recent', value: publishRecent ? `${SAMPLE_ENTRIES.length} published` : 'hidden' },
          ]}
        />
      }
    >
      <div className="w-64 rounded-lg border border-border bg-card px-4 py-2">
        <PanelComponent currentPath={location.pathname} location={location} />
      </div>
    </WorkbenchStage>
  );
}

function ConditionsWorkbenchHarness({
  surface,
  hideLandingRow,
  customQuery,
  publishRecent,
}: ConditionsNavPanelWorkbenchArgs) {
  const basePath = surface === 'sessions' ? '/sessions' : surface === 'journal' ? '/journal' : '/notes';
  const trimmed = customQuery.trim();
  const initialUrl = trimmed ? `${basePath}?q=${encodeURIComponent(trimmed)}` : basePath;

  return (
    <MemoryRouter key={initialUrl} initialEntries={[initialUrl]}>
      <ConditionsWorkbenchInner
        surface={surface}
        hideLandingRow={hideLandingRow}
        publishRecent={publishRecent}
      />
    </MemoryRouter>
  );
}

function MatrixConditionsCell({
  initialUrl,
  panel: Panel,
}: {
  initialUrl: string;
  panel: typeof NotesPanel;
}) {
  return (
    <MemoryRouter initialEntries={[initialUrl]}>
      <MatrixConditionsInner panel={Panel} />
    </MemoryRouter>
  );
}

function MatrixConditionsInner({ panel: Panel }: { panel: typeof NotesPanel }) {
  const location = useLocation();
  return (
    <div className="w-full rounded-lg border border-border bg-card px-4 py-2">
      <Panel currentPath={location.pathname} location={location} />
    </div>
  );
}

const meta: Meta<typeof NotesPanel> = {
  title: '3. Organisms/Navigation, Streams & Dialogs/ConditionsNavPanel',
  component: NotesPanel,
  tags: ['autodocs'],
  parameters: {
    layout: 'padded',
  },
};

export default meta;

export const Workbench: StoryObj<ConditionsNavPanelWorkbenchArgs> = {
  args: {
    surface: 'notes',
    hideLandingRow: false,
    customQuery: '',
    publishRecent: true,
  },
  argTypes: {
    surface: {
      control: 'inline-radio',
      options: ['notes', 'sessions', 'journal'],
      description: 'Route profile bound to createConditionsNavPanel',
    },
    hideLandingRow: {
      control: 'boolean',
      description: 'Omits the landing row when hosted under an enclosing zone switcher',
    },
    customQuery: {
      control: 'text',
      description: 'Optional custom WQL query (e.g. :note{tags:hero}) to trigger the Custom save/clear bar',
    },
    publishRecent: {
      control: 'boolean',
      description: 'Publishes sample stream entries to display the Recent section',
    },
  },
  render: (args) => <ConditionsWorkbenchHarness {...args} />,
};

export const Matrix: StoryObj = {
  parameters: { controls: { disable: true } },
  render: () => (
    <VariantMatrix
      title="ConditionsNavPanel Surfaces"
      description="Notes landing, active custom query with save/clear actions, Sessions built-in presets, and embedded compact mode."
      columns={2}
    >
      <MatrixCell label="Notes Landing" meta="/notes" align="stretch">
        <MatrixConditionsCell initialUrl="/notes" panel={NotesPanel} />
      </MatrixCell>

      <MatrixCell label="Active Custom Query" meta="/notes?q=:note{tags:hero}" align="stretch">
        <MatrixConditionsCell
          initialUrl={`/notes?q=${encodeURIComponent(':note{tags:hero}')}`}
          panel={NotesPanel}
        />
      </MatrixCell>

      <MatrixCell label="Sessions Presets" meta="/sessions" align="stretch">
        <MatrixConditionsCell initialUrl="/sessions" panel={SessionsPanel} />
      </MatrixCell>

      <MatrixCell label="Embedded Compact" meta="hideLandingRow=true" align="stretch">
        <MatrixConditionsCell initialUrl="/notes" panel={NotesCompactPanel} />
      </MatrixCell>
    </VariantMatrix>
  ),
};
