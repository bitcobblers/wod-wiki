/**
 * QueryToDashboardDialog — Calm 2-step Explorer / Stream / Note Query Block "Add to dashboard" flow.
 *
 * Mirrors `AddToDashboardSheet` so every "Add to dashboard" entrypoint across the app shares
 * the same progressive rhythm:
 *  - Step 1 ("Shape Widget"): Live Preview + Simple/Advanced `<QueryObjectBuilder density="studio" />`
 *    (suppressing generic quick recipes when seeded from a live Explorer query so the user's
 *    crafted query is preserved, with a 1-click "Reset to Explorer query" link if edited).
 *  - Step 2 ("Choose Dashboard Destination"): Clean 3-tab destination selector
 *    (Existing board | New board | Clone prebuilt) with async `useDashboardList()` race protection.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Copy, LayoutDashboard, Plus, RotateCcw } from 'lucide-react';
import {
  EditorDialog,
  QueryObjectBuilder,
  type QueryObjectValidationState,
} from '@bitcobblers/wod-wiki-ui';
import {
  dashboardSlug,
  DEFAULT_DASHBOARD_TITLE,
  parseDocument,
  parseQuery,
  parseQueryBlock,
  queryBlockAttributes,
  queryBlockToDocumentText,
  serializeQueryBlock,
  type QueryBlockObject,
  type WidgetSpec,
} from '@bitcobblers/wod-wiki-wql';
import { useOptionalNavigate } from '@/hooks/useOptionalNavigate';
import { parseFrontmatter } from '@/lib/frontmatter';
import { getContextualPageSources, queryService } from '@/services/queryService';
import { TEST_IDS } from '@/lib/testIds';
import { dashboardNotes, usePrebuiltDashboardSeeds } from '../../services/dashboardNotes';
import { useDashboardList } from '../../hooks/useDashboards';
import { dashboardViewPath } from '../../lib/routes';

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

function isSeedValid(obj: QueryBlockObject): boolean {
  if (obj.error) return false;
  const compiled = queryBlockToDocumentText(obj).trim();
  if (!compiled) return false;
  const doc = parseDocument(compiled);
  if (!doc.doc.degenerate && doc.doc.assignments.length > 0) {
    return doc.diagnostics.length === 0;
  }
  return !parseQuery(compiled).error;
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

  const seedObject = useMemo(() => parseQueryBlock(initialQuery), [initialQuery]);
  const seededFromQuery = initialQuery.trim().length > 0;

  const [step, setStep] = useState<1 | 2>(1);
  const [draftObj, setDraftObj] = useState<QueryBlockObject>(() => seedObject);
  const [validation, setValidation] = useState<QueryObjectValidationState>(() => ({
    valid: isSeedValid(seedObject),
    error: seedObject.error,
  }));

  const isEditedFromSeed = useMemo(
    () => seededFromQuery && serializeQueryBlock(draftObj) !== serializeQueryBlock(seedObject),
    [seededFromQuery, draftObj, seedObject],
  );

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
  const [saving, setSaving] = useState(false);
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

  const handleCommit = async () => {
    if (saving || !validation.valid) return;
    const compiled = queryBlockToDocumentText(draftObj).trim();
    if (!compiled || !isSeedValid(draftObj)) return;

    setSaving(true);
    setError(null);
    const derivedAttrs = queryBlockAttributes(draftObj).attributes;
    const widget: WidgetSpec = {
      title: draftObj.title?.trim() || undefined,
      question: draftObj.description?.trim() || undefined,
      type:
        draftObj.view === 'table' && !draftObj.rawViewType
          ? ''
          : draftObj.rawViewType ?? draftObj.view,
      spanCols: typeof draftObj.span === 'number' ? draftObj.span : undefined,
      spanFull: draftObj.span === 'full' ? true : undefined,
      wql: compiled,
      queryObject: draftObj,
      attributes: Object.keys(derivedAttrs).length > 0 ? derivedAttrs : undefined,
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
    } finally {
      setSaving(false);
    }
  };

  const compiledPreview = useMemo(() => queryBlockToDocumentText(draftObj).trim(), [draftObj]);

  return (
    <EditorDialog
      open
      onClose={close}
      presentation="sheet"
      title={step === 1 ? 'Add widget to dashboard' : 'Choose dashboard destination'}
      description={
        step === 1
          ? 'Preview and fine-tune how this widget looks, then pick which dashboard to save it to.'
          : 'Save to an existing vault board, clone a prebuilt template, or start a new board.'
      }
      footer={
        <>
          {step === 2 ? (
            <button
              type="button"
              data-testid={TEST_IDS.ADD_DASHBOARD_STEP_BACK}
              onClick={() => setStep(1)}
              className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Back
            </button>
          ) : isEditedFromSeed ? (
            <button
              type="button"
              data-testid={TEST_IDS.QUERY_DIALOG_RESET_SEED}
              onClick={() => setDraftObj(seedObject)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
            >
              <RotateCcw className="size-3.5" aria-hidden="true" />
              Reset to Explorer query
            </button>
          ) : null}
          <div className="flex-1" />
          <button
            type="button"
            onClick={close}
            className="min-h-11 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
          >
            Cancel
          </button>
          {step === 1 ? (
            <button
              type="button"
              disabled={!validation.valid}
              title={validation.error}
              data-testid={TEST_IDS.ADD_DASHBOARD_STEP_NEXT}
              onClick={() => setStep(2)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
            >
              <span>Choose board</span>
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid={TEST_IDS.WIDGET_COMPOSER_APPLY}
              disabled={!validation.valid || saving}
              title={validation.error}
              onClick={() => void handleCommit()}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg bg-primary px-4 text-xs font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 transition-colors"
            >
              <Plus className="size-3.5" aria-hidden="true" />
              <span>
                {saving
                  ? 'Saving…'
                  : destTab === 'new'
                    ? 'Create dashboard'
                    : 'Add to dashboard'}
              </span>
            </button>
          )}
        </>
      }
    >
      {step === 1 ? (
        <QueryObjectBuilder
          density="studio"
          value={draftObj}
          onChange={setDraftObj}
          recipes={seededFromQuery ? [] : undefined}
          targetLabel={targetLabel}
          subsetQuery={subsetQuery}
          executor={queryService}
          pageSources={getContextualPageSources()}
          rangeStart={rangeStart}
          rangeEnd={rangeEnd}
          preferredUnit={preferredUnit}
          onValidationChange={setValidation}
        />
      ) : (
        <div className="space-y-4">
          {/* Compact widget summary card */}
          <div className="rounded-xl border border-border bg-muted/20 px-3.5 py-2.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground truncate">
                {draftObj.title?.trim() || 'Untitled widget'}
              </span>
              <span className="shrink-0 rounded-full border border-border bg-card px-2 py-0.5 font-mono text-xs text-muted-foreground">
                {draftObj.view || 'table'}
              </span>
            </div>
            {compiledPreview && (
              <code className="mt-1.5 block truncate font-mono text-xs text-muted-foreground">
                {compiledPreview}
              </code>
            )}
          </div>

          <section>
            <div className="mb-1.5 text-xs font-semibold tracking-wide text-muted-foreground">
              Destination
            </div>
            {loading ? (
              <p className="text-xs text-muted-foreground">Loading dashboards…</p>
            ) : (
              <div className="flex flex-col gap-3">
                <div
                  className="grid grid-cols-1 gap-2 sm:grid-cols-3"
                  role="group"
                  aria-label="Destination type"
                >
                  <button
                    type="button"
                    disabled={editable.length === 0}
                    data-testid={TEST_IDS.DASHBOARD_DEST_EXISTING}
                    aria-pressed={destTab === 'existing'}
                    onClick={() => handleSelectTab('existing')}
                    className={`min-h-11 rounded-xl border p-3 text-left transition-colors disabled:opacity-40 ${
                      destTab === 'existing'
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <LayoutDashboard className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Existing board</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {editable.length} editable board{editable.length === 1 ? '' : 's'}
                    </div>
                  </button>

                  <button
                    type="button"
                    data-testid={TEST_IDS.DASHBOARD_DEST_NEW}
                    aria-pressed={destTab === 'new'}
                    onClick={() => handleSelectTab('new')}
                    className={`min-h-11 rounded-xl border p-3 text-left transition-colors ${
                      destTab === 'new'
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Plus className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>New board</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      Start a new vault dashboard
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={prebuilt.length === 0}
                    data-testid={TEST_IDS.DASHBOARD_DEST_CLONE}
                    aria-pressed={destTab === 'clone'}
                    onClick={() => handleSelectTab('clone')}
                    className={`min-h-11 rounded-xl border p-3 text-left transition-colors disabled:opacity-40 ${
                      destTab === 'clone'
                        ? 'border-primary bg-primary/10 text-foreground'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 text-xs font-semibold">
                      <Copy className="size-3.5 shrink-0" aria-hidden="true" />
                      <span>Clone prebuilt</span>
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {prebuilt.length} template{prebuilt.length === 1 ? '' : 's'}
                    </div>
                  </button>
                </div>

                {destTab === 'existing' && editable.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                      Select dashboard
                    </span>
                    <div
                      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                      role="group"
                      aria-label="Choose existing dashboard"
                    >
                      {editable.map((d) => (
                        <button
                          key={d.slug}
                          type="button"
                          aria-pressed={selectedExistingSlug === d.slug}
                          onClick={() => {
                            userInteractedRef.current = true;
                            setSelectedExistingSlug(d.slug);
                          }}
                          className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                            selectedExistingSlug === d.slug
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-card text-foreground hover:bg-muted'
                          }`}
                        >
                          {d.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {destTab === 'new' && (
                  <label className="flex flex-col gap-1">
                    <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                      New dashboard title
                    </span>
                    <input
                      type="text"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                      placeholder={DEFAULT_DASHBOARD_TITLE}
                      aria-label="New dashboard title"
                      data-testid={TEST_IDS.DASHBOARD_NEW_TITLE}
                      className="min-h-11 lg:min-h-10 w-full sm:w-80 rounded-lg border border-field-border bg-card px-3 py-1.5 text-sm max-lg:text-base text-foreground placeholder:text-field-placeholder focus:outline-none focus:border-primary"
                    />
                  </label>
                )}

                {destTab === 'clone' && prebuilt.length > 0 && (
                  <div className="space-y-1.5">
                    <span className="text-xs font-semibold tracking-wide text-muted-foreground">
                      Select prebuilt template to clone
                    </span>
                    <div
                      className="grid grid-cols-1 gap-2 sm:grid-cols-2"
                      role="group"
                      aria-label="Choose prebuilt dashboard"
                    >
                      {prebuilt.map((d) => (
                        <button
                          key={d.slug}
                          type="button"
                          aria-pressed={selectedCloneSlug === d.slug}
                          onClick={() => {
                            userInteractedRef.current = true;
                            setSelectedCloneSlug(d.slug);
                          }}
                          className={`min-h-11 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors ${
                            selectedCloneSlug === d.slug
                              ? 'border-primary bg-primary/10 text-primary'
                              : 'border-border bg-card text-foreground hover:bg-muted'
                          }`}
                        >
                          {d.title}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )}
            {error && (
              <p
                role="alert"
                data-testid="dashboard-save-error"
                className="mt-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 font-mono text-xs text-destructive"
              >
                Could not save: {error}
              </p>
            )}
          </section>
        </div>
      )}
    </EditorDialog>
  );
}
