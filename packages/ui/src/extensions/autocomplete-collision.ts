import { completionStatus, currentCompletions } from "@codemirror/autocomplete";
import { EditorView, ViewPlugin } from "@codemirror/view";
import type { ViewUpdate } from "@codemirror/view";
import type { Extension } from "@codemirror/state";

export interface Rect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
  readonly width: number;
  readonly height: number;
}

export interface AutocompletePlacementOverride {
  readonly top?: number;
  readonly left?: number;
  readonly maxHeight?: number;
}

const DEFAULT_MARGIN_PX = 6;
const MIN_COMFORTABLE_TOOLTIP_HEIGHT_PX = 60;
const MAX_PASSES_PER_FRAME = 2;
const ADJUSTED_ATTR = "data-wod-collision-adjusted";

export function rectsIntersect(a: Rect, b: Rect): boolean {
  return (
    a.width > 0 &&
    a.height > 0 &&
    b.width > 0 &&
    b.height > 0 &&
    a.left < b.right &&
    a.right > b.left &&
    a.top < b.bottom &&
    a.bottom > b.top
  );
}

/**
 * Pure projection of an `AutocompletePlacementOverride` onto a tooltip `Rect`.
 */
export function applyOverrideToRect(
  tooltip: Rect,
  override: AutocompletePlacementOverride | null,
): Rect {
  if (!override) return tooltip;
  const left = override.left ?? tooltip.left;
  const top = override.top ?? tooltip.top;
  const height =
    override.maxHeight !== undefined
      ? Math.min(tooltip.height, Math.max(0, override.maxHeight))
      : tooltip.height;
  return {
    left,
    top,
    right: left + tooltip.width,
    bottom: top + height,
    width: tooltip.width,
    height,
  };
}

function clampHorizontalLeft(
  tooltip: Rect,
  viewport: Rect,
  margin: number,
): number | undefined {
  const minLeft = viewport.left + margin;
  const maxLeft = Math.max(minLeft, viewport.right - margin - tooltip.width);
  const clamped = Math.min(Math.max(tooltip.left, minLeft), maxLeft);
  return Math.abs(clamped - tooltip.left) > 0.5 ? clamped : undefined;
}

/**
 * Pure collision-avoidance solver for CodeMirror autocomplete tooltips overlapping
 * an interactive obstacle (such as `.cm-wod-exit-block-btn` on the closing fence bar).
 *
 * Priority order when `tooltip` intersects `obstacle`:
 * 1. Below `obstacle.bottom + margin` if full tooltip fits inside viewport.
 * 2. Above `cursor.top - margin` if full tooltip fits inside viewport without hitting obstacle.
 * 3. Horizontally left of `obstacle.left - margin` if full tooltip fits inside viewport.
 * 4. Clamp `maxHeight` on the side with usable space (preferring below `obstacle.bottom + margin`,
 *    falling back above `cursor.top - margin` when the obstacle sits near the bottom edge).
 *
 * Horizontal bounds are clamped inside `[viewport.left + margin, viewport.right - margin - width]`
 * whenever an override is emitted so mobile viewports (e.g. 375x812) never clip off-screen.
 */
