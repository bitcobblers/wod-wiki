import { notebookSlugFromId, type OverridePropertyKind } from '@bitcobblers/wod-wiki-core';
import {
  GLOBAL_OVERRIDE_SCOPE,
  type CanonicalPropertyInheritanceMode,
  type PropertyLayerEntry,
} from '@bitcobblers/wod-wiki-engine';
import { Button } from '@bitcobblers/wod-wiki-ui/primitives';
import { ArrowRight, Layers, Lock, ShieldAlert, Sparkles } from 'lucide-react';
import { TEST_IDS } from '@/lib/testIds';

export interface PropertyLayerStripProps {
  kind: OverridePropertyKind;
  slug: string;
  layers: readonly PropertyLayerEntry[];
  winningScope?: string;
  shadowedScopes?: readonly string[];
  inspectedScope?: string;
  scopedNotebookId?: string | null;
  rulePrecedence?: CanonicalPropertyInheritanceMode;
  busy?: boolean;
  onSelectScope: (scope: string) => void;
  onOverrideGlobally: () => void;
  onOpenOverrideSheet: () => void;
  onToggleRulePrecedence?: (nextMode: CanonicalPropertyInheritanceMode) => void;
  onRevertOverride?: (scope: string) => void;
}

export function describePropertyLayerSummary(
  layers: readonly PropertyLayerEntry[],
  rulePrecedence: CanonicalPropertyInheritanceMode,
): string {
  if (layers.length === 0) {
    return 'Using WOD Wiki default';
  }
  if (layers.length === 1) {
    const sole = layers[0]!;
    if (sole.tier === 'default' || sole.scope === 'notebook/defaults') {
      return 'Using WOD Wiki default';
    }
    if (sole.tier === 'global' || sole.scope === GLOBAL_OVERRIDE_SCOPE) {
      return 'Custom global definition';
    }
    if (sole.tier === 'feed-notebook' || sole.scope.startsWith('feed:')) {
      return 'Using feed definition';
    }
    return 'Using notebook definition';
  }
  return `${layers.length} layers · ${rulePrecedence === 'notebook-first' ? 'Notebook wins' : 'Global wins'}`;
}

function formatScopeLabel(layer: PropertyLayerEntry): string {
  if (layer.tier === 'default' || layer.scope === 'notebook/defaults') {
    return 'Default';
  }
  if (layer.tier === 'global' || layer.scope === GLOBAL_OVERRIDE_SCOPE) {
    return 'My Global Override';
  }
  if (layer.scope.startsWith('feed:')) {
    return `Feed: ${layer.scope.slice('feed:'.length)}`;
  }
  const nbSlug = notebookSlugFromId(layer.scope);
  return layer.tier === 'feed-notebook' ? `Feed Notebook: ${nbSlug}` : `Notebook: ${nbSlug}`;
}

