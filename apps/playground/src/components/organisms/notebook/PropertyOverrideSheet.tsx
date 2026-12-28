import { useCallback, useEffect, useRef, useState, type SyntheticEvent } from 'react';
import {
  isNonPublishableNotebook,
  isPublishableNotebookLanding,
  notebookSlugFromId,
  toNotebookId,
  type NotebookId,
  type OverridePropertyKind,
} from '@bitcobblers/wod-wiki-core';
import {
  GLOBAL_OVERRIDE_SCOPE,
  createUserNotebookLanding,
  deleteScopedPropertyOverride,
  listScopedPropertyOverrides,
  saveScopedPropertyOverride,
} from '@bitcobblers/wod-wiki-engine';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';
import {
  Button,
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  Input,
} from '@bitcobblers/wod-wiki-ui/primitives';
import { Lock, X } from 'lucide-react';
import { storage } from '@/hooks/useBrowserServices';
import { toast } from '@/hooks/use-toast';
import { TEST_IDS } from '@/lib/testIds';

export interface PropertyOverrideSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  kind: OverridePropertyKind;
  slug: string;
  label: string;
  rawContent: string;
  storageOverride?: IStorage;
  onSaved?: (targetNotebookId: string) => void;
  onRemoved?: (targetNotebookId: string) => void;
  onInspectScope?: (scope: string) => void;
}

interface TargetNotebookItem {
  id: NotebookId;
  slug: string;
  title: string;
  hasExistingOverride: boolean;
}

interface FeedInheritedItem {
  scope: string;
  label: string;
  feedSourceId?: string;
}