export function resolveAutocompleteObstacleAvoidance(
  tooltip: Rect,
  obstacle: Rect,
  cursor: Rect,
  viewport: Rect,
  margin = DEFAULT_MARGIN_PX,
): AutocompletePlacementOverride | null {
  if (!rectsIntersect(tooltip, obstacle)) {
    return null;
  }

  const clampedLeft = clampHorizontalLeft(tooltip, viewport, margin);
  const withHorizontalClamp = (
    base: AutocompletePlacementOverride,
  ): AutocompletePlacementOverride =>
    clampedLeft !== undefined && base.left === undefined
      ? { ...base, left: clampedLeft }
      : base;

  // 1. Place below obstacle if full tooltip fits in viewport
  const belowTop = obstacle.bottom + margin;
  if (belowTop + tooltip.height <= viewport.bottom - margin) {
    return withHorizontalClamp({ top: belowTop });
  }

  // 2. Place above cursor if full tooltip fits and avoids obstacle
  const aboveTop = cursor.top - margin - tooltip.height;
  const aboveBottom = aboveTop + tooltip.height;
  const aboveHitsObstacle = aboveBottom > obstacle.top && aboveTop < obstacle.bottom;
  if (aboveTop >= viewport.top + margin && !aboveHitsObstacle) {
    return withHorizontalClamp({ top: aboveTop });
  }

  // 3. Place horizontally left of obstacle if it fits in viewport
  const leftPos = obstacle.left - margin - tooltip.width;
  if (leftPos >= viewport.left + margin && leftPos + tooltip.width <= viewport.right - margin) {
    return { left: leftPos };
  }

  // 4. Fallback: clamp maxHeight below obstacle, or above cursor if bottom edge is too tight
  const availableBelow = Math.max(0, viewport.bottom - margin - belowTop);
  const ceilingAbove = Math.min(cursor.top, obstacle.top) - margin;
  const availableAbove = Math.max(0, ceilingAbove - (viewport.top + margin));

  if (
    availableBelow < MIN_COMFORTABLE_TOOLTIP_HEIGHT_PX &&
    availableAbove > availableBelow
  ) {
    const clampedHeight = Math.min(tooltip.height, availableAbove);
    return withHorizontalClamp({
      top: ceilingAbove - clampedHeight,
      maxHeight: availableAbove,
    });
  }

  return withHorizontalClamp({
    top: belowTop,
    maxHeight: availableBelow,
  });
}

function toRect(domRect: {
  top: number;
  bottom: number;
  left: number;
  right: number;
  width?: number;
  height?: number;
}): Rect {
  const width = domRect.width ?? Math.max(0, domRect.right - domRect.left);
  const height = domRect.height ?? Math.max(0, domRect.bottom - domRect.top);
  return {
    top: domRect.top,
    bottom: domRect.bottom,
    left: domRect.left,
    right: domRect.right,
    width,
    height,
  };
}

function findActiveAutocompleteTooltip(view: EditorView): HTMLElement | null {
  const local = view.dom.querySelector<HTMLElement>(".cm-tooltip-autocomplete");
  if (local) return local;
  if (typeof document === "undefined") return null;
  const tooltips = document.querySelectorAll<HTMLElement>(".cm-tooltip-autocomplete");
  for (let i = tooltips.length - 1; i >= 0; i--) {
    const el = tooltips[i];
    if (!el.classList.contains("cm-wod-tooltip-docked-hidden")) {
      return el;
    }
  }
  return null;
}

function findActiveExitBlockObstacle(view: EditorView): HTMLElement | null {
  return (
    view.dom.querySelector<HTMLElement>(".cm-wod-block-active .cm-wod-exit-block-btn") ??
    view.dom.querySelector<HTMLElement>(".cm-wod-exit-block-btn")
  );
}

function clearCollisionOverrides(el: HTMLElement | null): void {
  if (!el || !el.hasAttribute(ADJUSTED_ATTR)) return;
  el.removeAttribute(ADJUSTED_ATTR);
  el.style.removeProperty("max-height");
  el.style.removeProperty("box-sizing");
  const list = el.querySelector<HTMLElement>(":scope > ul");
  if (list) {
    list.style.removeProperty("max-height");
    list.style.removeProperty("overflow-y");
  }
}