export function PropertyLayerStrip({
  layers,
  winningScope,
  shadowedScopes = [],
  inspectedScope,
  scopedNotebookId,
  rulePrecedence = 'global-first',
  busy = false,
  onSelectScope,
  onOverrideGlobally,
  onOpenOverrideSheet,
  onToggleRulePrecedence,
  onRevertOverride,
}: PropertyLayerStripProps) {
  const activeLayer = layers.find((l) => l.scope === inspectedScope) ?? layers.find((l) => l.active);
  const hasGlobalOverride = layers.some((l) => l.scope === GLOBAL_OVERRIDE_SCOPE);
  const isInspectingReadOnly = Boolean(activeLayer?.readOnly);
  const isShadowingNotebook =
    winningScope === GLOBAL_OVERRIDE_SCOPE && shadowedScopes.length > 0;
  const shadowedLabel = shadowedScopes
    .map((s) => (s.startsWith('feed:') ? s.slice('feed:'.length) : notebookSlugFromId(s)))
    .join(', ');

  return (
    <section
      aria-label="Property override layers"
      data-testid={TEST_IDS.PROPERTY_LAYER_STRIP}
      className="rounded-xl border border-border bg-card p-3.5 sm:p-4 space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
          <Layers className="size-4 text-primary shrink-0" aria-hidden="true" />
          <span>Rule Layers</span>
          <span className="text-muted-foreground font-normal">
            {describePropertyLayerSummary(layers, rulePrecedence)}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!hasGlobalOverride && (
            <Button
              type="button"
              size="sm"
              variant="default"
              disabled={busy}
              onClick={onOverrideGlobally}
              data-testid={TEST_IDS.PROPERTY_LAYER_OVERRIDE_GLOBAL}
              className="max-lg:min-h-11 text-xs"
            >
              <Sparkles className="size-3.5 mr-1.5" aria-hidden="true" />
              Override globally
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={onOpenOverrideSheet}
            data-testid={TEST_IDS.PROPERTY_LAYER_OVERRIDE_NOTEBOOK}
            className="max-lg:min-h-11 text-xs"
          >
            Override in notebook…
          </Button>
        </div>
      </div>

      {layers.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="tablist" aria-label="Defined rule layers">
          {layers.map((layer, index) => {
            const isInspected = layer.scope === (inspectedScope ?? winningScope);
            const isWinning = layer.scope === winningScope;
            return (
              <div key={layer.scope} className="inline-flex items-center gap-1.5">
                {index > 0 && (
                  <ArrowRight className="size-3.5 text-muted-foreground shrink-0" aria-hidden="true" />
                )}
                <button
                  type="button"
                  role="tab"
                  aria-selected={isInspected}
                  disabled={busy}
                  onClick={() => onSelectScope(layer.scope)}
                  data-testid={`${TEST_IDS.PROPERTY_LAYER_PILL_PREFIX}${layer.scope}`}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 max-lg:min-h-11 text-xs font-medium transition-colors ${
                    isInspected
                      ? 'border-primary bg-primary/10 text-primary'
                      : 'border-border bg-background text-foreground hover:border-foreground'
                  }`}
                >
                  {layer.readOnly && <Lock className="size-3 text-muted-foreground shrink-0" aria-hidden="true" />}
                  <span>{formatScopeLabel(layer)}</span>
                  {isWinning && (
                    <span className="rounded-full bg-success/15 text-success px-2 py-0.5 font-mono text-xs">
                      Active
                    </span>
                  )}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {(isInspectingReadOnly || isShadowingNotebook || (activeLayer && !activeLayer.readOnly && layers.length > 1 && onRevertOverride)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2.5 text-xs">
          <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
            {isInspectingReadOnly && (
              <span>
                {activeLayer?.tier === 'feed-notebook'
                  ? 'Subscribed feed definition (read-only). Create a Global or Notebook override to customize without changing the feed.'
                  : 'Built-in WOD Wiki default (read-only). Create a Global Override to apply your rules across all notebooks.'}
              </span>
            )}
            {isShadowingNotebook && (
              <span className="inline-flex items-center gap-1.5 rounded-md border border-warning/40 bg-warning/10 px-2.5 py-1 text-xs text-warning">
                <ShieldAlert className="size-3.5 shrink-0" aria-hidden="true" />
                <span>Shadowing {shadowedLabel} rule</span>
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {scopedNotebookId && onToggleRulePrecedence && (isShadowingNotebook || rulePrecedence === 'notebook-first') && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() =>
                  onToggleRulePrecedence(
                    rulePrecedence === 'notebook-first' ? 'global-first' : 'notebook-first',
                  )
                }
                data-testid={TEST_IDS.PROPERTY_LAYER_PRECEDENCE_TOGGLE}
                className="max-lg:min-h-11 text-xs"
              >
                {rulePrecedence === 'notebook-first'
                  ? 'Use My Global Rule'
                  : 'Use Notebook Rule'}
              </Button>
            )}
            {activeLayer && !activeLayer.readOnly && layers.length > 1 && onRevertOverride && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => onRevertOverride(activeLayer.scope)}
                className="max-lg:min-h-11 text-xs text-destructive hover:text-destructive"
              >
                Revert this layer
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
