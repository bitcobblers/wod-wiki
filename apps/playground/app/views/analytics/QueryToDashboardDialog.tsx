/**
 * QueryToDashboardDialog — the Explorer / Stream / Note Query Block "Add to dashboard" flow.
 *
 * Wraps the unified progressive `WidgetComposerDialog` and adds a clean 3-tab
 * destination selector (Existing board | New board | Clone prebuilt).
 *
 * Fixes the async `useDashboardList()` default race: once `loading` settles and
 * editable vault dashboards exist, the first editable board is auto-selected
 * unless the user has already chosen a destination.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Copy, LayoutDashboard, Plus } from 'lucide-react';
import { dashboardSlug, DEFAULT_DASHBOARD_TITLE, type WidgetSpec } from '@bitcobblers/wod-wiki-wql';
import { useOptionalNavigate } from '@/hooks/useOptionalNavigate';
import { parseFrontmatter } from '@/lib/frontmatter';
import { getContextualPageSources, queryService } from '@/services/queryService';
import { TEST_IDS } from '@/lib/testIds';
import { dashboardNotes, usePrebuiltDashboardSeeds } from '../../services/dashboardNotes';
import { useDashboardList } from '../../hooks/useDashboards';
import { dashboardViewPath } from '../../lib/routes';
import {
  WidgetComposerDialog,
  type WidgetComposerApply,
} from '../dashboards/WidgetComposerDialog';

export interface QueryToDashboardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * The page's current draft — seeds the calculation composer verbatim.
   * Never a reconstruction: whatever the author sees is what they edit
   * and save.
   */
  initialQuery: string;
  /**
   * The subset summary for the read-only data source step (the find WQL that
   * selects the data source). Null when the page query has no find half
   * (whole-store calculation).
   */
  subsetQuery: string | null;
  /** Board-matching preview context (same range/units the explorer ran). */
  rangeStart?: number;
  rangeEnd?: number;
  preferredUnit?: string;
  /** Optional target label banner (e.g. "Adding to: Back Squat"). */
  targetLabel?: string;
  /** Optional callback overriding default route navigation after save. */
  onNavigateDashboard?: (slug: string) => void;
}

type DestinationTab = 'existing' | 'new' | 'clone';

function resolveCreatedSlug(note: { slug?: string; rawContent?: string }, fallback: string): string {
  if (typeof note.slug === 'string' && note.slug.trim()) return dashboardSlug(note.slug);
  if (note.rawContent) {
    const { meta } = parseFrontmatter(note.rawContent);
    if (typeof meta.slug === 'string' && meta.slug.trim()) return dashboardSlug(meta.slug);
  }
  return dashboardSlug(fallback);
}

export function QueryToDashboardDialog(props: QueryToDashboardDialogProps) {
  if (!props.open) return null;
  return <SaveFlow key={`${props.subsetQuery ?? '(whole-store)'}::${props.initialQuery}`} {...props} />;
}

