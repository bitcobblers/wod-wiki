import { completionStatus } from "@codemirror/autocomplete";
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
 * Pure collision-avoidance solver for CodeMirror autocomplete tooltips overlapping
 * an interactive obstacle (such as `.cm-wod-exit-block-btn` on the closing fence bar).
 *
 * Priority order when `tooltip` intersects `obstacle`:
 * 1. Below `obstacle.bottom + margin` if full tooltip fits inside viewport.
 * 2. Above `cursor.top - margin` if full tooltip fits inside viewport without hitting obstacle.
 * 3. Horizontally left of `obstacle.left - margin` if full tooltip fits inside viewport.
 * 4. Clamp `maxHeight` on the side with usable space (preferring below `obstacle.bottom + margin`,
 *    falling back above `cursor.top - margin` when the obstacle sits near the bottom edge).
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

  // 1. Place below obstacle if full tooltip fits in viewport
  const belowTop = obstacle.bottom + margin;
  if (belowTop + tooltip.height <= viewport.bottom - margin) {
    return { top: belowTop };
  }

  // 2. Place above cursor if full tooltip fits and avoids obstacle
  const aboveTop = cursor.top - margin - tooltip.height;
  const aboveBottom = aboveTop + tooltip.height;
  const aboveHitsObstacle = aboveBottom > obstacle.top && aboveTop < obstacle.bottom;
  if (aboveTop >= viewport.top + margin && !aboveHitsObstacle) {
    return { top: aboveTop };
  }

  // 3. Place horizontally left of obstacle if it fits in viewport
  const leftPos = obstacle.left - margin - tooltip.width;
  if (leftPos >= viewport.left + margin) {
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
    return {
      top: ceilingAbove - clampedHeight,
      maxHeight: availableAbove,
    };
  }

  return {
    top: belowTop,
    maxHeight: availableBelow,
  };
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
  const list = el.querySelector<HTMLElement>(":scope > ul");
  if (list) {
    list.style.removeProperty("max-height");
  }
}

function applyTooltipOverride(
  tooltipEl: HTMLElement,
  tooltipRect: Rect,
  override: AutocompletePlacementOverride,
): void {
  const computedPosition =
    typeof window !== "undefined" ? window.getComputedStyle(tooltipEl).position : "fixed";

  if (override.top !== undefined) {
    if (computedPosition === "fixed") {
      tooltipEl.style.top = `${Math.round(override.top)}px`;
    } else {
      const currentTop = parseFloat(tooltipEl.style.top) || tooltipEl.offsetTop || 0;
      const deltaY = override.top - tooltipRect.top;
      tooltipEl.style.top = `${Math.round(currentTop + deltaY)}px`;
    }
    tooltipEl.style.bottom = "";
  }

  if (override.left !== undefined) {
    if (computedPosition === "fixed") {
      tooltipEl.style.left = `${Math.round(override.left)}px`;
    } else {
      const currentLeft = parseFloat(tooltipEl.style.left) || tooltipEl.offsetLeft || 0;
      const deltaX = override.left - tooltipRect.left;
      tooltipEl.style.left = `${Math.round(currentLeft + deltaX)}px`;
    }
    tooltipEl.style.right = "";
  }

  if (override.maxHeight !== undefined) {
    const clampedPx = `${Math.max(0, Math.floor(override.maxHeight))}px`;
    tooltipEl.style.maxHeight = clampedPx;
    const list = tooltipEl.querySelector<HTMLElement>(":scope > ul");
    if (list) {
      list.style.maxHeight = clampedPx;
    }
  } else {
    tooltipEl.style.removeProperty("max-height");
    const list = tooltipEl.querySelector<HTMLElement>(":scope > ul");
    if (list) {
      list.style.removeProperty("max-height");
    }
  }

  tooltipEl.setAttribute(ADJUSTED_ATTR, "1");
}

interface CollisionMeasurement {
  tooltipEl: HTMLElement;
  tooltipRect: Rect;
  override: AutocompletePlacementOverride;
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
    private destroyed = false;
    private readonly onViewportChange = (): void => {
      if (this.destroyed) return;
      if (completionStatus(this.view.state) === "active") {
        this.measureNow();
      }
    };

    constructor(private readonly view: EditorView) {
      this.view.scrollDOM.addEventListener("scroll", this.onViewportChange, { passive: true });
      if (typeof window !== "undefined") {
        window.addEventListener("resize", this.onViewportChange, { passive: true });
      }
      this.scheduleCheck();
    }

    update(update: ViewUpdate): void {
      if (completionStatus(update.state) !== "active") {
        clearCollisionOverrides(this.lastAdjustedEl);
        this.lastAdjustedEl = null;
        return;
      }

      if (
        update.docChanged ||
        update.selectionSet ||
        update.geometryChanged ||
        update.viewportChanged ||
        completionStatus(update.startState) !== "active"
      ) {
        this.scheduleCheck();
      }
    }

    destroy(): void {
      this.destroyed = true;
      this.view.scrollDOM.removeEventListener("scroll", this.onViewportChange);
      if (typeof window !== "undefined") {
        window.removeEventListener("resize", this.onViewportChange);
      }
      clearCollisionOverrides(this.lastAdjustedEl);
      this.lastAdjustedEl = null;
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
          const obstacleEl = findActiveExitBlockObstacle(view);
          if (!tooltipEl || !obstacleEl) return null;

          const tooltipRect = toRect(tooltipEl.getBoundingClientRect());
          const obstacleRect = toRect(obstacleEl.getBoundingClientRect());
          if (!rectsIntersect(tooltipRect, obstacleRect)) return null;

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

          const viewportWidth =
            typeof window !== "undefined" && window.innerWidth > 0
              ? window.innerWidth
              : Math.max(tooltipRect.right, obstacleRect.right) + DEFAULT_MARGIN_PX;
          const viewportHeight =
            typeof window !== "undefined" && window.innerHeight > 0
              ? window.innerHeight
              : Math.max(tooltipRect.bottom, obstacleRect.bottom) + DEFAULT_MARGIN_PX;
          const viewport: Rect = {
            top: 0,
            left: 0,
            right: viewportWidth,
            bottom: viewportHeight,
            width: viewportWidth,
            height: viewportHeight,
          };

          const override = resolveAutocompleteObstacleAvoidance(
            tooltipRect,
            obstacleRect,
            cursorRect,
            viewport,
          );
          if (!override) return null;
          return { tooltipEl, tooltipRect, override };
        },
        write: (measure) => {
          if (!measure) return;
          applyTooltipOverride(measure.tooltipEl, measure.tooltipRect, measure.override);
          this.lastAdjustedEl = measure.tooltipEl;
        },
      });
    }
  },
);
