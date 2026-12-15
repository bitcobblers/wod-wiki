/**
 * EntityPeekDrawer — unified URL-backed (`?peek=<kind>:<id>`) right-edge peek
 * shell across Notes, Streams, Calendars, Catalogs, Sessions, and Guides.
 *
 * Consolidates `EntityPeekDrawer` and `SchedulePeekDrawer` into ONE shell,
 * ONE z-index layer, and ONE Escape handler:
 *   - Supports all canonical peek kinds: `note`, `schedule`, `day`, `session`,
 *     `effort`, `equipment`, `tag`, `notebook`, `guide`, plus `unrecognized`
 *     quick-define in the editor.
 *   - Uses semantic `role="dialog"` + `aria-modal="true"` with focus move,
 *     focus trap, and focus restoration whenever overlaying (`<xl` / `overlay`),
 *     and non-blocking `role="complementary"` when docked side-by-side (`xl+`).
 *   - Uses strictly semantic DESIGN.md tokens (`--success`, `--primary`,
 *     `--warning`, `--destructive`, `--card`, `--border`) and reduced-motion
 *     guards (`motion-reduce:transition-none`).
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useInRouterContext, useLocation, useNavigate } from 'react-router-dom';
import { v7 as uuidv7 } from 'uuid';
import {
  Activity,
  ArrowUpRight,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Dumbbell,
  FileText,
  Filter,
  GitFork,
  Hash,
  HelpCircle,
  Layers,
  Link2,
  Play,
  Plus,
  Save,
  SkipForward,
  Sparkles,
  Trash2,
  Trophy,
  Wrench,
  X,
} from 'lucide-react';
import {
  formatDurationMMSS,
  KNOWN_SECTION_WIDGETS,
  parseDocumentSections,
  resolveSplitEffortLabel,
  type EventRecord,
  type Note,
  type ScheduleItem,
  type ScheduleStatus,
  type ScopedPropertyOverride,
  type Session,
  type Tag,
} from '@bitcobblers/wod-wiki-core';
import {
  forkNoteToUserNotebook,
  listScopedPropertyOverrides,
  notebookSlugFromId,
  toNotebookId,
  type JournalDayOverlay,
} from '@bitcobblers/wod-wiki-engine';
import {
  EFFORT_DISCIPLINES,
  effortToDocument,
  equipmentToDocument,
  slugifyRefLabel,
  tagRecordToDocument,
  type EffortDiscipline,
  type IEffort,
  type IEquipment,
} from '@bitcobblers/wod-wiki-lang';
import { selectSplitSegmentEvents, WQL_TYPED_TAG_KEYS } from '@bitcobblers/wod-wiki-wql';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { WodBlockCard } from '@/components/molecules/WodBlockCard';
import { registerRenderedPeekState } from '@/agent/surfaceBridges';
import { useStickyBoundaryOffset } from '@/panels/page-shells';
import { commitReferenceNote } from '@/repositories/referenceNotes';
import { getAppEffortRegistry, hydrateAppEffortRegistry } from '@/services/effortRegistry';
import { getAppEquipmentRegistry, hydrateAppEquipmentRegistry } from '@/services/equipmentRegistry';
import { notebookService } from '@/services/NotebookService';
import { storageService } from '@/services/storage';
import { resolveTagCategoryNames } from '@/services/storage/StorageService';
import { refreshTagIndex } from '@/services/tags/tagCatalogue';
import { noteRefToPath, parseNoteId } from '@/lib/noteIdentity';
import { TEST_IDS } from '@/lib/testIds';
import { cn } from '@/lib/utils';
import type { BlockEffort } from '@/types/storage';
import type { Notebook } from '@/types/notebook';
import { useIsMobile } from '../../hooks/useIsMobile';
import { MobileDetentSheet } from './MobileDetentSheet';
import { useOptionalEffortRegistry } from '../../contexts/EffortRegistryContext';
import { useOptionalEquipmentRegistry } from '../../contexts/EquipmentRegistryContext';
import { entryOpenHref } from '../../lib/entryActions';
import type { Entry } from '../../lib/entryMapper';
import { startEntryRun } from '../../lib/entryRun';
import { calendarNotebookKey, notebookAccent, parseDayKey } from '../../lib/calendarModel';
import {
  dayPath,
  effortPath,
  equipmentPath,
  notebookPath,
  notePath,
  pagePath,
  ROUTE_PATTERNS,
  sessionDetailPath,
  tagPath,
} from '../../lib/routes';
import { useOptionalNav } from '../../nav/NavContext';
import type { EntityPeekTarget } from '../../nav/navTypes';
import { serializePeekTarget } from '../../nav/peekUrl';
import { notifyReferenceCatalogChanged } from '../../pages/shared/useLiveNoteFacets';
import {
  journalSchedule,
  notifyScheduleChanged,
  subscribeSchedule,
} from '../../services/journalSchedule';

export type { EntityPeekTarget } from '../../nav/navTypes';

export interface EntityPeekScheduleCallbacks {
  dayEntries?: readonly Entry[];
  onRunEntry?: (entry: Entry) => void;
  onPlanForDate?: (dateKey: string) => void;
  onSelectEntry?: (entry: Entry) => void;
  onMutated?: () => void;
}

export interface EntityPeekDrawerProps {
  target: EntityPeekTarget | null;
  onClose: () => void;
  layout?: 'docked-right' | 'overlay' | 'slot';
  onCreatedReference?: () => void;
  /** Optional schedule/day callbacks (used by SchedulePeekDrawer compatibility wrapper). */
  scheduleCallbacks?: EntityPeekScheduleCallbacks;
  /** Optional testid overrides (used by SchedulePeekDrawer compatibility wrapper). */
  testIdOverride?: string;
  closeTestIdOverride?: string;
  backdropTestIdOverride?: string;
}

type CreatableKind = 'effort' | 'equipment' | 'tag';

const MAX_PREVIEW_NOTES = 5;
const MAX_PREVIEW_SPLITS = 5;
const TYPED_WQL_KEYS = new Set<string>(WQL_TYPED_TAG_KEYS);

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Forks a canonical Note into an editable user copy in `notebook/journal` and
 * repoints ONLY this `ScheduleItem` to the fork so all other scheduled dates
 * on the canonical Note remain untouched.
 */
export async function forkScheduleItemForDay(params: {
  scheduleItemId: string;
  sourceNoteId: string;
  date: string;
  fallbackTitle?: string;
}): Promise<Note> {
  const sourceNote = await storageService.getNote(params.sourceNoteId).catch(() => undefined);
  const baseTitle = (sourceNote?.title || params.fallbackTitle || 'Workout').trim();
  const forkTitle = params.date ? `${baseTitle} (${params.date})` : `${baseTitle} (Copy)`;

  const forked = await forkNoteToUserNotebook(
    storageService.storage,
    params.sourceNoteId,
    'notebook/journal',
    { title: forkTitle },
  );

  await storageService.storage.transaction(['schedule_items'], 'readwrite', async (tx) => {
    const current = await tx.readonly('schedule_items').get(params.scheduleItemId);
    if (!current) return;
    const updated: ScheduleItem = {
      ...current,
      noteId: forked.id,
      fallbackTitle: forked.title,
      sourceNotebookId: forked.notebookId ?? 'notebook/journal',
      updatedAt: Date.now(),
    };
    delete updated.blockId;
    await tx.readwrite('schedule_items').put(updated);
  });

  notifyScheduleChanged();
  return forked;
}

type ScheduleUpdatePatch = Parameters<typeof journalSchedule.updateItem>[1] & {
  blockId?: string | null;
  notes?: string | null;
};

function updateScheduleWithBlock(id: string, patch: ScheduleUpdatePatch): Promise<ScheduleItem> {
  return (
    journalSchedule.updateItem as (itemId: string, update: ScheduleUpdatePatch) => Promise<ScheduleItem>
  )(id, patch);
}

interface WodBlockOption {
  id: string;
  label: string;
}

function extractWodBlockOptions(note: Note | undefined): WodBlockOption[] {
  if (!note?.blocks) return [];
  const wodBlocks = Object.values(note.blocks)
    .filter((block) => block.kind === 'wod')
    .sort((a, b) => a.from - b.from);

  return wodBlocks.map((block, index) => {
    const slice = note.rawContent.slice(block.from, block.to);
    const lines = slice
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith('```'));
    const snippet = lines[0]
      ? lines[0].length > 36
        ? `${lines[0].slice(0, 35)}…`
        : lines[0]
      : `Workout block ${index + 1}`;
    return {
      id: block.id,
      label: `Block ${index + 1}: ${snippet}`,
    };
  });
}

function formatDayHeading(dateKey: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey)) return dateKey;
  const date = parseDayKey(dateKey);
  if (Number.isNaN(date.getTime())) return dateKey;
  return date.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

function formatWqlValue(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '""';
  if (/^[a-zA-Z0-9_.-]+$/.test(trimmed)) return trimmed;
  return `"${trimmed.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

function buildNotesFilterPath(key: string, value: string): string {
  const wql = `:note{${key}:${formatWqlValue(value)}}`;
  return `${ROUTE_PATTERNS.notes}?q=${encodeURIComponent(wql)}`;
}

function resolveNoteHref(noteId: string): string {
  const ref = parseNoteId(noteId);
  if (ref.kind === 'workout' && !ref.category) return notePath(noteId);
  return noteRefToPath(ref);
}

function titleCaseTerm(raw: string): string {
  const cleaned = raw.trim().replace(/^#+/, '');
  if (!cleaned) return '';
  if (/[A-Z]/.test(cleaned)) return cleaned;
  return cleaned
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function extractNotePreview(rawContent: string): { wodBlock: string | null; excerpt: string | null } {
  if (!rawContent || !rawContent.trim()) {
    return { wodBlock: null, excerpt: null };
  }
  let wodBlock: string | null = null;
  let excerpt: string | null = null;

  try {
    const sections = parseDocumentSections(rawContent, { registeredWidgets: KNOWN_SECTION_WIDGETS });
    for (const section of sections) {
      if (!wodBlock && section.scriptBlock?.content?.trim()) {
        wodBlock = section.scriptBlock.content.trim().split('\n').slice(0, 8).join('\n');
      } else if (!wodBlock && section.type === 'code') {
        const firstLine = section.rawContent.split(/\r?\n/, 1)[0]?.trim() ?? '';
        if (/^`{3,}(?:time|log|wod|whiteboard)(?::[\w-]+)?\s*$/i.test(firstLine) && section.displayContent.trim()) {
          wodBlock = section.displayContent.trim().split('\n').slice(0, 8).join('\n');
        }
      }
      if (!excerpt && section.type === 'markdown') {
        const cleaned = section.displayContent
          .replace(/^#{1,6}\s+.*$/gm, '')
          .replace(/\s+/g, ' ')
          .trim();
        if (cleaned) {
          excerpt = cleaned.length > 220 ? `${cleaned.slice(0, 217)}…` : cleaned;
        }
      }
    }
  } catch {
    // Fall back to plain strip below
  }

  if (!excerpt && !wodBlock) {
    const stripped = rawContent
      .replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')
      .replace(/^#{1,6}\s+.*$/gm, '')
      .replace(/\s+/g, ' ')
      .trim();
    if (stripped) {
      excerpt = stripped.length > 220 ? `${stripped.slice(0, 217)}…` : stripped;
    }
  }

  return { wodBlock, excerpt };
}

interface GuideQuickReference {
  title: string;
  subtitle: string;
  href: string;
  sections: ReadonlyArray<{
    heading: string;
    code?: string;
    description?: string;
  }>;
}

function builtInGuideReference(slug: string): GuideQuickReference | null {
  const normalized = slug.toLowerCase().replace(/^\/?(?:page\/)?/, '');
  if (normalized === 'syntax' || normalized === 'guide-syntax' || normalized === 'whiteboard') {
    return {
      title: 'Whiteboard Script Quick Reference',
      subtitle: 'Executable ```wod and ```time blocks',
      href: pagePath('guide-syntax'),
      sections: [
        {
          heading: 'Timed Intervals & AMRAP',
          code: '20:00 AMRAP\n  5 Pull-up\n  10 Push-up\n  15 Air Squat',
        },
        {
          heading: 'Rounds, Sets & Loads',
          code: '5x5 Back Squat @100kg\n(21-15-9)\n  Thruster @43kg\n  Pull-up',
        },
        {
          heading: 'EMOM & Rest Blocks',
          code: '10x1:00 EMOM\n  3 Power Clean @70kg\n  :20 Rest',
        },
      ],
    };
  }
  if (normalized === 'wql' || normalized === 'guide-wql' || normalized === 'queries') {
    return {
      title: 'WQL Quick Reference',
      subtitle: 'Find and aggregate queries across your vault',
      href: pagePath('guide-wql'),
      sections: [
        {
          heading: 'Find Notes & Workouts',
          code: ':note{effort:back-squat, tags:strength}\n:note{source:journal} last 4w',
        },
        {
          heading: 'Find Sessions & Splits',
          code: ':session{} last 8w by {week}\n:segment{effort:thruster}',
        },
        {
          heading: 'Aggregate Metrics',
          code: 'sum:totalVolume{effort:back-squat} by {week} in kg\ncount:session{} last 16w by {week}',
        },
      ],
    };
  }
  return null;
}