function SaveFlow({
  onOpenChange,
  initialQuery,
  subsetQuery,
  rangeStart,
  rangeEnd,
  preferredUnit,
  targetLabel,
  onNavigateDashboard,
}: QueryToDashboardDialogProps) {
  const navigate = useOptionalNavigate();
  const { items, loading } = useDashboardList();
  const seeds = usePrebuiltDashboardSeeds();

  const editable = useMemo(() => items.filter((d) => d.editable), [items]);
  const prebuilt = useMemo(() => items.filter((d) => !d.editable), [items]);

  const userInteractedRef = useRef(false);
  const [destTab, setDestTab] = useState<DestinationTab>(() =>
    editable.length > 0 ? 'existing' : 'new',
  );
  const [selectedExistingSlug, setSelectedExistingSlug] = useState<string>(
    () => editable[0]?.slug ?? '',
  );
  const [selectedCloneSlug, setSelectedCloneSlug] = useState<string>(
    () => prebuilt[0]?.slug ?? '',
  );
  const [newTitle, setNewTitle] = useState('');
  const [error, setError] = useState<string | null>(null);

  // Sync async dashboard list resolution without clobbering manual user choices.
  useEffect(() => {
    if (loading) return;
    if (editable.length > 0 && !editable.some((d) => d.slug === selectedExistingSlug)) {
      setSelectedExistingSlug(editable[0]!.slug);
    }
    if (prebuilt.length > 0 && !prebuilt.some((d) => d.slug === selectedCloneSlug)) {
      setSelectedCloneSlug(prebuilt[0]!.slug);
    }
    if (!userInteractedRef.current) {
      if (editable.length > 0) {
        setDestTab('existing');
        setSelectedExistingSlug(editable[0]!.slug);
      } else {
        setDestTab('new');
      }
    }
  }, [loading, editable, prebuilt, selectedExistingSlug, selectedCloneSlug]);

  const close = () => onOpenChange(false);

  const navigateToBoard = (slug: string) => {
    if (onNavigateDashboard) {
      onNavigateDashboard(slug);
    } else if (navigate) {
      void navigate(dashboardViewPath(slug));
    }
  };

  const handleSelectTab = (tab: DestinationTab) => {
    userInteractedRef.current = true;
    setDestTab(tab);
    if (tab === 'existing' && !selectedExistingSlug && editable[0]) {
      setSelectedExistingSlug(editable[0].slug);
    }
    if (tab === 'clone' && !selectedCloneSlug && prebuilt[0]) {
      setSelectedCloneSlug(prebuilt[0].slug);
    }
  };

  const persist = async (spec: WidgetComposerApply) => {
    setError(null);
    const widget: WidgetSpec = {
      title: spec.title,
      question: spec.question,
      type: spec.type,
      spanCols: spec.spanCols,
      spanFull: spec.spanFull,
      wql: spec.wql,
      queryObject: spec.queryObject,
      attributes: spec.attributes,
    };
    try {
      if (destTab === 'new') {
        const title = newTitle.trim() || DEFAULT_DASHBOARD_TITLE;
        const note = await dashboardNotes.createDashboard(title, { widgets: [widget] });
        const resolvedSlug = resolveCreatedSlug(note, title);
        close();
        navigateToBoard(resolvedSlug);
      } else if (destTab === 'clone') {
        const templateSlug = selectedCloneSlug || prebuilt[0]?.slug || '';
        const seed = seeds.find((s) => s.slug === templateSlug);
        if (!seed) throw new Error(`Prebuilt dashboard "${templateSlug}" was not found.`);
        const cloned = await dashboardNotes.cloneDashboard(templateSlug, seed.rawContent, {
          extraWidgets: [widget],
        });
        const resolvedSlug = resolveCreatedSlug(cloned, templateSlug);
        close();
        navigateToBoard(resolvedSlug);
      } else {
        const targetSlug = selectedExistingSlug || editable[0]?.slug || '';
        if (!targetSlug) throw new Error('Select a destination dashboard.');
        const updated = await dashboardNotes.appendWidgetToDashboard(targetSlug, widget);
        const resolvedSlug = resolveCreatedSlug(updated, targetSlug);
        close();
        navigateToBoard(resolvedSlug);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setError(message);
      throw err;
    }
  };

  return (
    <WidgetComposerDialog
      open
      onClose={close}
      mode="add"
      initialWql={initialQuery}
      subsetQuery={subsetQuery}
      targetLabel={targetLabel}
      executor={queryService}
      pageSources={getContextualPageSources()}
      rangeStart={rangeStart}
      rangeEnd={rangeEnd}
      preferredUnit={preferredUnit}
      onApply={persist}
      applyLabel="Add to dashboard"
      destination={
        <section>
          <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
            Destination
          </div>
          {loading ? (
            <p className="text-xs text-muted-foreground">Loading dashboards…</p>
          ) : (
            <div className="flex flex-col gap-2.5">
              {/* Clean 3-tab segmented destination selector */}
              <div
                className="grid grid-cols-3 gap-1 rounded-lg border border-border bg-muted/30 p-1"
                role="group"
                aria-label="Destination type"
              >
                <button
                  type="button"
                  disabled={editable.length === 0}
                  data-testid="dashboard-dest-existing"
                  aria-pressed={destTab === 'existing'}
                  onClick={() => handleSelectTab('existing')}
                  className={`inline-flex min-h-11 lg:min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
                    destTab === 'existing'
                      ? 'border border-border bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <LayoutDashboard className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Existing board</span>
                </button>
                <button
                  type="button"
                  data-testid={TEST_IDS.DASHBOARD_DEST_NEW}
                  aria-pressed={destTab === 'new'}
                  onClick={() => handleSelectTab('new')}
                  className={`inline-flex min-h-11 lg:min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    destTab === 'new'
                      ? 'border border-border bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">New board</span>
                </button>
                <button
                  type="button"
                  disabled={prebuilt.length === 0}
                  data-testid={TEST_IDS.DASHBOARD_DEST_CLONE}
                  aria-pressed={destTab === 'clone'}
                  onClick={() => handleSelectTab('clone')}
                  className={`inline-flex min-h-11 lg:min-h-9 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40 ${
                    destTab === 'clone'
                      ? 'border border-border bg-card text-foreground shadow-2xs'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">Clone prebuilt</span>
                </button>
              </div>

              {destTab === 'existing' && editable.length > 0 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose existing dashboard">
                  {editable.map((d) => (
                    <button
                      key={d.slug}
                      type="button"
                      aria-pressed={selectedExistingSlug === d.slug}
                      onClick={() => {
                        userInteractedRef.current = true;
                        setSelectedExistingSlug(d.slug);
                      }}
                      className={`min-h-11 lg:min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selectedExistingSlug === d.slug
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {d.title}
                    </button>
                  ))}
                </div>
              )}

              {destTab === 'new' && (
                <input
                  type="text"
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder={DEFAULT_DASHBOARD_TITLE}
                  aria-label="New dashboard title"
                  data-testid="dashboard-new-title"
                  className="min-h-11 lg:min-h-10 w-full sm:w-72 rounded-lg border border-field-border bg-card px-3 py-1.5 text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
                />
              )}

              {destTab === 'clone' && prebuilt.length > 0 && (
                <div className="flex flex-wrap gap-1.5" role="group" aria-label="Choose prebuilt dashboard">
                  {prebuilt.map((d) => (
                    <button
                      key={d.slug}
                      type="button"
                      aria-pressed={selectedCloneSlug === d.slug}
                      onClick={() => {
                        userInteractedRef.current = true;
                        setSelectedCloneSlug(d.slug);
                      }}
                      className={`min-h-11 lg:min-h-9 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                        selectedCloneSlug === d.slug
                          ? 'border-primary bg-primary/10 text-primary'
                          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground'
                      }`}
                    >
                      {d.title}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          {error && (
            <p role="alert" data-testid="dashboard-save-error" className="mt-2 font-mono text-xs text-destructive">
              Could not save: {error}
            </p>
          )}
        </section>
      }
    />
  );
}