export function PropertyOverrideSheet({
  open,
  onOpenChange,
  kind,
  slug,
  label,
  rawContent,
  storageOverride,
  onSaved,
  onRemoved,
  onInspectScope,
}: PropertyOverrideSheetProps) {
  const activeStorage = storageOverride ?? storage;
  const [targets, setTargets] = useState<TargetNotebookItem[]>([]);
  const [feedInherited, setFeedInherited] = useState<FeedInheritedItem[]>([]);
  const [customHasOverride, setCustomHasOverride] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const wasOpenRef = useRef(false);

  // Capture trigger focus on open and restore it on close so focus does not
  // fall back to the first mobile nav button (WW-358).
  useEffect(() => {
    if (open && !wasOpenRef.current) {
      const active = document.activeElement;
      returnFocusRef.current = active instanceof HTMLElement ? active : null;
    } else if (!open && wasOpenRef.current) {
      const target = returnFocusRef.current;
      returnFocusRef.current = null;
      if (target) {
        const restore = () => {
          if (target.isConnected && typeof target.focus === 'function') {
            target.focus({ preventScroll: true });
          }
        };
        if (typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function') {
          window.requestAnimationFrame(restore);
        } else {
          queueMicrotask(restore);
        }
      }
    }
    wasOpenRef.current = open;
  }, [open]);

  const loadTargets = useCallback(
    async (isCancelled?: () => boolean) => {
      setLoadError(null);
      try {
        const [allNotes, overrides] = await Promise.all([
          activeStorage.readonly('notes').getAll(),
          listScopedPropertyOverrides(activeStorage, { kind, slug }),
        ]);
        if (isCancelled?.()) return;
        const overriddenNotebooks = new Set(overrides.map((o) => o.notebookId));
        setCustomHasOverride(overriddenNotebooks.has(GLOBAL_OVERRIDE_SCOPE));

        const feedItems: FeedInheritedItem[] = [];
        for (const ov of overrides) {
          if (ov.seedOrigin === 'seed' || ov.feedSourceId || ov.notebookId.startsWith('feed:')) {
            if (ov.notebookId === 'notebook/defaults') continue;
            const labelText = ov.notebookId.startsWith('feed:')
              ? `Feed: ${ov.notebookId.slice('feed:'.length)}`
              : `Subscribed Notebook: ${notebookSlugFromId(ov.notebookId)}`;
            feedItems.push({
              scope: ov.notebookId,
              label: labelText,
              feedSourceId: ov.feedSourceId,
            });
          }
        }
        setFeedInherited(feedItems);

        const rows: TargetNotebookItem[] = [];
        const seen = new Set<string>([GLOBAL_OVERRIDE_SCOPE]);
        for (const n of allNotes) {
          const isTargetNotebook =
            isPublishableNotebookLanding(n) ||
            (n.id.startsWith('notebook/') &&
              n.type === 'notebook' &&
              !isNonPublishableNotebook(n.id) &&
              n.feedOrigin !== 'feed' &&
              n.seedOrigin !== 'seed');
          if (isTargetNotebook) {
            const nbId = toNotebookId(n.id);
            if (seen.has(nbId)) continue;
            seen.add(nbId);
            rows.push({
              id: nbId,
              slug: notebookSlugFromId(nbId),
              title: n.title || notebookSlugFromId(nbId),
              hasExistingOverride: overriddenNotebooks.has(nbId),
            });
          }
        }
        setTargets(rows);
      } catch (err) {
        if (!isCancelled?.()) {
          setLoadError(err instanceof Error ? err.message : 'Could not load notebooks.');
        }
      }
    },
    [activeStorage, kind, slug],
  );

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setFormError(null);
    void loadTargets(() => cancelled);
    return () => {
      cancelled = true;
    };
  }, [open, loadTargets]);

  const handleSelectTarget = async (targetNotebookId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await saveScopedPropertyOverride(activeStorage, {
        targetNotebookId,
        kind,
        slug,
        rawContent,
        title: label,
      });
      if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
        setCustomHasOverride(true);
      } else {
        setTargets((prev) =>
          prev.map((nb) => (nb.id === targetNotebookId ? { ...nb, hasExistingOverride: true } : nb)),
        );
      }
      toast({
        title: 'Override saved',
        description:
          targetNotebookId === GLOBAL_OVERRIDE_SCOPE
            ? `Saved '${slug}' to My Global Overrides.`
            : `Saved '${slug}' override to ${notebookSlugFromId(targetNotebookId)}.`,
      });
      onSaved?.(targetNotebookId);
      onOpenChange(false);
    } catch (err) {
      toast({
        title: 'Could not save override',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveTarget = async (targetNotebookId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await deleteScopedPropertyOverride(activeStorage, {
        targetNotebookId,
        kind,
        slug,
      });
      if (targetNotebookId === GLOBAL_OVERRIDE_SCOPE) {
        setCustomHasOverride(false);
      } else {
        setTargets((prev) =>
          prev.map((nb) => (nb.id === targetNotebookId ? { ...nb, hasExistingOverride: false } : nb)),
        );
      }
      toast({
        title: 'Override removed',
        description:
          targetNotebookId === GLOBAL_OVERRIDE_SCOPE
            ? `Removed '${slug}' from My Global Overrides.`
            : `Removed '${slug}' override from ${notebookSlugFromId(targetNotebookId)}.`,
      });
      onRemoved?.(targetNotebookId);
      onOpenChange(false);
    } catch (err) {
      toast({
        title: 'Could not remove override',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAndOverride = async (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmed = newNotebookName.trim();
    if (busy) return;
    if (!trimmed) {
      setFormError('Enter a new notebook name, or select a scope above to save.');
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      const nbId = await createUserNotebookLanding(activeStorage, trimmed);
      setNewNotebookName('');
      setBusy(false);
      await handleSelectTarget(nbId);
    } catch (err) {
      setBusy(false);
      toast({
        title: 'Could not create Notebook',
        description: err instanceof Error ? err.message : String(err),
        variant: 'destructive',
      });
    }
  };

  return (
    <Drawer open={open} onOpenChange={onOpenChange}>
      <DrawerBackdrop className="bg-background/80 backdrop-blur-[1px]" />
      <DrawerContent
        initialFocus="content"
        aria-label={`Override ${label}`}
        data-testid="property-override-sheet"
        className="w-full lg:max-w-md max-h-[85dvh] overflow-y-auto rounded-t-xl border border-border bg-card text-foreground p-5 sm:p-6 space-y-5"
      >
        <div aria-hidden="true" className="mx-auto h-1 w-10 rounded-full bg-border lg:hidden" />

        <div className="flex items-start justify-between gap-3 border-b border-border pb-3.5">
          <div className="space-y-0.5">
            <DrawerTitle className="text-sm font-semibold tracking-tight">
              Override {label}
            </DrawerTitle>
            <DrawerDescription className="font-mono text-xs text-muted-foreground">
              Slug: {slug}
            </DrawerDescription>
          </div>
          <DrawerClose
            aria-label="Close override sheet"
            className="min-h-11 min-w-11 lg:min-h-9 lg:min-w-9 h-auto w-auto p-0 inline-flex items-center justify-center rounded-md border border-border bg-transparent text-xs font-mono text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </DrawerClose>
        </div>

        {loadError && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {loadError}
          </p>
        )}

        <div className="space-y-2">
          <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Global Personal Layer
          </span>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              disabled={busy}
              aria-pressed={customHasOverride}
              aria-label={customHasOverride ? 'Update global override' : 'Save global override'}
              onClick={() => void handleSelectTarget(GLOBAL_OVERRIDE_SCOPE)}
              data-testid="override-target-notebook/custom"
              className="flex-1 min-h-12 text-left rounded-lg border border-border bg-muted/30 hover:border-foreground p-3.5 transition-colors flex items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold">My Global Override</div>
                <div className="text-xs text-muted-foreground">
                  {customHasOverride
                    ? 'Active across all notebooks. Click to update with current edits.'
                    : 'Applies across all your notebooks, overriding defaults and subscribed feeds.'}
                </div>
              </div>
              {customHasOverride ? (
                <span className="shrink-0 rounded-full bg-success/15 text-success px-2.5 py-0.5 font-mono text-xs uppercase tracking-wider">
                  Update override
                </span>
              ) : (
                <span className="shrink-0 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-xs text-foreground">
                  Save override
                </span>
              )}
            </button>
            {customHasOverride && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleRemoveTarget(GLOBAL_OVERRIDE_SCOPE)}
                aria-label="Remove Global Override"
                data-testid={TEST_IDS.OVERRIDE_REMOVE_CUSTOM}
                className="shrink-0 min-h-12 px-3 text-xs text-destructive hover:text-destructive"
              >
                Remove
              </Button>
            )}
          </div>
        </div>

        {feedInherited.length > 0 && (
          <div className="space-y-2 border-t border-border pt-4">
            <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
              Inherited from Subscribed Feeds
            </span>
            <div className="space-y-1.5">
              {feedInherited.map((item) => (
                <div
                  key={item.scope}
                  className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <Lock className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                    <span className="truncate font-medium">{item.label}</span>
                  </div>
                  {onInspectScope && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onInspectScope(item.scope);
                        onOpenChange(false);
                      }}
                      className="max-lg:min-h-11 text-xs shrink-0"
                    >
                      Inspect
                    </Button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="space-y-2 border-t border-border pt-4">
          <span className="font-mono text-xs uppercase tracking-wider text-muted-foreground">
            Notebook Overrides
          </span>
          <p className="text-xs text-muted-foreground">
            Applies only inside that notebook and travels with it if published.
          </p>

          {targets.length > 0 && (
            <div className="space-y-1.5">
              {targets.map((nb) => (
                <div key={nb.id} className="flex items-stretch gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={nb.hasExistingOverride}
                    aria-label={nb.hasExistingOverride ? `Update override in ${nb.title}` : `Save override in ${nb.title}`}
                    onClick={() => void handleSelectTarget(nb.id)}
                    data-testid={`override-target-${nb.id}`}
                    className="flex-1 min-h-11 text-left rounded-lg border border-border hover:border-foreground px-3.5 py-2.5 transition-colors flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-medium">{nb.title}</div>
                      <div className="font-mono text-xs text-muted-foreground">notebook/{nb.slug}</div>
                    </div>
                    {nb.hasExistingOverride ? (
                      <span className="shrink-0 rounded-full bg-primary/10 text-primary px-2.5 py-0.5 font-mono text-xs uppercase tracking-wider">
                        Update override
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-xs text-foreground">
                        Save override
                      </span>
                    )}
                  </button>
                  {nb.hasExistingOverride && (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={busy}
                      onClick={() => void handleRemoveTarget(nb.id)}
                      aria-label={`Remove override in ${nb.title}`}
                      data-testid={`override-remove-${nb.id}`}
                      className="shrink-0 min-h-11 px-3 text-xs text-destructive hover:text-destructive"
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}

          <form onSubmit={(e) => void handleCreateAndOverride(e)} className="space-y-1.5 pt-1">
            <div className="flex items-center gap-2">
              <Input
                type="text"
                value={newNotebookName}
                onValueChange={(next) => {
                  setNewNotebookName(next);
                  if (formError) setFormError(null);
                }}
                placeholder="Override in new Notebook..."
                aria-label="New Notebook name"
                aria-invalid={Boolean(formError)}
                data-testid="override-new-notebook-input"
                className="min-h-11 h-11 flex-1 text-base lg:text-xs"
              />
              <Button
                type="submit"
                disabled={busy}
                data-testid="override-new-notebook-submit"
                className="min-h-11 px-3.5 text-xs shrink-0"
              >
                Create &amp; Save
              </Button>
            </div>
            {formError && (
              <p role="alert" data-testid={TEST_IDS.OVERRIDE_FORM_ERROR} className="text-xs text-destructive">
                {formError}
              </p>
            )}
          </form>
        </div>
      </DrawerContent>
    </Drawer>
  );
}