function useMediaQueryMatch(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  );
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(query);
    setMatches(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setMatches(event.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, [query]);
  return matches;
}

interface RelatedNoteItem {
  id: string;
  title: string;
  href: string;
  createdAt?: number;
}

interface LoadedEffortData {
  kind: 'effort';
  slug: string;
  effort: IEffort | null;
  overrides: ScopedPropertyOverride[];
  notes: RelatedNoteItem[];
  totalNotes: number;
}

interface LoadedEquipmentData {
  kind: 'equipment';
  slug: string;
  equipment: IEquipment | null;
  notes: RelatedNoteItem[];
  totalNotes: number;
}

interface LoadedTagData {
  kind: 'tag';
  label: string;
  category: string;
  tag: Tag | null;
  notes: RelatedNoteItem[];
  totalNotes: number;
}

interface LoadedNoteData {
  kind: 'note';
  noteId: string;
  note: Note | null;
  tags: string[];
  wodBlock: string | null;
  excerpt: string | null;
  schedules: ScheduleItem[];
  sessions: Session[];
}

interface LoadedNotebookData {
  kind: 'notebook';
  slug: string;
  notebook: Notebook | null;
  notes: RelatedNoteItem[];
  totalNotes: number;
}

interface LoadedDayData {
  kind: 'day';
  date: string;
  overlay: JournalDayOverlay | null;
}

interface LoadedScheduleData {
  kind: 'schedule';
  resolvedEntry: Entry | null;
  title: string;
  date?: string;
  noteId?: string;
  status?: string;
  notes?: string;
}

interface SessionSplitSummary {
  id: string;
  label: string;
  durationMs?: number;
  reps?: number;
}

interface LoadedSessionData {
  kind: 'session';
  sessionId: string;
  session: Session | null;
  note: Note | null;
  rpe?: number;
  prCount: number;
  highlights: string[];
  splits: SessionSplitSummary[];
  totalSplits: number;
}

interface LoadedGuideData {
  kind: 'guide';
  slug: string;
  builtIn: GuideQuickReference | null;
  note: Note | null;
  wodBlock: string | null;
  excerpt: string | null;
  href: string;
}

interface LoadedUnrecognizedData {
  kind: 'unrecognized';
  term: string;
}

type LoadedPeekData =
  | LoadedEffortData
  | LoadedEquipmentData
  | LoadedTagData
  | LoadedNoteData
  | LoadedNotebookData
  | LoadedDayData
  | LoadedScheduleData
  | LoadedSessionData
  | LoadedGuideData
  | LoadedUnrecognizedData;

const SafeLink: React.FC<{
  to: string;
  replace?: boolean;
  className?: string;
  onClick?: () => void;
  testId?: string;
  title?: string;
  children: React.ReactNode;
}> = ({ to, replace, className, onClick, testId, title, children }) => {
  const inRouter = useInRouterContext();
  if (inRouter) {
    return (
      <Link
        to={to}
        replace={replace}
        onClick={onClick}
        data-testid={testId}
        title={title}
        className={className}
      >
        {children}
      </Link>
    );
  }
  return (
    <a
      href={to}
      onClick={(e) => {
        if (onClick) {
          e.preventDefault();
          onClick();
        }
      }}
      data-testid={testId}
      title={title}
      className={className}
    >
      {children}
    </a>
  );
};

interface QuickCreateResult {
  kind: CreatableKind;
  slug: string;
  label: string;
  href: string;
}