function applyTooltipOverride(
  tooltipEl: HTMLElement,
  tooltipRect: Rect,
  override: AutocompletePlacementOverride,
): void {
  const computedPosition =
    typeof window !== "undefined" ? window.getComputedStyle(tooltipEl).position : "fixed";
  const offsetParent =
    computedPosition !== "fixed" && tooltipEl.offsetParent instanceof HTMLElement
      ? tooltipEl.offsetParent
      : null;
  const offsetParentRect = offsetParent ? offsetParent.getBoundingClientRect() : null;

  tooltipEl.style.boxSizing = "border-box";

  if (override.top !== undefined) {
    tooltipEl.style.bottom = "";
    if (computedPosition === "fixed") {
      tooltipEl.style.top = `${Math.round(override.top)}px`;
    } else if (offsetParent && offsetParentRect) {
      const relativeTop =
        override.top - offsetParentRect.top + offsetParent.scrollTop - offsetParent.clientTop;
      tooltipEl.style.top = `${Math.round(relativeTop)}px`;
    } else {
      const parsedTop = parseFloat(tooltipEl.style.top);
      const currentTop = Number.isFinite(parsedTop) ? parsedTop : tooltipEl.offsetTop || 0;
      const deltaY = override.top - tooltipRect.top;
      tooltipEl.style.top = `${Math.round(currentTop + deltaY)}px`;
    }
  }

  if (override.left !== undefined) {
    tooltipEl.style.right = "";
    if (computedPosition === "fixed") {
      tooltipEl.style.left = `${Math.round(override.left)}px`;
    } else if (offsetParent && offsetParentRect) {
      const relativeLeft =
        override.left - offsetParentRect.left + offsetParent.scrollLeft - offsetParent.clientLeft;
      tooltipEl.style.left = `${Math.round(relativeLeft)}px`;
    } else {
      const parsedLeft = parseFloat(tooltipEl.style.left);
      const currentLeft = Number.isFinite(parsedLeft) ? parsedLeft : tooltipEl.offsetLeft || 0;
      const deltaX = override.left - tooltipRect.left;
      tooltipEl.style.left = `${Math.round(currentLeft + deltaX)}px`;
    }
  }

  const list = tooltipEl.querySelector<HTMLElement>(":scope > ul");
  if (override.maxHeight !== undefined) {
    const clampedHeight = Math.max(0, Math.floor(override.maxHeight));
    tooltipEl.style.maxHeight = `${clampedHeight}px`;
    if (list) {
      const listRect = list.getBoundingClientRect();
      const chromeHeight =
        listRect.height > 0 && tooltipRect.height > listRect.height
          ? tooltipRect.height - listRect.height
          : 0;
      const listMaxHeight = Math.max(0, Math.floor(clampedHeight - chromeHeight));
      list.style.maxHeight = `${listMaxHeight}px`;
      list.style.overflowY = "auto";
    }
  } else {
    tooltipEl.style.removeProperty("max-height");
    if (list) {
      list.style.removeProperty("max-height");
      list.style.removeProperty("overflow-y");
    }
  }

  tooltipEl.setAttribute(ADJUSTED_ATTR, "1");
}

