/**
 * DashboardsNavPanel — L2 context panel for the dashboards zone.
 *
 * Uses unified `SidebarItem` rows across Explorer, Saved dashboards, and
 * Prebuilt boards (strictly single-winner active highlight across saved &
 * prebuilt sections), plus a `+ New dashboard` action that opens a compact
 * quick-start dialog (Title + Blank / From Template / From Recent Workout).
 */
import { useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Activity,
  BarChart3,
  Compass,
  Copy,
  FilePlus2,
  LayoutDashboard,
  Plus,
} from 'lucide-react';
import { EditorDialog } from '@bitcobblers/wod-wiki-ui';
import { dashboardSlug, DEFAULT_DASHBOARD_TITLE } from '@bitcobblers/wod-wiki-wql';
import {
  SidebarHeading,
  SidebarItem,
  SidebarLabel,
  SidebarSection,
} from '@/components/organisms/layout/Sidebar';
import { parseFrontmatter } from '@/lib/frontmatter';
import { TEST_IDS } from '@/lib/testIds';
import { storageService } from '@/services/storage';
import type { NavPanelProps } from '../navTypes';
import { useDashboardList, type DashboardListItem } from '../../hooks/useDashboards';
import { dashboardNotes, usePrebuiltDashboardSeeds } from '../../services/dashboardNotes';
import { dashboardsPath, dashboardViewPath } from '../../lib/routes';
import { useCloseNavigationDrawer } from '../NavigationDrawerContext';

type QuickStartMode = 'blank' | 'template' | 'workout';

interface RecentWorkoutOption {
  resultId: string;
  title: string;
  blockContentId?: string;
  dateLabel: string;
}

function resolveSlugFromCreated(
  note: { id: string; slug?: string; rawContent?: string },
  fallback: string,
): string {
  if (typeof note.slug === 'string' && note.slug.trim()) return dashboardSlug(note.slug);
  if (note.rawContent) {
    const { meta } = parseFrontmatter(note.rawContent);
    if (typeof meta.slug === 'string' && meta.slug.trim()) return dashboardSlug(meta.slug);
  }
  return dashboardSlug(fallback) || note.id;
}

function extractActiveDashboardSlug(pathname: string): string | null {
  const match = /^\/dashboard\/([^/]+)\/?$/.exec(pathname);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1]!;
  }
}