const UnrecognizedQuickCreateForm: React.FC<{
  term: string;
  onCreated: (result: QuickCreateResult) => void;
}> = ({ term, onCreated }) => {
  const effortCtx = useOptionalEffortRegistry();
  const equipmentCtx = useOptionalEquipmentRegistry();
  const initialIsTag = term.trim().startsWith('#');
  const cleanInitial = term.trim().replace(/^#+/, '');

  const [kind, setKind] = useState<CreatableKind>(initialIsTag ? 'tag' : 'effort');
  const [label, setLabel] = useState<string>(() =>
    initialIsTag ? slugifyRefLabel(cleanInitial) || cleanInitial : titleCaseTerm(cleanInitial),
  );
  const [slug, setSlug] = useState<string>(() => slugifyRefLabel(cleanInitial));
  const [slugTouched, setSlugTouched] = useState(false);
  const [discipline, setDiscipline] = useState<string>('');
  const [metValue, setMetValue] = useState<string>('5.0');
  const [tagCategory, setTagCategory] = useState<string>('general');
  const [categories, setCategories] = useState<string[]>(() => resolveTagCategoryNames());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const isTag = term.trim().startsWith('#');
    const clean = term.trim().replace(/^#+/, '');
    const nextKind: CreatableKind = isTag ? 'tag' : 'effort';
    setKind(nextKind);
    setLabel(isTag ? slugifyRefLabel(clean) || clean : titleCaseTerm(clean));
    setSlug(slugifyRefLabel(clean));
    setSlugTouched(false);
    setDiscipline('');
    setMetValue('5.0');
    setTagCategory('general');
    setError(null);
    setSaving(false);

    let cancelled = false;
    storageService
      .getAllTagTypes()
      .then((rows) => {
        if (cancelled) return;
        setCategories(resolveTagCategoryNames(rows));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [term]);

  const handleKindChange = (nextKind: CreatableKind) => {
    setKind(nextKind);
    setError(null);
    if (!slugTouched) {
      const nextLabel =
        nextKind === 'tag'
          ? slugifyRefLabel(label || cleanInitial) || cleanInitial
          : titleCaseTerm(label || cleanInitial);
      setLabel(nextLabel);
      setSlug(slugifyRefLabel(nextLabel));
    }
  };

  const handleLabelChange = (nextLabel: string) => {
    setLabel(nextLabel);
    if (!slugTouched) {
      setSlug(slugifyRefLabel(nextLabel));
    }
  };

  const handleSubmit = async (event: React.SyntheticEvent) => {
    event.preventDefault();
    const cleanSlug = slug.trim().toLowerCase();
    const cleanLabel = label.trim() || cleanSlug;
    if (!cleanSlug || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(cleanSlug)) {
      setError('Slug must use lowercase letters, numbers, and hyphens (e.g. "ring-dip").');
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const rawAlias = term.trim().replace(/^#+/, '');
      const aliases =
        rawAlias &&
        rawAlias.toLowerCase() !== cleanLabel.toLowerCase() &&
        rawAlias.toLowerCase() !== cleanSlug
          ? [rawAlias]
          : [];

      if (kind === 'effort') {
        const parsedMet = Number.parseFloat(metValue);
        const met = Number.isFinite(parsedMet) && parsedMet > 0 ? parsedMet : 5.0;
        const now = new Date().toISOString();
        const rawContent = effortToDocument({
          id: `effort-user-${uuidv7()}`,
          slug: cleanSlug,
          label: cleanLabel,
          aliases,
          baseAttributes: {
            met,
            ...(discipline ? { discipline: discipline as EffortDiscipline } : {}),
          },
          registrySource: 'user',
          createdAt: now,
          updatedAt: now,
        });
        await commitReferenceNote({
          kind: 'effort',
          slug: cleanSlug,
          rawContent,
          title: cleanLabel,
          expectedSourceRevision: 0,
        });
        await (effortCtx ? effortCtx.refresh() : hydrateAppEffortRegistry(getAppEffortRegistry()));
        notifyReferenceCatalogChanged();
        onCreated({
          kind: 'effort',
          slug: cleanSlug,
          label: cleanLabel,
          href: effortPath(cleanSlug),
        });
      } else if (kind === 'equipment') {
        const rawContent = equipmentToDocument({
          id: `equipment-user-${uuidv7()}`,
          slug: cleanSlug,
          label: cleanLabel,
          aliases,
          registrySource: 'user',
        });
        await commitReferenceNote({
          kind: 'equipment',
          slug: cleanSlug,
          rawContent,
          title: cleanLabel,
          expectedSourceRevision: 0,
        });
        await (equipmentCtx
          ? equipmentCtx.refresh()
          : hydrateAppEquipmentRegistry(getAppEquipmentRegistry()));
        notifyReferenceCatalogChanged();
        onCreated({
          kind: 'equipment',
          slug: cleanSlug,
          label: cleanLabel,
          href: equipmentPath(cleanSlug),
        });
      } else {
        const category = tagCategory.trim() || 'general';
        const tagDoc = tagRecordToDocument({
          id: `tag-user-${uuidv7()}`,
          label: cleanSlug,
          type: category === 'general' ? undefined : category,
          contributions: [],
          createdAt: Date.now(),
        });
        await commitReferenceNote({
          kind: 'tag',
          slug: cleanSlug,
          category: category === 'general' ? 'tag' : category,
          rawContent: tagDoc,
          title: cleanSlug,
          expectedSourceRevision: 0,
        });
        await refreshTagIndex();
        notifyReferenceCatalogChanged();
        onCreated({
          kind: 'tag',
          slug: cleanSlug,
          label: `#${cleanSlug}`,
          href: tagPath(category, cleanSlug),
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save to catalog.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      data-testid={TEST_IDS.ENTITY_PEEK_CREATE_FORM}
      className="space-y-3"
    >
      <p className="text-xs leading-relaxed text-muted-foreground">
        Unmapped phrase in your note. Save it into your catalog without leaving the editor.
      </p>

      <div className="space-y-1.5">
        <span className="block text-xs font-semibold text-foreground">Save into catalog</span>
        <div
          role="group"
          aria-label="Catalog kind"
          data-testid={TEST_IDS.ENTITY_PEEK_CREATE_KIND}
          className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/50 p-1"
        >
          {(['effort', 'equipment', 'tag'] as const).map((option) => {
            const active = kind === option;
            return (
              <button
                key={option}
                type="button"
                aria-pressed={active}
                onClick={() => handleKindChange(option)}
                className={cn(
                  'rounded-md px-2 py-1.5 max-lg:min-h-11 text-xs font-semibold capitalize transition-colors motion-reduce:transition-none cursor-pointer',
                  active
                    ? 'bg-background text-foreground shadow-xs'
                    : 'text-muted-foreground hover:text-foreground',
                )}
              >
                {option}
              </button>
            );
          })}
        </div>
      </div>

      <div className="space-y-1">
        <label htmlFor="entity-peek-create-label" className="block text-xs font-medium text-foreground">
          {kind === 'tag' ? 'Tag name' : 'Display label'}
        </label>
        <input
          id="entity-peek-create-label"
          type="text"
          value={label}
          onChange={(e) => handleLabelChange(e.target.value)}
          disabled={saving}
          data-testid={TEST_IDS.ENTITY_PEEK_CREATE_LABEL}
          placeholder={kind === 'tag' ? 'ring-work' : 'Ring Dip'}
          className="h-9 max-lg:min-h-11 w-full rounded-md border border-field-border bg-background px-2.5 text-xs text-foreground placeholder:text-field-placeholder focus-visible:outline-2 focus-visible:outline-ring"
        />
      </div>

      <div className="space-y-1">
        <label htmlFor="entity-peek-create-slug" className="block text-xs font-medium text-foreground">
          Canonical slug
        </label>
        <input
          id="entity-peek-create-slug"
          type="text"
          value={slug}
          onChange={(e) => {
            setSlugTouched(true);
            setSlug(e.target.value);
          }}
          disabled={saving}
          data-testid={TEST_IDS.ENTITY_PEEK_CREATE_SLUG}
          placeholder="ring-dip"
          className="h-9 max-lg:min-h-11 w-full rounded-md border border-field-border bg-background px-2.5 font-mono text-xs text-foreground placeholder:text-field-placeholder focus-visible:outline-2 focus-visible:outline-ring"
        />
      </div>

      {kind === 'effort' && (
        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label htmlFor="entity-peek-create-discipline" className="block text-xs font-medium text-foreground">
              Discipline
            </label>
            <select
              id="entity-peek-create-discipline"
              value={discipline}
              onChange={(e) => setDiscipline(e.target.value)}
              disabled={saving}
              className="h-9 max-lg:min-h-11 w-full rounded-md border border-field-border bg-background px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            >
              <option value="">Default</option>
              {EFFORT_DISCIPLINES.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <label htmlFor="entity-peek-create-met" className="block text-xs font-medium text-foreground">
              MET
            </label>
            <input
              id="entity-peek-create-met"
              type="number"
              step="0.5"
              min="1"
              max="25"
              value={metValue}
              onChange={(e) => setMetValue(e.target.value)}
              disabled={saving}
              className="h-9 max-lg:min-h-11 w-full rounded-md border border-field-border bg-background px-2.5 font-mono text-xs tabular-nums text-foreground focus-visible:outline-2 focus-visible:outline-ring"
            />
          </div>
        </div>
      )}

      {kind === 'tag' && (
        <div className="space-y-1">
          <label htmlFor="entity-peek-create-category" className="block text-xs font-medium text-foreground">
            Category
          </label>
          <select
            id="entity-peek-create-category"
            value={tagCategory}
            onChange={(e) => setTagCategory(e.target.value)}
            disabled={saving}
            data-testid={TEST_IDS.ENTITY_PEEK_CREATE_CATEGORY}
            className="h-9 max-lg:min-h-11 w-full rounded-md border border-field-border bg-background px-2 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </div>
      )}

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-2.5 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      )}

      <button
        type="submit"
        disabled={saving}
        data-testid={TEST_IDS.ENTITY_PEEK_CREATE_SUBMIT}
        className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-primary px-3 py-2 max-lg:min-h-11 text-xs font-semibold text-primary-foreground transition-opacity motion-reduce:transition-none hover:opacity-90 disabled:opacity-50 cursor-pointer"
      >
        <Sparkles className="size-3.5" aria-hidden="true" />
        <span>{saving ? 'Saving to Catalog…' : 'Save to Catalog'}</span>
      </button>
    </form>
  );
};

function ScheduleEntryEditorBody({
  entry,
  onClose,
  onNavigateAway,
  onRunEntry,
  onMutated,
  onPeekSession,
}: {
  entry: Entry;
  onClose: () => void;
  onNavigateAway: () => void;
  onRunEntry?: (entry: Entry) => void;
  onMutated?: () => void;
  onPeekSession?: (sessionId: string) => void;
}) {
  const inRouter = useInRouterContext();
  const navigate = useOptionalRouterNavigate(inRouter);

  const [targetDate, setTargetDate] = useState(entry.date ?? '');
  const [dayCue, setDayCue] = useState(entry.scheduleNotes ?? '');
  const [savedDayCue, setSavedDayCue] = useState(entry.scheduleNotes ?? '');
  const [cueSavedNotice, setCueSavedNotice] = useState(false);
  const [wodBlocks, setWodBlocks] = useState<WodBlockOption[]>([]);
  const [selectedBlockId, setSelectedBlockId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nearbyPlans, setNearbyPlans] = useState<ScheduleItem[]>([]);
  const [statusOverride, setStatusOverride] = useState<ScheduleStatus | undefined>(entry.scheduleStatus);

  const entryId = entry.id;
  const entryDate = entry.date;
  const entryScheduleItemId = entry.scheduleItemId;
  const entryScheduleNotes = entry.scheduleNotes;
  const entryAdHocSessionId = entry.adHocSessionId;

  useEffect(() => {
    const initialNotes = entryScheduleNotes ?? '';
    setTargetDate(entryDate ?? '');
    setDayCue(initialNotes);
    setSavedDayCue(initialNotes);
    setCueSavedNotice(false);
    setWodBlocks([]);
    setSelectedBlockId('');
    setError(null);
    setNearbyPlans([]);
    setStatusOverride(entry.scheduleStatus);

    if (!entryId) return;
    let cancelled = false;

    if (entryAdHocSessionId) {
      storageService
        .getSessionById(entryAdHocSessionId)
        .then((sess) => (sess ? journalSchedule.findNearbyMatches(sess, 2) : []))
        .then((matches) => {
          if (!cancelled) setNearbyPlans(matches);
        })
        .catch(() => {});
    }

    if (entryScheduleItemId) {
      Promise.all([
        storageService.getNote(entryId).catch(() => undefined),
        storageService.storage.readonly('schedule_items').get(entryScheduleItemId).catch(() => undefined),
      ])
        .then(([note, liveItem]) => {
          if (cancelled) return;
          const options = extractWodBlockOptions(note);
          setWodBlocks(options);
          setSelectedBlockId(liveItem?.blockId ?? '');
          if (liveItem?.status) {
            setStatusOverride(liveItem.status);
          }
          if (liveItem && liveItem.notes !== undefined && !initialNotes) {
            setDayCue(liveItem.notes);
            setSavedDayCue(liveItem.notes);
          }
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [entryId, entryDate, entryScheduleItemId, entryScheduleNotes, entryAdHocSessionId, entry.scheduleStatus]);

  const nbKey = calendarNotebookKey(entry);
  const accent = notebookAccent(nbKey);
  const hasScheduleItem = Boolean(entry.scheduleItemId);
  const paired = entry.pairedSessions?.[0];
  const effectiveStatus = statusOverride ?? entry.scheduleStatus;
  const statusLabel =
    effectiveStatus === 'completed' || (entry.pairedSessions?.length ?? 0) > 0
      ? 'Completed'
      : effectiveStatus === 'skipped'
        ? 'Skipped'
        : entry.overlayKind === 'logged'
          ? 'Ad-hoc Logged'
          : 'Planned';
  const cueDirty = dayCue.trim() !== savedDayCue.trim();

  const handleSaveDayCue = async () => {
    if (!entry.scheduleItemId) return;
    setBusy(true);
    setError(null);
    setCueSavedNotice(false);
    try {
      const trimmed = dayCue.trim();
      await journalSchedule.updateItem(entry.scheduleItemId, { notes: trimmed });
      setSavedDayCue(trimmed);
      setDayCue(trimmed);
      setCueSavedNotice(true);
      onMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save day cue.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectBlock = async (nextBlockId: string) => {
    if (!entry.scheduleItemId) return;
    setSelectedBlockId(nextBlockId);
    setBusy(true);
    setError(null);
    try {
      await updateScheduleWithBlock(entry.scheduleItemId, {
        blockId: nextBlockId || null,
      });
      onMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update target block.');
    } finally {
      setBusy(false);
    }
  };

  const handleForkForDay = async () => {
    if (!entry.scheduleItemId) return;
    setBusy(true);
    setError(null);
    try {
      const forked = await forkScheduleItemForDay({
        scheduleItemId: entry.scheduleItemId,
        sourceNoteId: entry.id,
        date: entry.date ?? targetDate,
        fallbackTitle: entry.title,
      });
      onMutated?.();
      onNavigateAway();
      navigate?.(`${notePath(forked.id)}?edit=1`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not fork copy for this day.');
    } finally {
      setBusy(false);
    }
  };

  const handleReschedule = async () => {
    if (!entry.scheduleItemId || !targetDate.trim()) return;
    setBusy(true);
    setError(null);
    try {
      await journalSchedule.updateItem(entry.scheduleItemId, { date: targetDate.trim() });
      onMutated?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not move schedule item.');
    } finally {
      setBusy(false);
    }
  };

  const handleSetStatus = async (status: ScheduleStatus) => {
    if (!entry.scheduleItemId) return;
    setBusy(true);
    setError(null);
    try {
      await journalSchedule.updateItem(entry.scheduleItemId, { status });
      setStatusOverride(status);
      onMutated?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update status.');
    } finally {
      setBusy(false);
    }
  };

  const handleRemove = async () => {
    if (!entry.scheduleItemId) return;
    setBusy(true);
    setError(null);
    try {
      await journalSchedule.removeItem(entry.scheduleItemId);
      onMutated?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove from schedule.');
    } finally {
      setBusy(false);
    }
  };

  const handleLinkNearby = async (plan: ScheduleItem) => {
    if (!entry.adHocSessionId) return;
    setBusy(true);
    setError(null);
    try {
      await journalSchedule.attributeSession({
        sessionId: entry.adHocSessionId,
        sessionDate: plan.date,
        scheduleItemId: plan.id,
      });
      onMutated?.();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not link session to plan.');
    } finally {
      setBusy(false);
    }
  };

  const handleRun = async () => {
    if (onRunEntry) {
      onRunEntry(entry);
      onNavigateAway();
      return;
    }
    if (!navigate) return;
    setBusy(true);
    setError(null);
    try {
      onNavigateAway();
      await startEntryRun(entry, (to) => navigate(to));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not start workout.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-3">
        <span className={`inline-block h-2.5 w-1 rounded-full ${accent.bar}`} aria-hidden="true" />
        <span className={`rounded px-1.5 py-0.5 text-xs font-semibold capitalize ${accent.chip}`}>
          {nbKey === 'journal' && entry.notebookIds?.length === 0 ? 'Unfiled' : nbKey}
        </span>
        <span className="rounded border border-border px-1.5 py-0.5 text-xs font-medium text-muted-foreground">
          {statusLabel}
        </span>
        {entry.scheduleSlot && (
          <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium text-foreground">
            {entry.scheduleSlot}
          </span>
        )}
        {entry.date && (
          <span className="ml-auto inline-flex items-center gap-1 font-mono text-xs tabular-nums text-muted-foreground">
            <Calendar className="size-3.5" aria-hidden="true" />
            <span>{entry.date}</span>
          </span>
        )}
      </div>

      {error && (
        <p
          role="alert"
          className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
        >
          {error}
        </p>
      )}

      {hasScheduleItem ? (
        <div className="space-y-1.5 rounded-md border border-border/60 bg-muted/20 p-3">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="peek-day-cue"
              className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
            >
              Day Cue
            </label>
            {cueSavedNotice && !cueDirty && (
              <span className="text-xs font-semibold text-success">Saved</span>
            )}
          </div>
          <textarea
            id="peek-day-cue"
            rows={2}
            value={dayCue}
            onChange={(e) => {
              setDayCue(e.target.value);
              if (cueSavedNotice) setCueSavedNotice(false);
            }}
            disabled={busy}
            placeholder="Add a day-specific cue (canonical Note stays unchanged)…"
            data-testid={TEST_IDS.SCHEDULE_PEEK_DAY_CUE_INPUT}
            className="w-full rounded-md border border-field-border bg-background px-2.5 py-2 text-xs text-foreground placeholder:text-field-placeholder focus-visible:outline-2 focus-visible:outline-ring max-lg:min-h-11"
          />
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">Applies only to this date.</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || !cueDirty}
              onClick={() => void handleSaveDayCue()}
              data-testid={TEST_IDS.SCHEDULE_PEEK_DAY_CUE_SAVE}
              className="h-8 gap-1.5 px-2.5 text-xs max-lg:min-h-11"
            >
              <Save className="size-3.5" aria-hidden="true" />
              <span>Save cue</span>
            </Button>
          </div>
        </div>
      ) : (
        entry.scheduleNotes && (
          <div className="rounded-md border border-border/60 bg-muted/30 px-3 py-2 text-xs text-foreground">
            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Day Cue
            </div>
            <p className="mt-0.5 whitespace-pre-wrap">{entry.scheduleNotes}</p>
          </div>
        )
      )}

      {hasScheduleItem && wodBlocks.length >= 2 && (
        <div className="space-y-1.5 rounded-md border border-border/60 bg-muted/20 p-3">
          <label
            htmlFor="peek-block-select"
            className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            <Layers className="size-3.5" aria-hidden="true" />
            <span>Target workout block</span>
          </label>
          <select
            id="peek-block-select"
            value={selectedBlockId}
            onChange={(e) => void handleSelectBlock(e.target.value)}
            disabled={busy}
            data-testid={TEST_IDS.SCHEDULE_PEEK_BLOCK_SELECT}
            className="h-9 max-lg:min-h-11 w-full rounded-md border border-field-border bg-background px-2.5 text-xs text-foreground focus-visible:outline-2 focus-visible:outline-ring"
          >
            <option value="">Whole note (all {wodBlocks.length} blocks)</option>
            {wodBlocks.map((block) => (
              <option key={block.id} value={block.id}>
                {block.label}
              </option>
            ))}
          </select>
        </div>
      )}

      {paired && (
        <div className="rounded-md border border-success/30 bg-success/10 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-success">
            <CheckCircle2 className="size-3.5" aria-hidden="true" />
            <span>Logged Session</span>
            {typeof paired.duration === 'number' && paired.duration > 0 && (
              <span className="ml-auto font-mono tabular-nums">
                {formatDurationMMSS(paired.duration)}
              </span>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            {onPeekSession && (
              <button
                type="button"
                onClick={() => onPeekSession(paired.sessionId)}
                className="inline-flex items-center gap-1 font-medium text-success underline underline-offset-2 cursor-pointer"
              >
                <span>Peek session</span>
              </button>
            )}
            <SafeLink
              to={sessionDetailPath(paired.sessionId)}
              onClick={onNavigateAway}
              className="inline-flex items-center gap-1 font-medium text-success underline underline-offset-2"
            >
              <span>Open session results</span>
              <ArrowUpRight className="size-3" aria-hidden="true" />
            </SafeLink>
          </div>
        </div>
      )}

      {entry.adHocSessionId && (
        <div className="space-y-2 rounded-md border border-primary/30 bg-primary/10 p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-primary">
            <Clock className="size-3.5" aria-hidden="true" />
            <span>Unlinked Session Log</span>
            {entry.noteSourceRevision && (
              <span className="ml-auto font-mono text-xs tabular-nums">v{entry.noteSourceRevision}</span>
            )}
          </div>
          <SafeLink
            to={sessionDetailPath(entry.adHocSessionId)}
            onClick={onNavigateAway}
            className="inline-flex items-center gap-1 font-medium text-primary underline underline-offset-2"
          >
            <span>Inspect session &amp; attribute</span>
            <ArrowUpRight className="size-3" aria-hidden="true" />
          </SafeLink>
          {nearbyPlans.length > 0 && (
            <div className="space-y-1 border-t border-primary/20 pt-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Match nearby plan (±2d)
              </div>
              {nearbyPlans.map((plan) => (
                <Button
                  key={plan.id}
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void handleLinkNearby(plan)}
                  className="h-8 max-lg:min-h-11 w-full justify-start gap-1.5 text-xs"
                >
                  <Link2 className="size-3" aria-hidden="true" />
                  <span>
                    Pair with {plan.date}
                    {plan.slot ? ` (${plan.slot})` : ''}
                  </span>
                </Button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {(onRunEntry || (entry.wodBlock && navigate)) && (
          <Button
            type="button"
            onClick={() => void handleRun()}
            disabled={busy}
            className="w-full justify-start gap-2 max-lg:min-h-11"
          >
            <Play className="size-3.5" aria-hidden="true" />
            <span>Run workout now</span>
          </Button>
        )}
        <div className="flex gap-2">
          <SafeLink
            to={entryOpenHref(entry)}
            onClick={onNavigateAway}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted max-lg:min-h-11"
          >
            <span>Open note</span>
            <ArrowUpRight className="size-3.5" aria-hidden="true" />
          </SafeLink>
          {entry.date && (
            <SafeLink
              to={dayPath(entry.date)}
              onClick={onNavigateAway}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-md border border-border bg-card px-3 py-2 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted max-lg:min-h-11"
            >
              <span>Open day</span>
              <ArrowUpRight className="size-3.5" aria-hidden="true" />
            </SafeLink>
          )}
        </div>
        {hasScheduleItem && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void handleForkForDay()}
            data-testid={TEST_IDS.SCHEDULE_PEEK_FORK_BTN}
            className="w-full justify-start gap-2 text-xs max-lg:min-h-11"
          >
            <GitFork className="size-3.5" aria-hidden="true" />
            <span>Fork copy for this day</span>
          </Button>
        )}
      </div>

      {hasScheduleItem && (
        <div className="space-y-3 border-t border-border/60 pt-3">
          <div className="space-y-1.5">
            <label
              htmlFor="peek-reschedule-date"
              className="text-xs font-semibold text-muted-foreground"
            >
              Move to date
            </label>
            <div className="flex gap-1.5">
              <input
                id="peek-reschedule-date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                disabled={busy}
                className="h-9 max-lg:min-h-11 flex-1 rounded-md border border-field-border bg-background px-2.5 text-xs text-foreground"
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy || !targetDate || targetDate === entry.date}
                onClick={() => void handleReschedule()}
                className="max-lg:min-h-11"
              >
                Move
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {effectiveStatus !== 'skipped' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleSetStatus('skipped')}
                className="gap-1.5 text-xs max-lg:min-h-11"
              >
                <SkipForward className="size-3.5" aria-hidden="true" />
                <span>Mark skipped</span>
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => void handleSetStatus('planned')}
                className="gap-1.5 text-xs max-lg:min-h-11"
              >
                <Calendar className="size-3.5" aria-hidden="true" />
                <span>Restore to planned</span>
              </Button>
            )}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => void handleRemove()}
              className="gap-1.5 border-destructive/40 text-xs text-destructive hover:bg-destructive/10 max-lg:min-h-11"
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              <span>Unschedule</span>
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Unscheduling removes only this calendar slot — the canonical Note stays intact.
          </p>
        </div>
      )}
    </div>
  );
}

function useOptionalRouterNavigate(inRouter: boolean): ((to: string) => void) | null {
  if (!inRouter) return null;
  // eslint-disable-next-line react-hooks/rules-of-hooks -- inRouter is invariant per mount tree
  const navigate = useNavigate();
  return (to: string) => {
    void navigate(to);
  };
}

function useOptionalRouterPathname(inRouter: boolean): string {
  if (!inRouter) return '';
  // eslint-disable-next-line react-hooks/rules-of-hooks -- inRouter is invariant per mount tree
  return useLocation().pathname;
}

function extractSessionTelemetry(events: readonly EventRecord[]): {
  rpe?: number;
  prCount: number;
  highlights: string[];
  splits: SessionSplitSummary[];
  totalSplits: number;
} {
  let rpe: number | undefined;
  let prCount = 0;
  let totalReps = 0;
  const highlights: string[] = [];

  for (const event of events) {
    if (event.outputType === 'pr') prCount += 1;
    for (const rawMetric of event.metrics ?? []) {
      const metric = rawMetric as {
        type?: unknown;
        value?: unknown;
        image?: unknown;
        metadata?: Record<string, unknown>;
      };
      const mType = String(metric.type ?? '').toLowerCase();
      const meta = metric.metadata ?? {};
      const canonicalKey = typeof meta.canonicalKey === 'string' ? meta.canonicalKey.toLowerCase() : '';
      if ((mType === 'rpe' || canonicalKey === 'rpe') && typeof metric.value === 'number' && Number.isFinite(metric.value)) {
        rpe = metric.value;
      }
      if (meta.isPr === true || meta.pr === true || canonicalKey === 'prcount') {
        if (canonicalKey === 'prcount' && typeof metric.value === 'number') {
          prCount = Math.max(prCount, metric.value);
        } else if (meta.isPr === true || meta.pr === true) {
          prCount += 1;
          if (typeof metric.image === 'string' && metric.image.trim()) {
            highlights.push(`PR: ${metric.image.trim()}`);
          }
        }
      }
      if (mType === 'rep' && typeof metric.value === 'number' && Number.isFinite(metric.value) && event.grain !== 'summary') {
        totalReps += metric.value;
      }
    }
  }

  if (totalReps > 0) {
    highlights.push(`${totalReps.toLocaleString()} total reps`);
  }

  const splitEvents = selectSplitSegmentEvents([...events]);
  const splits: SessionSplitSummary[] = splitEvents.slice(0, MAX_PREVIEW_SPLITS).map((ev, index) => {
    const elapsedMetric = ev.metrics?.find((m) => String(m.type).toLowerCase() === 'time' || String(m.type).toLowerCase() === 'duration');
    const repMetric = ev.metrics?.find((m) => String(m.type).toLowerCase() === 'rep');
    const spanMs =
      ev.timeSpan && typeof ev.timeSpan.ended === 'number'
        ? Math.max(0, ev.timeSpan.ended - ev.timeSpan.started)
        : typeof elapsedMetric?.value === 'number'
          ? elapsedMetric.value
          : undefined;
    const fallbackLabel =
      ev.outputType && ev.outputType !== 'segment'
        ? titleCaseTerm(ev.outputType)
        : `Split ${index + 1}`;
    const label = resolveSplitEffortLabel({
      metrics: ev.metrics,
      effortSlug: ev.effortSlug,
      fallback: fallbackLabel,
    });
    return {
      id: ev.id,
      label,
      durationMs: spanMs,
      reps: typeof repMetric?.value === 'number' ? repMetric.value : undefined,
    };
  });

  return {
    rpe,
    prCount,
    highlights: [...new Set(highlights)].slice(0, 4),
    splits,
    totalSplits: splitEvents.length,
  };
}

export const EntityPeekDrawer: React.FC<EntityPeekDrawerProps> = ({
  target,
  onClose,
  layout = 'docked-right',
  onCreatedReference,
  scheduleCallbacks,
  testIdOverride,
  closeTestIdOverride,
  backdropTestIdOverride,
}) => {
  const inRouter = useInRouterContext();
  const pathname = useOptionalRouterPathname(inRouter);
  const nav = useOptionalNav();
  const isMobile = useIsMobile();
  const stickyTop = useStickyBoundaryOffset(65);
  const isBelowXl = useMediaQueryMatch('(max-width: 1279px)');
  const isCoarsePointer = useMediaQueryMatch('(pointer: coarse)');
  const isOverlayMode = layout === 'overlay' || isBelowXl;

  const drawerRef = useRef<HTMLElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousActiveRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<LoadedPeekData | null>(null);
  const [createdResult, setCreatedResult] = useState<QuickCreateResult | null>(null);
  const [scheduleTick, setScheduleTick] = useState(0);

  // Close handler for Links inside the drawer: clears peek silently so <Link>
  // navigates cleanly with a single history entry instead of racing navigate(-1).
  const handleNavigateAway = useCallback(() => {
    if (inRouter) {
      nav?.closePeekSilent?.();
    }
    onClose();
  }, [inRouter, nav, onClose]);

  // Publish live rendered peek state to the zero-dependency WebMCP bridge seam.
  useEffect(() => {
    return registerRenderedPeekState(target, onClose);
  }, [target, onClose]);

  // Subscribe to schedule updates while Day or Schedule peek is open.
  useEffect(() => {
    if (!target || (target.kind !== 'day' && target.kind !== 'schedule')) return;
    return subscribeSchedule(() => setScheduleTick((t) => t + 1));
  }, [target]);

  // Focus management: capture opener on open, move focus inside when overlaying,
  // trap Tab within the dialog when overlaying, and restore focus on close.
  // On mobile (<lg), MobileDetentSheet manages focus and Escape.
  useEffect(() => {
    if (isMobile) return;
    const isOpen = Boolean(target);
    if (isOpen && !wasOpenRef.current) {
      previousActiveRef.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      if (isOverlayMode) {
        queueMicrotask(() => {
          const targetEl = closeButtonRef.current ?? drawerRef.current;
          targetEl?.focus?.();
        });
      }
    } else if (!isOpen && wasOpenRef.current) {
      const prev = previousActiveRef.current;
      previousActiveRef.current = null;
      if (prev && prev.isConnected) {
        queueMicrotask(() => {
          prev.focus?.();
        });
      }
    }
    wasOpenRef.current = isOpen;
  }, [target, isOverlayMode, isMobile]);

  // Single Escape handler + focus trap on desktop (MobileDetentSheet handles Escape on mobile).
  useEffect(() => {
    if (!target || isMobile) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === 'Tab' && isOverlayMode && drawerRef.current) {
        const focusables = Array.from(
          drawerRef.current.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
        ).filter((el) => el.offsetParent !== null || el === document.activeElement);
        if (focusables.length === 0) {
          event.preventDefault();
          drawerRef.current.focus();
          return;
        }
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;
        const active = document.activeElement as HTMLElement | null;
        if (event.shiftKey) {
          if (!active || active === first || !drawerRef.current.contains(active)) {
            event.preventDefault();
            last.focus();
          }
        } else if (!active || active === last || !drawerRef.current.contains(active)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [target, isMobile, onClose, isOverlayMode]);

  const targetKey = useMemo(() => {
    if (!target) return '';
    const base = serializePeekTarget(target) ?? target.kind;
    if (target.kind === 'schedule') {
      const entryId =
        target.entry && typeof target.entry === 'object'
          ? String((target.entry as Record<string, unknown>).scheduleItemId ?? (target.entry as Record<string, unknown>).id ?? '')
          : '';
      return `${base}:${entryId}:${scheduleTick}`;
    }
    if (target.kind === 'day') {
      return `${base}:${scheduleTick}`;
    }
    return base;
  }, [target, scheduleTick]);

  useEffect(() => {
    setCreatedResult(null);
    if (!target) {
      setData(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);

    const load = async (): Promise<LoadedPeekData> => {
      switch (target.kind) {
        case 'effort': {
          const registry = getAppEffortRegistry();
          let effort: IEffort | null = registry.isInitialized()
            ? (registry.resolve(target.slug) ?? registry.resolveByAlias(target.slug))
            : null;
          if (!effort) {
            const allEfforts = await storageService.getAllEfforts().catch(() => [] as IEffort[]);
            const lower = target.slug.toLowerCase();
            effort =
              allEfforts.find(
                (e) =>
                  e.slug.toLowerCase() === lower ||
                  e.label.toLowerCase() === lower ||
                  e.aliases.some((a) => a.toLowerCase() === lower),
              ) ?? null;
          }
          if (!effort) {
            effort = (await storageService.getEffort(target.slug).catch(() => undefined)) ?? null;
          }
          const canonicalSlug = effort?.slug ?? target.slug;
          const [usageRows, overrides] = await Promise.all([
            (storageService
              .getAllFromIndex('block_efforts', 'by-effort', canonicalSlug)
              .catch(() => []) as Promise<BlockEffort[]>),
            listScopedPropertyOverrides(storageService.storage, {
              kind: 'effort',
              slug: canonicalSlug,
            }).catch(() => [] as ScopedPropertyOverride[]),
          ]);
          const excludeIds = new Set<string>(
            [effort?.ownerNoteId, `effort/${canonicalSlug}`].filter((x): x is string => Boolean(x)),
          );
          const uniqueIds = [...new Set(usageRows.map((r) => r.noteId).filter((id) => !excludeIds.has(id)))];
          const fetchedNotes = uniqueIds.length > 0
            ? await storageService.getNotesByIds(uniqueIds).catch(() => [] as Note[])
            : [];
          const noteById = new Map(fetchedNotes.map((n) => [n.id, n]));
          const allItems: RelatedNoteItem[] = uniqueIds
            .map((id) => {
              const n = noteById.get(id);
              return {
                id,
                title: n?.title || id,
                href: resolveNoteHref(id),
                createdAt: n?.createdAt ?? 0,
              };
            })
            .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));

          return {
            kind: 'effort',
            slug: canonicalSlug,
            effort,
            overrides,
            notes: allItems.slice(0, MAX_PREVIEW_NOTES),
            totalNotes: allItems.length,
          };
        }

        case 'equipment': {
          const registry = getAppEquipmentRegistry();
          let equipment: IEquipment | null = registry.isInitialized()
            ? (registry.resolve(target.slug) ?? registry.resolveByAlias(target.slug))
            : null;
          if (!equipment) {
            const allEquipment = await storageService.getAllEquipment().catch(() => [] as IEquipment[]);
            const lower = target.slug.toLowerCase();
            equipment =
              allEquipment.find(
                (eq) =>
                  eq.slug.toLowerCase() === lower ||
                  eq.label.toLowerCase() === lower ||
                  eq.aliases.some((a) => a.toLowerCase() === lower),
              ) ?? null;
          }
          if (!equipment) {
            equipment = (await storageService.getEquipment(target.slug).catch(() => undefined)) ?? null;
          }
          const canonicalSlug = equipment?.slug ?? target.slug;
          const usage = await storageService.getEquipmentUsage(canonicalSlug).catch(() => []);
          const excludeIds = new Set<string>(
            [equipment?.ownerNoteId, `equipment/${canonicalSlug}`].filter((x): x is string => Boolean(x)),
          );
          const filtered = usage.filter((row) => !excludeIds.has(row.noteId));
          const allItems: RelatedNoteItem[] = filtered.map((row) => ({
            id: row.noteId,
            title: row.title || row.noteId,
            href: resolveNoteHref(row.noteId),
          }));

          return {
            kind: 'equipment',
            slug: canonicalSlug,
            equipment,
            notes: allItems.slice(0, MAX_PREVIEW_NOTES),
            totalNotes: allItems.length,
          };
        }

        case 'tag': {
          const cleanLabel = target.label.trim().replace(/^#+/, '');
          const lower = cleanLabel.toLowerCase();
          const allTags = await storageService.getAllTags().catch(() => [] as Tag[]);
          const matchingTags = allTags.filter((t) => t.label.trim().toLowerCase() === lower);
          const tag = matchingTags.find((t) => t.label === cleanLabel) ?? matchingTags[0] ?? null;
          const resolvedLabel = tag?.label ?? cleanLabel;
          const category = tag?.type || target.tagType || 'general';

          const labelsToQuery = new Set<string>([cleanLabel, resolvedLabel]);
          for (const matched of matchingTags) {
            if (matched.label) labelsToQuery.add(matched.label);
          }

          const noteIdLists = await Promise.all(
            [...labelsToQuery].map((label) =>
              storageService.getNoteIdsForTag(label).catch(() => [] as string[]),
            ),
          );
          const uniqueNoteIds = [...new Set(noteIdLists.flat())];
          const linkedNotes =
            uniqueNoteIds.length > 0
              ? await storageService.getNotesByIds(uniqueNoteIds).catch(() => [] as Note[])
              : [];

          const allItems: RelatedNoteItem[] = linkedNotes
            .filter((n) => !n.id.startsWith('t/'))
            .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))
            .map((n) => ({
              id: n.id,
              title: n.title || n.id,
              href: resolveNoteHref(n.id),
              createdAt: n.createdAt,
            }));

          return {
            kind: 'tag',
            label: resolvedLabel,
            category,
            tag,
            notes: allItems.slice(0, MAX_PREVIEW_NOTES),
            totalNotes: allItems.length,
          };
        }

        case 'unrecognized':
          return {
            kind: 'unrecognized',
            term: target.term,
          };

        case 'note': {
          const [note, noteTags, schedules, sessions] = await Promise.all([
            storageService.getNote(target.noteId).catch(() => undefined),
            storageService.getTagsForNote(target.noteId).catch(() => [] as Tag[]),
            journalSchedule.listForNote(target.noteId).catch(() => [] as ScheduleItem[]),
            storageService.getSessionsForNote(target.noteId).catch(() => [] as Session[]),
          ]);
          const mergedTags = new Set<string>();
          for (const t of noteTags) {
            if (t.label && !t.label.startsWith('notebook:') && !t.label.startsWith('notebook/')) {
              mergedTags.add(t.label);
            }
          }
          for (const t of note?.tags ?? []) {
            if (t && !t.startsWith('notebook:') && !t.startsWith('notebook/')) {
              mergedTags.add(t);
            }
          }
          const preview = extractNotePreview(note?.rawContent ?? '');
          return {
            kind: 'note',
            noteId: target.noteId,
            note: note ?? null,
            tags: [...mergedTags],
            wodBlock: preview.wodBlock,
            excerpt: preview.excerpt,
            schedules,
            sessions,
          };
        }

        case 'notebook': {
          const [allNotebooks, memberNotes] = await Promise.all([
            notebookService.getAllNotebooks().catch(() => [] as Notebook[]),
            notebookService.listNotes(target.slug).catch(() => [] as Note[]),
          ]);
          const targetNotebookId = toNotebookId(target.slug);
          const notebook =
            allNotebooks.find(
              (nb) =>
                nb.slug.toLowerCase() === target.slug.toLowerCase() ||
                nb.notebookId === targetNotebookId,
            ) ?? null;
          const sorted = [...memberNotes].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
          const allItems: RelatedNoteItem[] = sorted.map((n) => ({
            id: n.id,
            title: n.title || n.id,
            href: resolveNoteHref(n.id),
            createdAt: n.createdAt,
          }));
          return {
            kind: 'notebook',
            slug: notebook?.slug ?? target.slug,
            notebook,
            notes: allItems.slice(0, MAX_PREVIEW_NOTES),
            totalNotes: allItems.length,
          };
        }

        case 'day': {
          const overlay = await journalSchedule.getDayOverlay(target.date).catch(() => null);
          return {
            kind: 'day',
            date: target.date,
            overlay,
          };
        }

        case 'schedule': {
          if (target.entry && typeof target.entry === 'object') {
            const entryObj = target.entry as Entry;
            const record = target.entry as Record<string, unknown>;
            const looksLikeEntry = typeof record.id === 'string' && typeof record.kind === 'string';
            return {
              kind: 'schedule',
              resolvedEntry: looksLikeEntry ? entryObj : null,
              title: typeof record.title === 'string' && record.title.trim() ? record.title : 'Scheduled Workout',
              date: typeof record.date === 'string' ? record.date : undefined,
              noteId:
                typeof record.noteId === 'string'
                  ? record.noteId
                  : typeof record.id === 'string'
                    ? record.id
                    : undefined,
              status:
                typeof record.scheduleStatus === 'string'
                  ? record.scheduleStatus
                  : typeof record.status === 'string'
                    ? record.status
                    : undefined,
              notes:
                typeof record.scheduleNotes === 'string'
                  ? record.scheduleNotes
                  : typeof record.notes === 'string'
                    ? record.notes
                    : undefined,
            };
          }

          // Hydrate deep-linked `?peek=schedule:<id>` directly from IndexedDB!
          const sid = target.scheduleId?.trim();
          if (sid?.startsWith('adhoc:')) {
            const sessionId = sid.slice('adhoc:'.length);
            const sess = await storageService.getSessionById(sessionId).catch(() => undefined);
            const note = sess ? await storageService.getNote(sess.noteId).catch(() => undefined) : undefined;
            if (sess) {
              const synthesized: Entry = {
                id: sess.noteId,
                kind: 'note',
                sourceNotebook: 'journal',
                sourceNote: sess.noteId,
                title: note?.title || 'Ad-hoc Workout',
                date: sess.sessionDate ?? null,
                overlayKind: 'logged',
                adHocSessionId: sess.id,
                noteSourceRevision: sess.noteSourceRevision,
              };
              return {
                kind: 'schedule',
                resolvedEntry: synthesized,
                title: synthesized.title,
                date: sess.sessionDate,
                noteId: sess.noteId,
                status: 'logged',
              };
            }
          } else if (sid) {
            const item = await storageService.storage
              .readonly('schedule_items')
              .get(sid)
              .catch(() => undefined);
            if (item) {
              const [note, overlay] = await Promise.all([
                storageService.getNote(item.noteId).catch(() => undefined),
                journalSchedule.getDayOverlay(item.date).catch(() => null),
              ]);
              const matchedPlanned = overlay?.planned.find((p) => p.item.id === item.id);
              const pairedSessions = matchedPlanned?.pairedSessions.map((s) => ({
                sessionId: s.id,
                duration: s.duration,
                completed: s.completed,
                startTime: s.startTime,
              }));
              const nbSlug = item.sourceNotebookId
                ? notebookSlugFromId(item.sourceNotebookId)
                : 'journal';
              const synthesized: Entry = {
                id: item.noteId,
                kind: 'note',
                sourceNotebook: nbSlug,
                sourceNote: item.noteId,
                title: note?.title || item.fallbackTitle || 'Scheduled Workout',
                date: item.date,
                overlayKind: 'planned',
                scheduleItemId: item.id,
                scheduleSlot: item.slot,
                scheduleStatus: item.status,
                scheduleNotes: item.notes,
                pairedSessions,
              };
              return {
                kind: 'schedule',
                resolvedEntry: synthesized,
                title: synthesized.title,
                date: item.date,
                noteId: item.noteId,
                status: item.status,
                notes: item.notes,
              };
            }
          }

          return {
            kind: 'schedule',
            resolvedEntry: null,
            title: 'Scheduled Workout',
          };
        }

        case 'session': {
          const [session, events] = await Promise.all([
            storageService.getSessionById(target.sessionId).catch(() => undefined),
            storageService.getEventsByResult(target.sessionId).catch(() => [] as EventRecord[]),
          ]);
          const note = session
            ? ((await storageService.getNote(session.noteId).catch(() => undefined)) ?? null)
            : null;
          const telemetry = extractSessionTelemetry(events);
          return {
            kind: 'session',
            sessionId: target.sessionId,
            session: session ?? null,
            note,
            rpe: telemetry.rpe,
            prCount: telemetry.prCount,
            highlights: telemetry.highlights,
            splits: telemetry.splits,
            totalSplits: telemetry.totalSplits,
          };
        }

        case 'guide': {
          const builtIn = builtInGuideReference(target.slug);
          let note: Note | null = null;
          if (!builtIn) {
            const cleanSlug = target.slug.toLowerCase().replace(/^\/?(?:page\/)?/, '');
            const matchesGuideSlug = (candidate: Note): boolean => {
              const slugField = (candidate as Note & { slug?: string }).slug;
              return (
                slugField?.toLowerCase() === cleanSlug ||
                candidate.id.toLowerCase() === cleanSlug ||
                candidate.id.toLowerCase() === `guides/${cleanSlug}`
              );
            };

            const page = await storageService.getPageBySlug(cleanSlug).catch(() => undefined);
            if (page) {
              const pageLinks = await storageService.getPageNotes(page.id).catch(() => []);
              const pageNoteIds = [...new Set(pageLinks.map((link) => link.noteId))];
              if (pageNoteIds.length > 0) {
                const pageNotes = await storageService.getNotesByIds(pageNoteIds).catch(() => [] as Note[]);
                note = pageNotes.find(matchesGuideSlug) ?? pageNotes[0] ?? null;
              }
            }

            if (!note) {
              const directIds = [
                ...new Set([cleanSlug, `guides/${cleanSlug}`, `page/${cleanSlug}`, target.slug].filter(Boolean)),
              ];
              const directNotes = await storageService.getNotesByIds(directIds).catch(() => [] as Note[]);
              note = directNotes.find(matchesGuideSlug) ?? directNotes[0] ?? null;
            }

            if (!note) {
              const canvasNotes = await storageService.getNotesBySeedChunk('canvas').catch(() => [] as Note[]);
              note = canvasNotes.find(matchesGuideSlug) ?? null;
            }
          }
          const preview = extractNotePreview(note?.rawContent ?? '');
          const noteSlug = note ? (note as Note & { slug?: string }).slug : undefined;
          const href =
            builtIn?.href ??
            (noteSlug ? pagePath(noteSlug) : pagePath(target.slug.replace(/^\/?(?:page\/)?/, '')));
          return {
            kind: 'guide',
            slug: target.slug,
            builtIn,
            note,
            wodBlock: preview.wodBlock,
            excerpt: preview.excerpt,
            href,
          };
        }
      }
    };

    void load()
      .then((loaded) => {
        if (!cancelled) {
          setData(loaded);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- targetKey captures full target identity
  }, [targetKey]);

  if (!target) return null;

  // Derive header + footer metadata immediately so the drawer renders cleanly even while async reads settle.
  let kindBadge = 'Entity Peek';
  let headingTitle = '';
  let slugSubtitle: string | null = null;
  let fullPageHref: string | null = null;
  let fullPageLabel = 'Open full page →';
  let filterNotesHref: string | null = null;
  let KindIcon: React.ComponentType<{ className?: string }> = FileText;

  switch (target.kind) {
    case 'effort': {
      const eff = data?.kind === 'effort' ? data.effort : null;
      const effSlug = data?.kind === 'effort' ? data.slug : target.slug;
      const discipline = eff?.baseAttributes?.discipline;
      kindBadge = discipline ? `Effort · ${discipline}` : 'Effort';
      headingTitle = eff?.label || target.label || effSlug;
      slugSubtitle = effSlug;
      fullPageHref = effortPath(effSlug);
      filterNotesHref = buildNotesFilterPath('effort', effSlug);
      KindIcon = Dumbbell;
      break;
    }
    case 'equipment': {
      const eq = data?.kind === 'equipment' ? data.equipment : null;
      const eqSlug = data?.kind === 'equipment' ? data.slug : target.slug;
      kindBadge = 'Equipment';
      headingTitle = eq?.label || target.label || eqSlug;
      slugSubtitle = eqSlug;
      fullPageHref = equipmentPath(eqSlug);
      filterNotesHref = buildNotesFilterPath('equipment', eqSlug);
      KindIcon = Wrench;
      break;
    }
    case 'tag': {
      const tagLabel = (data?.kind === 'tag' ? data.label : target.label).replace(/^#+/, '');
      const category = data?.kind === 'tag' ? data.category : (target.tagType || 'general');
      const lowerCat = category.toLowerCase();
      const filterKey =
        TYPED_WQL_KEYS.has(lowerCat) && lowerCat !== 'effort' && lowerCat !== 'equipment'
          ? lowerCat
          : 'tags';
      kindBadge = `Tag · ${category}`;
      headingTitle = `#${tagLabel}`;
      fullPageHref = tagPath(category, tagLabel);
      filterNotesHref = buildNotesFilterPath(filterKey, tagLabel);
      KindIcon = Hash;
      break;
    }
    case 'unrecognized': {
      const cleanTerm = target.term.trim().replace(/^#+/, '');
      kindBadge = 'Unrecognized Term · Quick Define';
      headingTitle = target.term;
      fullPageHref = createdResult?.href ?? null;
      filterNotesHref = buildNotesFilterPath('text', cleanTerm);
      KindIcon = HelpCircle;
      break;
    }
    case 'note': {
      const note = data?.kind === 'note' ? data.note : null;
      kindBadge = note?.type === 'journal' ? 'Note · Journal' : 'Note';
      headingTitle = note?.title || target.title || target.noteId;
      fullPageHref = target.href ?? resolveNoteHref(target.noteId);
      filterNotesHref = buildNotesFilterPath('text', headingTitle);
      KindIcon = FileText;
      break;
    }
    case 'notebook': {
      const nb = data?.kind === 'notebook' ? data.notebook : null;
      const nbSlug = data?.kind === 'notebook' ? data.slug : target.slug;
      kindBadge = 'Notebook';
      headingTitle = nb?.name || target.title || nbSlug;
      slugSubtitle = nbSlug;
      fullPageHref = notebookPath(nbSlug);
      filterNotesHref = buildNotesFilterPath('notebook', nbSlug);
      KindIcon = BookOpen;
      break;
    }
    case 'day': {
      kindBadge = 'Day Summary';
      headingTitle = formatDayHeading(target.date);
      slugSubtitle = target.date;
      fullPageHref = dayPath(target.date);
      fullPageLabel = 'Open day →';
      filterNotesHref = null;
      KindIcon = Calendar;
      break;
    }
    case 'schedule': {
      const sched = data?.kind === 'schedule' ? data : null;
      kindBadge = 'Schedule Entry';
      headingTitle =
        sched?.title ??
        (target.entry && typeof target.entry === 'object' && typeof (target.entry as Record<string, unknown>).title === 'string'
          ? String((target.entry as Record<string, unknown>).title)
          : 'Scheduled Workout');
      fullPageHref = sched?.noteId
        ? resolveNoteHref(sched.noteId)
        : sched?.date
          ? dayPath(sched.date)
          : null;
      filterNotesHref = null;
      KindIcon = Calendar;
      break;
    }
    case 'session': {
      const sessData = data?.kind === 'session' ? data : null;
      kindBadge = 'Session Analysis';
      headingTitle = sessData?.note?.title || target.title || 'Workout Session';
      slugSubtitle = sessData?.session?.sessionDate ?? null;
      fullPageHref = sessionDetailPath(target.sessionId);
      fullPageLabel = 'Open full analysis ↗';
      filterNotesHref = null;
      KindIcon = Activity;
      break;
    }
    case 'guide': {
      const guideData = data?.kind === 'guide' ? data : null;
      kindBadge = 'Quick Reference';
      headingTitle = guideData?.builtIn?.title || guideData?.note?.title || target.title || titleCaseTerm(target.slug);
      slugSubtitle = guideData?.builtIn?.subtitle ?? null;
      fullPageHref = guideData?.href ?? pagePath(target.slug);
      fullPageLabel = 'Open full guide ↗';
      filterNotesHref = null;
      KindIcon = BookOpen;
      break;
    }
  }

  const isSlotLayout = layout === 'slot';
  const isEditorRoute = /^\/(?:note|day|playground|workout)\//.test(pathname);
  const peekModeAttr = target.kind === 'day' ? 'day' : target.kind === 'schedule' ? 'entry' : target.kind;

  // Device & route-aware hint copy (hidden on coarse/touch pointers).
  const footerHint = isCoarsePointer || isMobile
    ? null
    : isEditorRoute && !isOverlayMode
      ? 'Editor scroll & cursor stay active · Press Esc to close'
      : isOverlayMode
        ? 'Press Esc or Back to close'
        : 'Page scroll & filters stay active · Press Esc or Back to close';

  const dayPlanHandler =
    scheduleCallbacks?.onPlanForDate ??
    (nav ? (dateKey: string) => nav.openCreateJournal({ kind: 'journal', date: dateKey }) : undefined);

  const handleDrillScheduleEntry = (item: ScheduleItem, note?: Note, linked?: Session[]) => {
    const synthesized: Entry = {
      id: item.noteId,
      kind: 'note',
      sourceNotebook: item.sourceNotebookId ? notebookSlugFromId(item.sourceNotebookId) : 'journal',
      sourceNote: item.noteId,
      title: note?.title || item.fallbackTitle || 'Untitled Workout',
      date: item.date,
      overlayKind: 'planned',
      scheduleItemId: item.id,
      scheduleSlot: item.slot,
      scheduleStatus: item.status,
      scheduleNotes: item.notes,
      pairedSessions: linked?.map((s) => ({
        sessionId: s.id,
        duration: s.duration,
        completed: s.completed,
        startTime: s.startTime,
      })),
    };
    if (scheduleCallbacks?.onSelectEntry) {
      scheduleCallbacks.onSelectEntry(synthesized);
    } else if (nav?.openPeek) {
      nav.openPeek({ kind: 'schedule', scheduleId: item.id, entry: synthesized });
    }
  };

  const headerContent = (
        <header className="flex items-start justify-between gap-2 border-b border-border bg-muted/40 px-3.5 py-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-primary">
              <KindIcon className="size-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{kindBadge}</span>
            </div>
            <h2 className="mt-0.5 break-words text-[15px] font-bold leading-snug text-foreground">
              {headingTitle}
            </h2>
            {slugSubtitle && (
              <p className="mt-0.5 truncate font-mono text-xs text-muted-foreground">
                {slugSubtitle}
              </p>
            )}
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close entity peek drawer"
            title={isCoarsePointer ? 'Close' : 'Close (Esc)'}
            data-testid={closeTestIdOverride ?? TEST_IDS.ENTITY_PEEK_CLOSE}
            className="inline-flex h-8 w-8 max-lg:min-h-11 max-lg:min-w-11 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring cursor-pointer"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

  );

  const bodyContent = (
        <div className="flex-1 space-y-4 overflow-y-auto px-3.5 py-3.5">
          {loading && target.kind !== 'unrecognized' && (
            <div role="status" className="text-xs text-muted-foreground">
              Loading preview…
            </div>
          )}

          {/* Effort Preview */}
          {data?.kind === 'effort' && (
            <>
              <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Discipline</span>
                  <strong className="text-sm font-semibold capitalize text-foreground">
                    {data.effort?.baseAttributes?.discipline ?? '—'}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">MET</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.effort?.baseAttributes?.met !== undefined
                      ? data.effort.baseAttributes.met.toFixed(1)
                      : '—'}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Intensity</span>
                  <strong className="text-sm font-semibold capitalize text-foreground">
                    {data.effort?.baseAttributes?.intensityTier ?? '—'}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Used in</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.totalNotes} {data.totalNotes === 1 ? 'note' : 'notes'}
                  </strong>
                </div>
              </div>

              {data.effort?.aliases && data.effort.aliases.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Aliases
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {data.effort.aliases.map((alias) => (
                      <span
                        key={alias}
                        className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-foreground"
                      >
                        {alias}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {data.overrides.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Scoped Overrides ({data.overrides.length})
                  </h3>
                  <div className="flex flex-col gap-1">
                    {data.overrides.map((ov) => {
                      const nbSlug = notebookSlugFromId(ov.notebookId);
                      const overrideHref = `${effortPath(data.slug)}?notebook=${encodeURIComponent(nbSlug)}`;
                      return (
                        <SafeLink
                          key={ov.id}
                          to={overrideHref}
                          onClick={handleNavigateAway}
                          className="flex items-center justify-between gap-2 rounded-md border border-border/70 bg-muted/30 px-2.5 py-1.5 max-lg:min-h-11 text-xs text-foreground transition-colors motion-reduce:transition-none hover:bg-muted"
                        >
                          <span className="truncate font-medium">
                            {nbSlug} · {ov.label}
                          </span>
                          <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                        </SafeLink>
                      );
                    })}
                  </div>
                </div>
              )}

              {data.effort?.body?.trim() && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {data.effort.body.trim().slice(0, 220)}
                  {data.effort.body.trim().length > 220 ? '…' : ''}
                </p>
              )}

              <RelatedNotesSection
                heading={`Used in Notes (${data.totalNotes})`}
                notes={data.notes}
                totalCount={data.totalNotes}
                filterHref={buildNotesFilterPath('effort', data.slug)}
                onNavigate={handleNavigateAway}
              />
            </>
          )}

          {/* Equipment Preview */}
          {data?.kind === 'equipment' && (
            <>
              <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Source</span>
                  <strong className="text-sm font-semibold capitalize text-foreground">
                    {data.equipment?.registrySource ?? 'catalog'}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Related Notes</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.totalNotes} {data.totalNotes === 1 ? 'note' : 'notes'}
                  </strong>
                </div>
              </div>

              {data.equipment?.aliases && data.equipment.aliases.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Aliases
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {data.equipment.aliases.map((alias) => (
                      <span
                        key={alias}
                        className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-foreground"
                      >
                        {alias}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {data.equipment?.body?.trim() && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {data.equipment.body.trim().slice(0, 220)}
                  {data.equipment.body.trim().length > 220 ? '…' : ''}
                </p>
              )}

              <RelatedNotesSection
                heading={`Related Notes (${data.totalNotes})`}
                notes={data.notes}
                totalCount={data.totalNotes}
                filterHref={buildNotesFilterPath('equipment', data.slug)}
                onNavigate={handleNavigateAway}
              />
            </>
          )}

          {/* Tag Preview */}
          {data?.kind === 'tag' && (
            <>
              <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Category</span>
                  <strong className="text-sm font-semibold capitalize text-foreground">
                    {data.category}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Tagged Notes</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.totalNotes} {data.totalNotes === 1 ? 'note' : 'notes'}
                  </strong>
                </div>
              </div>

              <RelatedNotesSection
                heading={`Top Notes (${data.totalNotes})`}
                notes={data.notes}
                totalCount={data.totalNotes}
                filterHref={filterNotesHref ?? ROUTE_PATTERNS.notes}
                onNavigate={handleNavigateAway}
              />
            </>
          )}

          {/* Unrecognized Term Inline Quick-Create */}
          {target.kind === 'unrecognized' && (
            createdResult ? (
              <div className="space-y-3 rounded-lg border border-success/30 bg-success/10 p-3">
                <div className="flex items-center gap-2 text-xs font-semibold text-success">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  <span>Saved to {createdResult.kind} catalog</span>
                </div>
                <p className="text-xs text-foreground">
                  <strong>{createdResult.label}</strong> (<code>{createdResult.slug}</code>) is now
                  recognized across your notes without leaving your current draft.
                </p>
              </div>
            ) : (
              <UnrecognizedQuickCreateForm
                term={target.term}
                onCreated={(result) => {
                  setCreatedResult(result);
                  onCreatedReference?.();
                }}
              />
            )
          )}

          {/* Note Preview */}
          {data?.kind === 'note' && (
            <>
              <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Scheduled</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.schedules.length} {data.schedules.length === 1 ? 'day' : 'days'}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Sessions</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.sessions.length} logged
                  </strong>
                </div>
              </div>

              {data.tags.length > 0 && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Tags
                  </h3>
                  <div className="flex flex-wrap gap-1.5">
                    {data.tags.map((tagLabel) => (
                      <span
                        key={tagLabel}
                        className="rounded-full border border-primary/25 bg-primary/10 px-2 py-0.5 font-mono text-xs text-primary"
                      >
                        #{tagLabel}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {data.wodBlock && (
                <div className="space-y-1.5">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Workout Preview
                  </h3>
                  <WodBlockCard
                    dialect="time"
                    content={data.wodBlock}
                    size="compact"
                    maxLines={8}
                  />
                </div>
              )}

              {data.excerpt && (
                <div className="space-y-1">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                    Excerpt
                  </h3>
                  <p className="text-xs leading-relaxed text-muted-foreground">{data.excerpt}</p>
                </div>
              )}

              {!data.note && !loading && (
                <p className="text-xs text-muted-foreground">
                  This note was not found in local storage.
                </p>
              )}
            </>
          )}

          {/* Notebook Preview */}
          {data?.kind === 'notebook' && (
            <>
              <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Notes</span>
                  <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                    {data.totalNotes} {data.totalNotes === 1 ? 'note' : 'notes'}
                  </strong>
                </div>
                <div className="flex flex-col gap-0.5">
                  <span className="text-xs text-muted-foreground">Origin</span>
                  <strong className="text-sm font-semibold capitalize text-foreground">
                    {data.notebook?.origin ?? 'notebook'}
                  </strong>
                </div>
              </div>

              {data.notebook?.description && (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {data.notebook.description}
                </p>
              )}

              <RelatedNotesSection
                heading={`Recent Notes (${data.totalNotes})`}
                notes={data.notes}
                totalCount={data.totalNotes}
                filterHref={buildNotesFilterPath('notebook', data.slug)}
                onNavigate={handleNavigateAway}
              />
            </>
          )}

          {/* Day Summary Preview (consolidated from SchedulePeekDrawer) */}
          {data?.kind === 'day' && (() => {
            const plannedRows = data.overlay?.planned ?? [];
            const pairedSessions = plannedRows.flatMap(({ item, note, pairedSessions: sessions }) =>
              sessions.map((sess) => ({ sess, item, note })),
            );
            const adhocSessions = data.overlay?.adhocSessions ?? [];
            const hasStorageRows =
              plannedRows.length > 0 || pairedSessions.length > 0 || adhocSessions.length > 0;
            const fallbackEntries = !hasStorageRows ? (scheduleCallbacks?.dayEntries ?? []) : [];

            return (
              <>
                <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">Planned</span>
                    <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {plannedRows.length}
                    </strong>
                  </div>
                  <div className="flex flex-col gap-0.5">
                    <span className="text-xs text-muted-foreground">Logged</span>
                    <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                      {pairedSessions.length + adhocSessions.length}
                    </strong>
                  </div>
                </div>

                {!hasStorageRows && fallbackEntries.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-xs text-muted-foreground">
                    Nothing scheduled or logged for {formatDayHeading(data.date)} yet.
                  </div>
                ) : (
                  <>
                    {plannedRows.length > 0 && (
                      <section className="space-y-2" aria-label="Planned workouts">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Planned ({plannedRows.length})
                        </h3>
                        <ul className="space-y-2">
                          {plannedRows.map(({ item, note, pairedSessions: linked }) => {
                            const completed = item.status === 'completed' || linked.length > 0;
                            const skipped = item.status === 'skipped';
                            const canDrill = Boolean(scheduleCallbacks?.onSelectEntry || nav?.openPeek);
                            return (
                              <li
                                key={item.id}
                                className="rounded-md border border-border/60 bg-background/60 px-3 py-2 text-xs space-y-1"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  {canDrill ? (
                                    <button
                                      type="button"
                                      onClick={() => handleDrillScheduleEntry(item, note, linked)}
                                      className="min-w-0 flex-1 truncate text-left font-semibold text-foreground hover:text-primary hover:underline cursor-pointer"
                                    >
                                      {note?.title || item.fallbackTitle || 'Untitled Workout'}
                                    </button>
                                  ) : (
                                    <SafeLink
                                      to={notePath(item.noteId)}
                                      onClick={handleNavigateAway}
                                      className="min-w-0 flex-1 truncate font-semibold text-foreground hover:underline"
                                    >
                                      {note?.title || item.fallbackTitle || 'Untitled Workout'}
                                    </SafeLink>
                                  )}
                                  <span
                                    className={cn(
                                      'shrink-0 rounded-full px-2 py-0.5 text-xs font-semibold',
                                      completed
                                        ? 'bg-success/15 text-success'
                                        : skipped
                                          ? 'bg-muted text-muted-foreground line-through'
                                          : 'bg-primary/10 text-primary',
                                    )}
                                  >
                                    {completed ? 'Completed' : skipped ? 'Skipped' : 'Planned'}
                                  </span>
                                </div>
                                {item.slot && (
                                  <div className="text-xs font-medium text-muted-foreground">
                                    Slot: {item.slot}
                                  </div>
                                )}
                                {item.notes && (
                                  <p className="text-xs text-muted-foreground whitespace-pre-wrap">
                                    {item.notes}
                                  </p>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    )}

                    {(pairedSessions.length > 0 || adhocSessions.length > 0) && (
                      <section className="space-y-2" aria-label="Logged sessions">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Logged Sessions ({pairedSessions.length + adhocSessions.length})
                        </h3>
                        <ul className="space-y-2">
                          {pairedSessions.map(({ sess, note }) => (
                            <li
                              key={sess.id}
                              className="flex items-center justify-between gap-2 rounded-md border border-success/30 bg-success/10 px-3 py-2 text-xs"
                            >
                              {nav?.openPeek ? (
                                <button
                                  type="button"
                                  onClick={() => nav.openPeek?.({ kind: 'session', sessionId: sess.id, title: note?.title })}
                                  className="min-w-0 flex-1 truncate text-left font-semibold text-foreground hover:underline cursor-pointer"
                                >
                                  {note?.title || 'Logged Session'}
                                </button>
                              ) : (
                                <SafeLink
                                  to={sessionDetailPath(sess.id)}
                                  onClick={handleNavigateAway}
                                  className="min-w-0 flex-1 truncate font-semibold text-foreground hover:underline"
                                >
                                  {note?.title || 'Logged Session'}
                                </SafeLink>
                              )}
                              {typeof sess.duration === 'number' && sess.duration > 0 && (
                                <span className="shrink-0 font-mono text-xs tabular-nums text-success">
                                  {formatDurationMMSS(sess.duration)}
                                </span>
                              )}
                            </li>
                          ))}
                          {adhocSessions.map(({ session: sess, note }) => (
                            <li
                              key={sess.id}
                              className="flex items-center justify-between gap-2 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                {nav?.openPeek ? (
                                  <button
                                    type="button"
                                    onClick={() => nav.openPeek?.({ kind: 'session', sessionId: sess.id, title: note?.title })}
                                    className="block w-full truncate text-left font-semibold text-foreground hover:underline cursor-pointer"
                                  >
                                    {note?.title || 'Ad-hoc Workout'}
                                  </button>
                                ) : (
                                  <SafeLink
                                    to={sessionDetailPath(sess.id)}
                                    onClick={handleNavigateAway}
                                    className="block truncate font-semibold text-foreground hover:underline"
                                  >
                                    {note?.title || 'Ad-hoc Workout'}
                                  </SafeLink>
                                )}
                                <span className="text-xs text-muted-foreground">Ad-hoc log</span>
                              </div>
                              {typeof sess.duration === 'number' && sess.duration > 0 && (
                                <span className="shrink-0 font-mono text-xs tabular-nums text-primary">
                                  {formatDurationMMSS(sess.duration)}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {fallbackEntries.length > 0 && (
                      <section className="space-y-2" aria-label="Entries on this date">
                        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Entries ({fallbackEntries.length})
                        </h3>
                        <ul className="space-y-1.5">
                          {fallbackEntries.map((item, idx) => (
                            <li key={item.scheduleItemId ?? `${item.id}-${idx}`}>
                              {scheduleCallbacks?.onSelectEntry ? (
                                <button
                                  type="button"
                                  onClick={() => scheduleCallbacks.onSelectEntry?.(item)}
                                  className="flex w-full items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-3 py-2 text-left text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted/60 max-lg:min-h-11 cursor-pointer"
                                >
                                  <span className="min-w-0 flex-1 truncate">
                                    {item.title || 'Untitled Workout'}
                                  </span>
                                  <span className="shrink-0 text-xs text-muted-foreground">
                                    Inspect
                                  </span>
                                </button>
                              ) : (
                                <SafeLink
                                  to={entryOpenHref(item)}
                                  onClick={handleNavigateAway}
                                  className="flex w-full items-center justify-between gap-2 rounded-md border border-border/60 bg-background/60 px-3 py-2 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted/60"
                                >
                                  <span className="min-w-0 flex-1 truncate">
                                    {item.title || 'Untitled Workout'}
                                  </span>
                                  <ArrowUpRight className="size-3.5 shrink-0" aria-hidden="true" />
                                </SafeLink>
                              )}
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </>
                )}
              </>
            );
          })()}

          {/* Schedule Entry Inspector (consolidated from SchedulePeekDrawer) */}
          {target.kind === 'schedule' && (() => {
            const inlineEntry =
              target.entry &&
              typeof target.entry === 'object' &&
              typeof (target.entry as Record<string, unknown>).id === 'string' &&
              typeof (target.entry as Record<string, unknown>).kind === 'string'
                ? (target.entry as Entry)
                : null;
            const resolvedScheduleEntry =
              (data?.kind === 'schedule' ? data.resolvedEntry : null) ?? inlineEntry;
            if (resolvedScheduleEntry) {
              return (
                <ScheduleEntryEditorBody
                  entry={resolvedScheduleEntry}
                  onClose={onClose}
                  onNavigateAway={handleNavigateAway}
                  onRunEntry={scheduleCallbacks?.onRunEntry}
                  onMutated={scheduleCallbacks?.onMutated}
                  onPeekSession={
                    nav?.openPeek
                      ? (sessionId) => nav.openPeek?.({ kind: 'session', sessionId })
                      : undefined
                  }
                />
              );
            }
            if (data?.kind === 'schedule') {
              return (
                <div className="space-y-2.5">
                  {data.date && (
                    <div className="text-xs text-muted-foreground">
                      Scheduled for <strong className="text-foreground">{data.date}</strong>
                      {data.status ? ` · ${data.status}` : ''}
                    </div>
                  )}
                  {data.notes && (
                    <p className="rounded-md border border-border/60 bg-muted/30 p-2.5 text-xs text-foreground whitespace-pre-wrap">
                      {data.notes}
                    </p>
                  )}
                  {!data.date && !data.notes && !loading && (
                    <p className="text-xs text-muted-foreground">
                      This scheduled item could not be found in local storage.
                    </p>
                  )}
                </div>
              );
            }
            return null;
          })()}

          {/* Session Analysis Preview */}
          {data?.kind === 'session' && (
            <>
              {data.session ? (
                <>
                  <div className="grid grid-cols-2 gap-2.5 border-b border-border pb-3">
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">Duration</span>
                      <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {data.session.duration > 0
                          ? formatDurationMMSS(data.session.duration)
                          : '—'}
                      </strong>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">Status</span>
                      <strong
                        className={cn(
                          'text-sm font-semibold',
                          data.session.completed === false
                            ? 'text-warning'
                            : data.session.status === 'in-progress'
                              ? 'text-primary'
                              : 'text-success',
                        )}
                      >
                        {data.session.status === 'in-progress'
                          ? 'In progress'
                          : data.session.completed === false
                            ? 'Partial'
                            : 'Completed'}
                      </strong>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">RPE</span>
                      <strong className="font-mono text-sm font-semibold tabular-nums text-foreground">
                        {data.rpe !== undefined ? `${data.rpe}/10` : '—'}
                      </strong>
                    </div>
                    <div className="flex flex-col gap-0.5">
                      <span className="text-xs text-muted-foreground">PRs</span>
                      <strong className="inline-flex items-center gap-1 font-mono text-sm font-semibold tabular-nums text-foreground">
                        {data.prCount > 0 && <Trophy className="size-3.5 text-warning" aria-hidden="true" />}
                        <span>{data.prCount}</span>
                      </strong>
                    </div>
                  </div>

                  {data.highlights.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Highlights
                      </h3>
                      <div className="flex flex-wrap gap-1.5">
                        {data.highlights.map((item) => (
                          <span
                            key={item}
                            className="rounded-full border border-warning/35 bg-warning/15 px-2 py-0.5 text-xs font-medium text-warning"
                          >
                            {item}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {data.splits.length > 0 && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Top Splits ({data.totalSplits})
                      </h3>
                      <ul className="space-y-1">
                        {data.splits.map((split) => (
                          <li
                            key={split.id}
                            className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/25 px-2.5 py-1.5 text-xs"
                          >
                            <span className="truncate font-medium text-foreground">{split.label}</span>
                            <span className="shrink-0 font-mono tabular-nums text-muted-foreground">
                              {split.reps !== undefined ? `${split.reps} reps` : ''}
                              {split.reps !== undefined && split.durationMs !== undefined ? ' · ' : ''}
                              {split.durationMs !== undefined ? formatDurationMMSS(split.durationMs) : ''}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {data.note && (
                    <div className="space-y-1.5">
                      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                        Source Note
                      </h3>
                      <SafeLink
                        to={resolveNoteHref(data.note.id)}
                        onClick={handleNavigateAway}
                        className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/25 px-2.5 py-1.5 max-lg:min-h-11 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted"
                      >
                        <span className="truncate">{data.note.title || data.note.id}</span>
                        <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      </SafeLink>
                    </div>
                  )}
                </>
              ) : (
                !loading && (
                  <p className="text-xs text-muted-foreground">
                    This workout session was not found in local storage.
                  </p>
                )
              )}
            </>
          )}

          {/* Guide Quick Reference Preview */}
          {data?.kind === 'guide' && (
            <div className="space-y-3">
              {data.builtIn ? (
                data.builtIn.sections.map((section) => (
                  <div key={section.heading} className="space-y-1.5">
                    <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                      {section.heading}
                    </h3>
                    {section.description && (
                      <p className="text-xs leading-relaxed text-muted-foreground">
                        {section.description}
                      </p>
                    )}
                    {section.code && (
                      <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs leading-relaxed text-foreground">
                        {section.code}
                      </pre>
                    )}
                  </div>
                ))
              ) : (
                <>
                  {data.wodBlock && (
                    <pre className="overflow-x-auto rounded-md border border-border bg-muted/40 p-2.5 font-mono text-xs leading-relaxed text-foreground">
                      {data.wodBlock}
                    </pre>
                  )}
                  {data.excerpt && (
                    <p className="text-xs leading-relaxed text-muted-foreground">{data.excerpt}</p>
                  )}
                  {!data.wodBlock && !data.excerpt && !loading && (
                    <p className="text-xs text-muted-foreground">
                      Open the full guide for complete syntax and examples.
                    </p>
                  )}
                </>
              )}
            </div>
          )}

          {footerHint && (
            <p className="border-t border-border pt-2.5 text-xs text-muted-foreground">
              {footerHint}
            </p>
          )}
        </div>

  );

  const footerContent = (
        <footer className="flex flex-wrap items-center gap-2 border-t border-border bg-muted/40 px-3.5 py-2.5">
          {target.kind === 'day' && dayPlanHandler && (
            <Button
              type="button"
              size="sm"
              onClick={() => {
                onClose();
                dayPlanHandler(target.date);
              }}
              data-testid={TEST_IDS.SCHEDULE_PEEK_PLAN_FOR_DATE}
              className="w-full justify-center gap-1.5 max-lg:min-h-11"
            >
              <Plus className="size-4" aria-hidden="true" />
              <span>Plan for date</span>
            </Button>
          )}
          {fullPageHref && (
            <SafeLink
              to={fullPageHref}
              onClick={handleNavigateAway}
              testId={target.kind === 'day' ? TEST_IDS.SCHEDULE_PEEK_OPEN_DAY : TEST_IDS.ENTITY_PEEK_OPEN_FULL}
              className="inline-flex flex-1 items-center justify-center gap-1 rounded-md bg-primary px-3 py-1.5 max-lg:min-h-11 text-xs font-semibold text-primary-foreground transition-opacity motion-reduce:transition-none hover:opacity-90 whitespace-nowrap"
            >
              <span>{fullPageLabel}</span>
            </SafeLink>
          )}
          {filterNotesHref && (
            <SafeLink
              to={filterNotesHref}
              onClick={handleNavigateAway}
              testId={TEST_IDS.ENTITY_PEEK_FILTER_NOTES}
              className="inline-flex items-center justify-center gap-1 rounded-md border border-border bg-background px-2.5 py-1.5 max-lg:min-h-11 text-xs font-medium text-foreground transition-colors motion-reduce:transition-none hover:bg-muted whitespace-nowrap"
            >
              <Filter className="size-3" aria-hidden="true" />
              <span>Filter in Notes →</span>
            </SafeLink>
          )}
          {!isMobile && (
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center justify-center rounded-md border border-border bg-background px-2.5 py-1.5 max-lg:min-h-11 text-xs font-medium text-muted-foreground transition-colors motion-reduce:transition-none hover:bg-muted hover:text-foreground cursor-pointer whitespace-nowrap"
            >
              {isCoarsePointer ? 'Close' : 'Close (Esc)'}
            </button>
          )}
        </footer>
  );

  if (isMobile) {
    return (
      <MobileDetentSheet
        open={Boolean(target)}
        onClose={onClose}
        ariaLabel={isOverlayMode ? `${headingTitle} — Entity Peek` : 'Entity Peek Drawer'}
        testId={testIdOverride ?? TEST_IDS.ENTITY_PEEK_DRAWER}
        backdropTestId={
          backdropTestIdOverride ??
          (isSlotLayout ? TEST_IDS.PEEK_DRAWER_BACKDROP : TEST_IDS.ENTITY_PEEK_BACKDROP)
        }
        dataPeekMode={peekModeAttr}
        header={headerContent}
        footer={footerContent}
      >
        {bodyContent}
      </MobileDetentSheet>
    );
  }

  return (
    <>
      {!isSlotLayout && (
        <button
          type="button"
          tabIndex={-1}
          aria-label="Close entity peek drawer"
          data-testid={backdropTestIdOverride ?? TEST_IDS.ENTITY_PEEK_BACKDROP}
          onClick={onClose}
          className={cn(
            'fixed inset-0 z-[29] bg-foreground/25 dark:bg-background/60 cursor-default',
            layout === 'docked-right' && 'xl:hidden',
          )}
        />
      )}
      <aside
        ref={drawerRef}
        tabIndex={isOverlayMode ? -1 : undefined}
        role={isOverlayMode ? 'dialog' : 'complementary'}
        aria-modal={isOverlayMode ? 'true' : undefined}
        aria-label={isOverlayMode ? `${headingTitle} — Entity Peek` : 'Entity Peek Drawer'}
        data-testid={testIdOverride ?? TEST_IDS.ENTITY_PEEK_DRAWER}
        data-peek-mode={peekModeAttr}
        style={
          layout === 'docked-right'
            ? ({ '--peek-sticky-top': `${stickyTop}px` } as React.CSSProperties)
            : undefined
        }
        className={cn(
          'flex flex-col overflow-hidden border-l border-border bg-card text-card-foreground focus:outline-none',
          isSlotLayout
            ? 'h-full w-full'
            : layout === 'docked-right'
              ? 'fixed right-0 bottom-0 z-30 w-[340px] max-w-[92vw] max-xl:top-[var(--peek-sticky-top)] max-xl:shadow-xl xl:top-0 xl:shadow-none'
              : 'fixed right-0 top-0 bottom-0 z-30 w-[340px] max-w-[92vw] shadow-2xl',
        )}
      >
        {headerContent}
        {bodyContent}
        {footerContent}
      </aside>
    </>
  );
};

const RelatedNotesSection: React.FC<{
  heading: string;
  notes: readonly RelatedNoteItem[];
  totalCount: number;
  filterHref: string;
  replace?: boolean;
  onNavigate: () => void;
}> = ({ heading, notes, totalCount, filterHref, replace, onNavigate }) => {
  return (
    <div className="space-y-1.5">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
        {heading}
      </h3>
      {notes.length === 0 ? (
        <p className="text-xs text-muted-foreground">No linked notes yet.</p>
      ) : (
        <div className="flex flex-col gap-1">
          {notes.map((item) => (
            <SafeLink
              key={item.id}
              to={item.href}
              replace={replace}
              onClick={onNavigate}
              className="flex items-center justify-between gap-2 rounded-md border border-border/60 bg-muted/25 px-2.5 py-1.5 max-lg:min-h-11 text-xs font-medium text-foreground no-underline transition-colors motion-reduce:transition-none hover:bg-muted"
            >
              <span className="truncate">{item.title}</span>
              <ArrowUpRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
            </SafeLink>
          ))}
        </div>
      )}
      {totalCount > MAX_PREVIEW_NOTES && (
        <SafeLink
          to={filterHref}
          replace={replace}
          onClick={onNavigate}
          testId={TEST_IDS.ENTITY_PEEK_VIEW_ALL_NOTES}
          className="inline-flex items-center gap-1 pt-1 text-xs font-semibold text-primary hover:underline max-lg:min-h-11"
        >
          <span>View all {totalCount} in Notes →</span>
        </SafeLink>
      )}
    </div>
  );
};