function readViewportRect(tooltipRect: Rect, obstacleRect: Rect): Rect {
  if (typeof window === "undefined") {
    const width = Math.max(tooltipRect.right, obstacleRect.right) + DEFAULT_MARGIN_PX;
    const height = Math.max(tooltipRect.bottom, obstacleRect.bottom) + DEFAULT_MARGIN_PX;
    return { top: 0, left: 0, right: width, bottom: height, width, height };
  }
  const vv = window.visualViewport;
  const innerWidth =
    window.innerWidth > 0
      ? window.innerWidth
      : Math.max(tooltipRect.right, obstacleRect.right) + DEFAULT_MARGIN_PX;
  const innerHeight =
    window.innerHeight > 0
      ? window.innerHeight
      : Math.max(tooltipRect.bottom, obstacleRect.bottom) + DEFAULT_MARGIN_PX;

  const width = vv && vv.width > 0 ? Math.min(innerWidth, vv.width) : innerWidth;
  const height = vv && vv.height > 0 ? Math.min(innerHeight, vv.height) : innerHeight;
  const top = vv ? Math.max(0, vv.offsetTop) : 0;
  const left = vv ? Math.max(0, vv.offsetLeft) : 0;

  return {
    top,
    left,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

interface CollisionMeasurement {
  tooltipEl: HTMLElement;
  tooltipRect: Rect;
  override: AutocompletePlacementOverride | null;
}

const collisionPostWriteKey = { name: "wodAutocompleteCollisionPostWrite" };
const collisionMeasureKey = { name: "wodAutocompleteCollisionAvoidance" };

/**
 * CodeMirror extension that dynamically repositions `.cm-tooltip-autocomplete`
 * whenever it overlaps an active `.cm-wod-exit-block-btn` (`+ Line below`) button.
 */
export const wodAutocompleteCollisionAvoidance: Extension = ViewPlugin.fromClass(
  class {
    private lastAdjustedEl: HTMLElement | null = null;
    private observedTooltipEl: HTMLElement | null = null;
    private tooltipMutationObserver: MutationObserver | null = null;
    private tooltipResizeObserver: ResizeObserver | null = null;
    private lastCompletions: readonly unknown[] | null = null;
    private lastUnclampedHeight: number | null = null;
    private isApplyingOverride = false;
    private passesThisFrame = 0;
    private frameResetId: number | null = null;
    private viewportRafId: number | null = null;
    private destroyed = false;

    private readonly onViewportChange = (): void => {
      if (this.destroyed || completionStatus(this.view.state) !== "active") return;
      if (typeof requestAnimationFrame === "function") {
        if (this.viewportRafId !== null) return;
        this.viewportRafId = requestAnimationFrame(() => {
          this.viewportRafId = null;
          if (!this.destroyed && completionStatus(this.view.state) === "active") {
            this.measureNow();
          }
        });
      } else {
        this.measureNow();
      }
    };

    constructor(private readonly view: EditorView) {
      this.view.scrollDOM.addEventListener("scroll", this.onViewportChange, { passive: true });
      if (typeof window !== "undefined") {
        window.addEventListener("scroll", this.onViewportChange, { capture: true, passive: true });
        window.addEventListener("resize", this.onViewportChange, { passive: true });
        window.visualViewport?.addEventListener("resize", this.onViewportChange, { passive: true });
        window.visualViewport?.addEventListener("scroll", this.onViewportChange, { passive: true });
      }
      this.scheduleCheck();
    }

    update(update: ViewUpdate): void {
      if (completionStatus(update.state) !== "active") {
        this.lastCompletions = null;
        this.lastUnclampedHeight = null;
        this.disconnectTooltipObservers();
        this.runWithOverrideGuard(() => clearCollisionOverrides(this.lastAdjustedEl));
        this.lastAdjustedEl = null;
        return;
      }

      const nextCompletions = currentCompletions(update.state);
      const completionsChanged = nextCompletions !== this.lastCompletions;
      if (completionsChanged) {
        this.lastUnclampedHeight = null;
      }
      this.lastCompletions = nextCompletions;

      if (
        update.docChanged ||
        update.selectionSet ||
        update.geometryChanged ||
        update.viewportChanged ||
        completionStatus(update.startState) !== "active" ||
        completionsChanged
      ) {
        this.scheduleCheck();
      }
    }

    destroy(): void {
      this.destroyed = true;
      if (this.viewportRafId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.viewportRafId);
        this.viewportRafId = null;
      }
      if (this.frameResetId !== null && typeof cancelAnimationFrame === "function") {
        cancelAnimationFrame(this.frameResetId);
        this.frameResetId = null;
      }
      this.disconnectTooltipObservers();
      this.view.scrollDOM.removeEventListener("scroll", this.onViewportChange);
      if (typeof window !== "undefined") {
        window.removeEventListener("scroll", this.onViewportChange, { capture: true });
        window.removeEventListener("resize", this.onViewportChange);
        window.visualViewport?.removeEventListener("resize", this.onViewportChange);
        window.visualViewport?.removeEventListener("scroll", this.onViewportChange);
      }
      this.runWithOverrideGuard(() => clearCollisionOverrides(this.lastAdjustedEl));
      this.lastAdjustedEl = null;
    }

    private runWithOverrideGuard(fn: () => void): void {
      this.isApplyingOverride = true;
      try {
        fn();
      } finally {
        this.tooltipMutationObserver?.takeRecords();
        this.isApplyingOverride = false;
      }
    }

    private schedulePassReset(): void {
      if (this.frameResetId !== null) return;
      if (typeof requestAnimationFrame === "function") {
        this.frameResetId = requestAnimationFrame(() => {
          this.frameResetId = null;
          this.passesThisFrame = 0;
        });
      } else {
        queueMicrotask(() => {
          this.passesThisFrame = 0;
        });
      }
    }

    private disconnectTooltipObservers(): void {
      this.tooltipMutationObserver?.disconnect();
      this.tooltipMutationObserver = null;
      this.tooltipResizeObserver?.disconnect();
      this.tooltipResizeObserver = null;
      this.observedTooltipEl = null;
    }

    private observeTooltip(tooltipEl: HTMLElement): void {
      if (this.observedTooltipEl === tooltipEl) return;
      this.disconnectTooltipObservers();
      this.observedTooltipEl = tooltipEl;

      const handleExternalMutation = () => {
        if (
          this.destroyed ||
          this.isApplyingOverride ||
          completionStatus(this.view.state) !== "active"
        ) {
          return;
        }
        if (this.passesThisFrame >= MAX_PASSES_PER_FRAME) {
          return;
        }
        this.scheduleCheck();
      };

      if (typeof MutationObserver !== "undefined") {
        this.tooltipMutationObserver = new MutationObserver(handleExternalMutation);
        this.tooltipMutationObserver.observe(tooltipEl, {
          attributes: true,
          attributeFilter: ["style", "class"],
        });
      }

      if (typeof ResizeObserver !== "undefined") {
        this.tooltipResizeObserver = new ResizeObserver(handleExternalMutation);
        this.tooltipResizeObserver.observe(tooltipEl);
      }
    }

    /**
     * Wait until after CodeMirror's TooltipViewPlugin finishes its own read/write
     * positioning pass in the current measure frame before reading tooltip rects.
     */
    private scheduleCheck(): void {
      if (this.destroyed || completionStatus(this.view.state) !== "active") return;
      this.view.requestMeasure({
        key: collisionPostWriteKey,
        read: () => null,
        write: () => {
          this.measureNow();
        },
      });
    }

    private measureNow(): void {
      if (this.destroyed || completionStatus(this.view.state) !== "active") return;
      this.view.requestMeasure<CollisionMeasurement | null>({
        key: collisionMeasureKey,
        read: (view) => {
          if (completionStatus(view.state) !== "active") return null;
          const tooltipEl = findActiveAutocompleteTooltip(view);
          if (!tooltipEl) return null;
          const obstacleEl = findActiveExitBlockObstacle(view);
          const tooltipRect = toRect(tooltipEl.getBoundingClientRect());
          if (!tooltipEl.style.maxHeight && tooltipRect.height > 0) {
            this.lastUnclampedHeight = tooltipRect.height;
          }
          if (!obstacleEl) {
            return { tooltipEl, tooltipRect, override: null };
          }

          const obstacleRect = toRect(obstacleEl.getBoundingClientRect());
          if (!rectsIntersect(tooltipRect, obstacleRect)) {
            return { tooltipEl, tooltipRect, override: null };
          }

          const effectiveHeight = tooltipEl.style.maxHeight
            ? Math.max(
                tooltipRect.height,
                tooltipEl.scrollHeight || 0,
                this.lastUnclampedHeight ?? 0,
              )
            : tooltipRect.height;
          const solverTooltipRect: Rect =
            effectiveHeight > tooltipRect.height
              ? {
                  ...tooltipRect,
                  height: effectiveHeight,
                  bottom: tooltipRect.top + effectiveHeight,
                }
              : tooltipRect;

          const head = view.state.selection.main.head;
          let rawCursor: ReturnType<EditorView["coordsAtPos"]>;
          try {
            rawCursor = view.coordsAtPos(head);
          } catch {
            rawCursor = null;
          }
          const cursorRect: Rect = rawCursor
            ? toRect({
                top: rawCursor.top,
                bottom: rawCursor.bottom,
                left: rawCursor.left,
                right: rawCursor.right,
                width: Math.max(1, rawCursor.right - rawCursor.left),
                height: Math.max(1, rawCursor.bottom - rawCursor.top),
              })
            : {
                top: tooltipRect.top - DEFAULT_MARGIN_PX,
                bottom: tooltipRect.top,
                left: tooltipRect.left,
                right: tooltipRect.left + 1,
                width: 1,
                height: DEFAULT_MARGIN_PX,
              };

          const viewport = readViewportRect(solverTooltipRect, obstacleRect);
          const override = resolveAutocompleteObstacleAvoidance(
            solverTooltipRect,
            obstacleRect,
            cursorRect,
            viewport,
          );
          return { tooltipEl, tooltipRect, override };
        },
        write: (measure) => {
          if (!measure || this.destroyed) return;
          this.observeTooltip(measure.tooltipEl);
          if (!measure.override) return;
          this.passesThisFrame++;
          this.schedulePassReset();
          this.runWithOverrideGuard(() => {
            applyTooltipOverride(measure.tooltipEl, measure.tooltipRect, measure.override!);
          });
          this.lastAdjustedEl = measure.tooltipEl;
        },
      });
    }
  },
);

