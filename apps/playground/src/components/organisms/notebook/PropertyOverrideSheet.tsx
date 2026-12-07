import { useCallback, useEffect, useState, type SyntheticEvent } from 'react';
import {
  isNonPublishableNotebook,
  isPublishableNotebookLanding,
  notebookSlugFromId,
  toNotebookId,
  type NotebookId,
  type OverridePropertyKind,
} from '@bitcobblers/wod-wiki-core';
import {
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
import { X } from 'lucide-react';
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
}

interface TargetNotebookItem {
  id: NotebookId;
  slug: string;
  title: string;
  hasExistingOverride: boolean;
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
}: PropertyOverrideSheetProps) {
  const activeStorage = storageOverride ?? storage;
  const [targets, setTargets] = useState<TargetNotebookItem[]>([]);
  const [customHasOverride, setCustomHasOverride] = useState(false);
  const [newNotebookName, setNewNotebookName] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadTargets = useCallback(
    async (isCancelled?: () => boolean) => {
      try {
        const [allNotes, overrides] = await Promise.all([
          activeStorage.readonly('notes').getAll(),
          listScopedPropertyOverrides(activeStorage, { kind, slug }),
        ]);
        if (isCancelled?.()) return;
        const overriddenNotebooks = new Set(overrides.map((o) => o.notebookId));
        setCustomHasOverride(overriddenNotebooks.has('notebook/custom'));

        const rows: TargetNotebookItem[] = [];
        const seen = new Set<string>(['notebook/custom']);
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
      } catch {
        // Ignore transient errors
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
      if (targetNotebookId === 'notebook/custom') {
        setCustomHasOverride(true);
      } else {
        setTargets((prev) =>
          prev.map((nb) => (nb.id === targetNotebookId ? { ...nb, hasExistingOverride: true } : nb)),
        );
      }
      toast({
        title: 'Override saved',
        description:
          targetNotebookId === 'notebook/custom'
            ? `Saved '${slug}' to your personal Custom runtime.`
            : `Scoped '${slug}' override to ${targetNotebookId}.`,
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
      if (targetNotebookId === 'notebook/custom') {
        setCustomHasOverride(false);
      } else {
        setTargets((prev) =>
          prev.map((nb) => (nb.id === targetNotebookId ? { ...nb, hasExistingOverride: false } : nb)),
        );
      }
      toast({
        title: 'Override removed',
        description:
          targetNotebookId === 'notebook/custom'
            ? `Removed '${slug}' override from your personal Custom runtime.`
            : `Removed '${slug}' override from ${targetNotebookId}.`,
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
      <DrawerBackdrop className="bg-black/30" />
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
            <DrawerDescription className="font-mono text-[11px] text-muted-foreground">
              Canonical slug: {slug}
            </DrawerDescription>
          </div>
          <DrawerClose
            aria-label="Close override sheet"
            className="min-h-9 min-w-9 h-auto w-auto p-0 inline-flex items-center justify-center rounded-md border border-border bg-transparent text-xs font-mono text-muted-foreground hover:text-foreground"
          >
            <X className="size-3.5" aria-hidden="true" />
          </DrawerClose>
        </div>

        <div className="space-y-2">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Personal Runtime
          </span>
          <div className="flex items-stretch gap-2">
            <button
              type="button"
              disabled={busy}
              aria-pressed={customHasOverride}
              onClick={() =>
                void (customHasOverride
                  ? handleRemoveTarget('notebook/custom')
                  : handleSelectTarget('notebook/custom'))
              }
              data-testid="override-target-notebook/custom"
              className="flex-1 min-h-12 text-left rounded-lg border border-border bg-muted/30 hover:border-foreground p-3.5 transition-colors flex items-center justify-between gap-3"
            >
              <div className="space-y-0.5">
                <div className="text-xs font-semibold">My Custom Runtime (notebook/custom)</div>
                <div className="text-[11px] text-muted-foreground">
                  {customHasOverride
                    ? 'Active personal override on this slug. Click to remove and revert to defaults.'
                    : 'Processes workouts in your personal runtime using this definition on the same canonical slug.'}
                </div>
              </div>
              {customHasOverride ? (
                <span className="shrink-0 rounded-full bg-success/15 text-success px-2.5 py-0.5 font-mono text-[10px] uppercase tracking-wider">
                  Active
                </span>
              ) : (
                <span className="shrink-0 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[10px] text-foreground">
                  Save override
                </span>
              )}
            </button>
            {customHasOverride && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => void handleRemoveTarget('notebook/custom')}
                aria-label="Remove personal Custom runtime override"
                data-testid={TEST_IDS.OVERRIDE_REMOVE_CUSTOM}
                className="shrink-0 min-h-12 px-3 text-xs text-destructive hover:text-destructive"
              >
                Remove
              </Button>
            )}
          </div>
        </div>

        <div className="space-y-2 border-t border-border pt-4">
          <span className="font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            Shared User Notebooks (Promoted on Publish)
          </span>

          {targets.length > 0 && (
            <div className="space-y-1.5">
              {targets.map((nb) => (
                <div key={nb.id} className="flex items-stretch gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    aria-pressed={nb.hasExistingOverride}
                    onClick={() =>
                      void (nb.hasExistingOverride
                        ? handleRemoveTarget(nb.id)
                        : handleSelectTarget(nb.id))
                    }
                    data-testid={`override-target-${nb.id}`}
                    className="flex-1 min-h-11 text-left rounded-lg border border-border hover:border-foreground px-3.5 py-2.5 transition-colors flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-medium">{nb.title}</div>
                      <div className="font-mono text-[10px] text-muted-foreground">notebook/{nb.slug}</div>
                    </div>
                    {nb.hasExistingOverride ? (
                      <span className="shrink-0 rounded-full bg-primary/10 text-primary px-2.5 py-0.5 font-mono text-[11px] uppercase tracking-wider">
                        Overridden
                      </span>
                    ) : (
                      <span className="shrink-0 rounded-full border border-border bg-background px-2.5 py-0.5 font-mono text-[10px] text-foreground">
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
                aria-label="New shared Notebook name"
                aria-invalid={Boolean(formError)}
                data-testid="override-new-notebook-input"
                className="min-h-11 h-11 flex-1 text-xs"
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