export function DashboardsNavPanel({
  itemsOverride,
  hideExplorerRow = false,
  ..._props
}: NavPanelProps & { itemsOverride?: DashboardListItem[]; hideExplorerRow?: boolean }) {
  const location = useLocation();
  const navigate = useNavigate();
  const closeDrawer = useCloseNavigationDrawer();
  const { items: listItems, loading: listLoading } = useDashboardList();
  const seeds = usePrebuiltDashboardSeeds();

  const items = itemsOverride ?? listItems;
  const loading = itemsOverride ? false : listLoading;

  const [quickStartOpen, setQuickStartOpen] = useState(false);
  const [mode, setMode] = useState<QuickStartMode>('blank');
  const [titleDraft, setTitleDraft] = useState('');
  const [selectedTemplateSlug, setSelectedTemplateSlug] = useState('');
  const [recentWorkouts, setRecentWorkouts] = useState<RecentWorkoutOption[]>([]);
  const [loadingWorkouts, setLoadingWorkouts] = useState(false);
  const [selectedWorkoutId, setSelectedWorkoutId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Deduplicate saved vs prebuilt by slug so a cloned dashboard never renders twice
  // or double-highlights alongside its prebuilt template.
  const { savedDashboards, prebuiltDashboards } = useMemo(() => {
    const saved: DashboardListItem[] = [];
    const savedSlugs = new Set<string>();
    for (const item of items) {
      if (item.editable && !savedSlugs.has(item.slug)) {
        savedSlugs.add(item.slug);
        saved.push(item);
      }
    }
    const prebuilt = items.filter((item) => !item.editable && !savedSlugs.has(item.slug));
    return { savedDashboards: saved, prebuiltDashboards: prebuilt };
  }, [items]);

  // Single-winner active target derived strictly from the current pathname.
  const onExplorer = location.pathname === '/dashboards';
  const activeTarget = useMemo<{ section: 'saved' | 'prebuilt'; slug: string } | null>(() => {
    const slug = extractActiveDashboardSlug(location.pathname);
    if (!slug) return null;
    if (savedDashboards.some((d) => d.slug === slug)) {
      return { section: 'saved', slug };
    }
    if (prebuiltDashboards.some((d) => d.slug === slug)) {
      return { section: 'prebuilt', slug };
    }
    return null;
  }, [location.pathname, savedDashboards, prebuiltDashboards]);

  // Keep selected template synced when seeds arrive
  useEffect(() => {
    if (!selectedTemplateSlug && seeds[0]?.slug) {
      setSelectedTemplateSlug(seeds[0].slug);
    }
  }, [seeds, selectedTemplateSlug]);

  // Load recent completed workouts lazily only when quick-start opens
  useEffect(() => {
    if (!quickStartOpen) return;
    let cancelled = false;
    setLoadingWorkouts(true);
    storageService
      .getRecentSessions(6)
      .then(async (sessions) => {
        if (cancelled) return;
        const noteIds = [...new Set(sessions.map((s) => s.noteId).filter(Boolean))];
        const notes = noteIds.length > 0 ? await storageService.getNotesByIds(noteIds).catch(() => []) : [];
        if (cancelled) return;
        const titleByNoteId = new Map(notes.map((n) => [n.id, n.title || 'Workout']));
        const mapped: RecentWorkoutOption[] = sessions.map((s) => ({
          resultId: s.id,
          title: titleByNoteId.get(s.noteId) ?? 'Workout Session',
          blockContentId: s.blockContentId,
          dateLabel: new Date(s.createdAt).toLocaleDateString('en-US', {
            month: 'short',
            day: 'numeric',
          }),
        }));
        setRecentWorkouts(mapped);
        setSelectedWorkoutId((prev) => prev || mapped[0]?.resultId || '');
      })
      .catch(() => {
        if (!cancelled) setRecentWorkouts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingWorkouts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [quickStartOpen]);

  const openQuickStart = () => {
    setMode('blank');
    setTitleDraft('');
    setCreateError(null);
    if (seeds[0]?.slug) setSelectedTemplateSlug(seeds[0].slug);
    setQuickStartOpen(true);
  };

  const handleCreate = async () => {
    if (creating) return;
    setCreating(true);
    setCreateError(null);
    try {
      const customTitle = titleDraft.trim();
      if (mode === 'blank') {
        const note = await dashboardNotes.createDashboard(customTitle || undefined);
        const slug = resolveSlugFromCreated(note, customTitle || DEFAULT_DASHBOARD_TITLE);
        setQuickStartOpen(false);
        void navigate(dashboardViewPath(slug));
        closeDrawer();
      } else if (mode === 'template') {
        const seed = seeds.find((s) => s.slug === selectedTemplateSlug) ?? seeds[0];
        if (!seed) throw new Error('Select a template dashboard.');
        const boardTitle = customTitle || seed.title;
        const created = await dashboardNotes.cloneDashboard(seed.slug, seed.rawContent, {
          title: boardTitle,
          allocateNewSlug: true,
        });
        const slug = resolveSlugFromCreated(created, boardTitle);
        setQuickStartOpen(false);
        void navigate(dashboardViewPath(slug));
        closeDrawer();
      } else {
        const workout =
          recentWorkouts.find((w) => w.resultId === selectedWorkoutId) ?? recentWorkouts[0];
        if (!workout) throw new Error('No recent workouts found yet.');
        const boardTitle = customTitle || `${workout.title} Dashboard`;
        const created = await dashboardNotes.createWorkoutDashboard({
          title: boardTitle,
          resultId: workout.resultId,
          blockContentId: workout.blockContentId,
        });
        const slug = resolveSlugFromCreated(created, boardTitle);
        setQuickStartOpen(false);
        void navigate(dashboardViewPath(slug));
        closeDrawer();
      }
    } catch (err) {
      setCreateError(err instanceof Error ? err.message : String(err));
    } finally {
      setCreating(false);
    }
  };

  const canCreate =
    !creating &&
    (mode === 'blank' ||
      (mode === 'template' && seeds.length > 0) ||
      (mode === 'workout' && recentWorkouts.length > 0));

  return (
    <div
      className={hideExplorerRow ? 'flex flex-col gap-3 py-2' : 'flex flex-col gap-3 px-2 py-3'}
      data-testid="dashboards-nav-panel"
    >
      {!hideExplorerRow && (
        <SidebarSection>
          <SidebarItem
            current={onExplorer}
            onClick={() => {
              void navigate(dashboardsPath());
              closeDrawer();
            }}
          >
            <Compass data-slot="icon" aria-hidden="true" />
            <SidebarLabel>Explorer</SidebarLabel>
          </SidebarItem>
        </SidebarSection>
      )}

      {loading ? (
        <SidebarSection>
          <SidebarHeading>Dashboards</SidebarHeading>
          <div className="px-2 py-2 text-xs text-muted-foreground">Loading…</div>
        </SidebarSection>
      ) : items.length === 0 ? (
        <SidebarSection>
          <SidebarHeading>Saved dashboards</SidebarHeading>
          <div className="px-2 py-2 text-xs text-muted-foreground">No dashboards yet.</div>
        </SidebarSection>
      ) : (
        <>
          {savedDashboards.length > 0 && (
            <SidebarSection data-testid="dashboards-nav-saved">
              <SidebarHeading>Saved dashboards</SidebarHeading>
              {savedDashboards.map((d) => (
                <SidebarItem
                  key={`saved-${d.slug}`}
                  current={activeTarget?.section === 'saved' && activeTarget.slug === d.slug}
                  data-testid={`dashboard-nav-item-${d.slug}`}
                  onClick={() => {
                    void navigate(dashboardViewPath(d.slug));
                    closeDrawer();
                  }}
                >
                  <LayoutDashboard data-slot="icon" aria-hidden="true" />
                  <SidebarLabel>{d.title}</SidebarLabel>
                </SidebarItem>
              ))}
            </SidebarSection>
          )}

          {prebuiltDashboards.length > 0 && (
            <SidebarSection data-testid="dashboards-nav-prebuilt">
              <SidebarHeading>Prebuilt</SidebarHeading>
              {prebuiltDashboards.map((d) => (
                <SidebarItem
                  key={`prebuilt-${d.slug}`}
                  current={activeTarget?.section === 'prebuilt' && activeTarget.slug === d.slug}
                  data-testid={`dashboard-nav-item-${d.slug}`}
                  onClick={() => {
                    void navigate(dashboardViewPath(d.slug));
                    closeDrawer();
                  }}
                >
                  <BarChart3 data-slot="icon" aria-hidden="true" />
                  <SidebarLabel>{d.title}</SidebarLabel>
                </SidebarItem>
              ))}
            </SidebarSection>
          )}
        </>
      )}

      <div className="mt-1 border-t border-border/40 pt-2">
        <button
          type="button"
          onClick={openQuickStart}
          disabled={creating}
          data-testid="dashboards-nav-new"
          className="flex w-full items-center gap-2 rounded-xl px-2 py-2 max-lg:min-h-11 text-sm font-medium text-muted-foreground transition-colors hover:bg-primary/10 hover:text-primary disabled:opacity-50"
        >
          <Plus className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate">New dashboard</span>
        </button>
      </div>

      {/* Compact Quick-Start Dialog (Title + Blank / From Template / From Recent Workout) */}
      <EditorDialog
        open={quickStartOpen}
        onClose={() => setQuickStartOpen(false)}
        presentation="sheet"
        title="New Dashboard"
        description="Name your board and choose how you want to start."
        footer={
          <>
            <div className="flex-1" />
            <button
              type="button"
              onClick={() => setQuickStartOpen(false)}
              className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="button"
              data-testid={TEST_IDS.NEW_DASHBOARD_CREATE}
              disabled={!canCreate}
              onClick={() => void handleCreate()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>{creating ? 'Creating…' : 'Create dashboard'}</span>
            </button>
          </>
        }
      >
        <div data-testid={TEST_IDS.NEW_DASHBOARD_QUICKSTART} className="space-y-4">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground">
              Dashboard title
            </span>
            <input
              type="text"
              autoFocus
              value={titleDraft}
              onChange={(e) => setTitleDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && canCreate) {
                  e.preventDefault();
                  void handleCreate();
                }
              }}
              placeholder="e.g. Spring Squat Block"
              data-testid={TEST_IDS.NEW_DASHBOARD_TITLE}
              className="min-h-11 rounded-lg border border-field-border bg-card px-3 py-1.5 text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
            />
          </label>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold tracking-wide text-muted-foreground">
              Starting point
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3" role="group" aria-label="Starting point">
              <button
                type="button"
                data-testid={TEST_IDS.NEW_DASHBOARD_MODE_BLANK}
                aria-pressed={mode === 'blank'}
                onClick={() => setMode('blank')}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${
                  mode === 'blank'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <FilePlus2 className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>Blank</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Clean canvas ready for widgets.
                </p>
              </button>

              <button
                type="button"
                disabled={seeds.length === 0}
                data-testid={TEST_IDS.NEW_DASHBOARD_MODE_TEMPLATE}
                aria-pressed={mode === 'template'}
                onClick={() => setMode('template')}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors disabled:opacity-40 ${
                  mode === 'template'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>From Template</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  Clone a prebuilt coaching board.
                </p>
              </button>

              <button
                type="button"
                data-testid={TEST_IDS.NEW_DASHBOARD_MODE_WORKOUT}
                aria-pressed={mode === 'workout'}
                onClick={() => setMode('workout')}
                className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${
                  mode === 'workout'
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-card text-muted-foreground hover:text-foreground'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-semibold">
                  <Activity className="size-3.5 shrink-0" aria-hidden="true" />
                  <span>From Recent Workout</span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  4 linked panels from a logged run.
                </p>
              </button>
            </div>
          </div>

          {mode === 'template' && seeds.length > 0 && (
            <div className="space-y-1.5">
              <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                Choose template
              </span>
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {seeds.map((seed) => (
                  <button
                    key={seed.slug}
                    type="button"
                    aria-pressed={selectedTemplateSlug === seed.slug}
                    onClick={() => setSelectedTemplateSlug(seed.slug)}
                    className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-medium ${
                      selectedTemplateSlug === seed.slug
                        ? 'border-primary bg-primary/10 text-primary'
                        : 'border-border bg-card text-foreground hover:bg-muted'
                    }`}
                  >
                    {seed.title}
                  </button>
                ))}
              </div>
            </div>
          )}

          {mode === 'workout' && (
            <div className="space-y-1.5">
              <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                Recent workouts
              </span>
              {loadingWorkouts ? (
                <p className="text-xs text-muted-foreground">Loading recent workouts…</p>
              ) : recentWorkouts.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  No completed workouts recorded yet — start with a Blank or Template board.
                </p>
              ) : (
                <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                  {recentWorkouts.map((w) => (
                    <button
                      key={w.resultId}
                      type="button"
                      aria-pressed={selectedWorkoutId === w.resultId}
                      onClick={() => setSelectedWorkoutId(w.resultId)}
                      className={`flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium ${
                        selectedWorkoutId === w.resultId
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-foreground hover:bg-muted'
                      }`}
                    >
                      <span className="truncate">{w.title}</span>
                      <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
                        {w.dateLabel}
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {createError && (
            <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {createError}
            </p>
          )}
        </div>
      </EditorDialog>
    </div>
  );
}
