import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView, tooltips } from '@codemirror/view';
import { autocompletion, startCompletion } from '@codemirror/autocomplete';
import {
  applyOverrideToRect,
  rectsIntersect,
  resolveAutocompleteObstacleAvoidance,
  wodAutocompleteCollisionAvoidance,
  type Rect,
} from '../src/extensions/autocomplete-collision';

function rect(left: number, top: number, width: number, height: number): Rect {
  return {
    left,
    top,
    right: left + width,
    bottom: top + height,
    width,
    height,
  };
}

describe('autocomplete-collision (WW-245 / WW-257)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  if (typeof Range !== 'undefined' && !Range.prototype.getClientRects) {
    Range.prototype.getClientRects = () =>
      ({
        length: 0,
        item: () => null,
        [Symbol.iterator]: function* () {},
      }) as DOMRectList;
  }
  if (typeof Range !== 'undefined' && !Range.prototype.getBoundingClientRect) {
    Range.prototype.getBoundingClientRect = () =>
      ({
        left: 0,
        top: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      }) as DOMRect;
  }

  it('returns null when tooltip and obstacle do not intersect', () => {
    const viewport = rect(0, 0, 1280, 800);
    const cursor = rect(40, 200, 2, 24);
    const tooltip = rect(40, 226, 320, 180);
    const obstacle = rect(700, 240, 96, 22);

    expect(rectsIntersect(tooltip, obstacle)).toBe(false);
    expect(resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport)).toBeNull();
  });

  it('places tooltip below obstacle when desktop viewport has vertical room below', () => {
    const viewport = rect(0, 0, 1280, 800);
    const cursor = rect(420, 220, 2, 24);
    const obstacle = rect(500, 250, 96, 22);
    const tooltip = rect(420, 246, 320, 180);

    expect(rectsIntersect(tooltip, obstacle)).toBe(true);
    const override = resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport);
    expect(override).not.toBeNull();
    expect(override?.top).toBe(obstacle.bottom + 6);

    const placed = applyOverrideToRect(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
  });

  it('places tooltip above cursor when bottom of viewport lacks room below obstacle', () => {
    const viewport = rect(0, 0, 1280, 600);
    const cursor = rect(420, 450, 2, 24);
    const obstacle = rect(500, 480, 96, 22);
    const tooltip = rect(420, 476, 320, 180);

    const override = resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport);
    expect(override).not.toBeNull();
    expect(override?.top).toBe(cursor.top - 6 - tooltip.height);

    const placed = applyOverrideToRect(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
    expect(placed.top).toBeGreaterThanOrEqual(viewport.top + 6);
  });

  it('shifts tooltip left of obstacle when neither below nor above fits vertically', () => {
    const viewport = rect(0, 0, 1024, 340);
    const cursor = rect(560, 150, 2, 24);
    const obstacle = rect(640, 176, 96, 22);
    const tooltip = rect(560, 172, 320, 200);

    const override = resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport);
    expect(override).not.toBeNull();
    expect(override?.left).toBe(obstacle.left - 6 - tooltip.width);

    const placed = applyOverrideToRect(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
    expect(placed.left).toBeGreaterThanOrEqual(viewport.left + 6);
  });

  it('clamps maxHeight below obstacle on cramped mobile viewport with zero overlap', () => {
    const viewport = rect(0, 0, 390, 420);
    const cursor = rect(24, 150, 2, 24);
    const obstacle = rect(278, 178, 96, 22);
    const tooltip = rect(24, 174, 340, 260);

    const override = resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport);
    expect(override).not.toBeNull();
    expect(override?.top).toBe(obstacle.bottom + 6);
    expect(override?.maxHeight).toBe(viewport.bottom - 6 - (obstacle.bottom + 6));

    const placed = applyOverrideToRect(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
    expect(placed.bottom).toBeLessThanOrEqual(viewport.bottom - 6);
  });

  it('clamps above cursor when obstacle sits at very bottom of mobile viewport', () => {
    const viewport = rect(0, 0, 390, 420);
    const cursor = rect(24, 360, 2, 24);
    const obstacle = rect(278, 392, 96, 22);
    const tooltip = rect(24, 386, 340, 260);

    const override = resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport);
    expect(override).not.toBeNull();

    const placed = applyOverrideToRect(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
    expect(placed.top).toBeGreaterThanOrEqual(viewport.top + 6);
    expect(placed.bottom).toBeLessThanOrEqual(cursor.top - 6);
  });

  it('eliminates overlap and clamps horizontal viewport bounds for exact WW-257 375x812 geometry', () => {
    const viewport = rect(0, 0, 375, 812);
    const cursor = rect(34, 420, 2, 22);
    const obstacle = rect(266.14, 456.66, 76.86, 20);
    const tooltip = rect(34, 442.66, 320, 349);

    expect(rectsIntersect(tooltip, obstacle)).toBe(true);
    const override = resolveAutocompleteObstacleAvoidance(tooltip, obstacle, cursor, viewport);
    expect(override).not.toBeNull();

    const placed = applyOverrideToRect(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
    expect(placed.top).toBeGreaterThanOrEqual(viewport.top + 6);
    expect(placed.bottom).toBeLessThanOrEqual(viewport.bottom - 6);
    expect(placed.left).toBeGreaterThanOrEqual(viewport.left + 6);
    expect(placed.right).toBeLessThanOrEqual(viewport.right - 6);

    // When tooltip also overhangs the right edge on 375px mobile, horizontal clamp pulls it inside viewport
    const overhangingTooltip = rect(70, 442.66, 320, 440);
    const clampedOverride = resolveAutocompleteObstacleAvoidance(
      overhangingTooltip,
      obstacle,
      cursor,
      viewport,
    );
    expect(clampedOverride).not.toBeNull();
    const clampedPlaced = applyOverrideToRect(overhangingTooltip, clampedOverride);
    expect(rectsIntersect(clampedPlaced, obstacle)).toBe(false);
    expect(clampedPlaced.left).toBeGreaterThanOrEqual(viewport.left + 6);
    expect(clampedPlaced.right).toBeLessThanOrEqual(viewport.right - 6);
    expect(clampedPlaced.bottom).toBeLessThanOrEqual(viewport.bottom - 6);
  });

  it('re-applies collision override and subtracts list chrome height when CM6 TooltipViewPlugin overwrites style.top on 375x812', async () => {
    const viewportBox = {
      left: 0,
      top: 0,
      right: 375,
      bottom: 812,
      width: 375,
      height: 812,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    } as DOMRect;
    vi.spyOn(window, 'innerWidth', 'get').mockReturnValue(375);
    vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(812);
    vi.spyOn(document.documentElement, 'clientWidth', 'get').mockReturnValue(375);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(812);
    vi.spyOn(document.documentElement, 'getBoundingClientRect').mockReturnValue(viewportBox);
    vi.spyOn(document.body, 'getBoundingClientRect').mockReturnValue(viewportBox);

    const parent = document.createElement('div');
    document.body.appendChild(parent);

    const state = EditorState.create({
      doc: '```time\n10 \n```',
      selection: { anchor: 11 },
      extensions: [
        tooltips({ parent: document.body }),
        autocompletion({
          activateOnTyping: true,
          override: [
            (ctx) => ({
              from: ctx.pos,
              options: [
                { label: 'Kettlebell Swings' },
                { label: 'Burpees' },
                { label: 'Pull Ups' },
              ],
            }),
          ],
        }),
        wodAutocompleteCollisionAvoidance,
      ],
    });

    const view = new EditorView({ state, parent });
    try {
      const editorBox = {
        left: 0,
        top: 0,
        right: 375,
        bottom: 812,
        width: 375,
        height: 812,
        x: 0,
        y: 0,
        toJSON: () => ({}),
      } as DOMRect;
      view.dom.getBoundingClientRect = () => editorBox;
      view.scrollDOM.getBoundingClientRect = () => editorBox;
      view.contentDOM.getBoundingClientRect = () => editorBox;

      // Obstacle directly below cursor on 375x812 viewport; tooltip height 460 fits below cursor (342+460=802<=812)
      // so CM6 keeps it below cursor overlapping the obstacle, while placing below obstacle (382+460=842>806)
      // and above cursor (320-6-460<6) both fail, forcing Branch 4 maxHeight clamping + list chrome subtraction.
      const obstacleEl = document.createElement('button');
      obstacleEl.className = 'cm-wod-exit-block-btn';
      obstacleEl.getBoundingClientRect = () =>
        ({
          left: 266.14,
          top: 356,
          right: 343,
          bottom: 376,
          width: 76.86,
          height: 20,
          x: 266.14,
          y: 356,
          toJSON: () => ({}),
        }) as DOMRect;
      view.dom.appendChild(obstacleEl);

      vi.spyOn(view, 'coordsAtPos').mockReturnValue({
        left: 34,
        right: 36,
        top: 320,
        bottom: 342,
      });

      view.focus();
      startCompletion(view);

      await vi.waitFor(() => {
        const el =
          view.dom.querySelector<HTMLElement>('.cm-tooltip-autocomplete') ??
          document.querySelector<HTMLElement>('.cm-tooltip-autocomplete');
        expect(el).not.toBeNull();
      });

      const tooltipEl =
        view.dom.querySelector<HTMLElement>('.cm-tooltip-autocomplete') ??
        document.querySelector<HTMLElement>('.cm-tooltip-autocomplete');
      expect(tooltipEl).not.toBeNull();
      const listEl = tooltipEl!.querySelector<HTMLElement>(':scope > ul');
      expect(listEl).not.toBeNull();

      tooltipEl!.style.position = 'fixed';
      tooltipEl!.style.left = '34px';
      tooltipEl!.style.top = '342px';

      // Dynamic getBoundingClientRect reflecting live inline top/maxHeight and 28px chrome delta
      const CHROME_PX = 28;
      const NATURAL_HEIGHT = 460;
      tooltipEl!.getBoundingClientRect = () => {
        const top = parseFloat(tooltipEl!.style.top) || 342;
        const left = parseFloat(tooltipEl!.style.left) || 34;
        const maxH = parseFloat(tooltipEl!.style.maxHeight);
        const height = Number.isFinite(maxH) ? Math.min(NATURAL_HEIGHT, maxH) : NATURAL_HEIGHT;
        return {
          left,
          top,
          right: left + 320,
          bottom: top + height,
          width: 320,
          height,
          x: left,
          y: top,
          toJSON: () => ({}),
        } as DOMRect;
      };
      listEl!.getBoundingClientRect = () => {
        const tRect = tooltipEl!.getBoundingClientRect();
        const listH = Math.max(0, tRect.height - CHROME_PX);
        return {
          left: tRect.left,
          top: tRect.top,
          right: tRect.right,
          bottom: tRect.top + listH,
          width: tRect.width,
          height: listH,
          x: tRect.left,
          y: tRect.top,
          toJSON: () => ({}),
        } as DOMRect;
      };

      // Trigger measure via window capture scroll (actual scroller on /note/:id)
      window.dispatchEvent(new Event('scroll'));

      await vi.waitFor(() => {
        expect(tooltipEl!.getAttribute('data-wod-collision-adjusted')).toBe('1');
        const firstRect = tooltipEl!.getBoundingClientRect();
        expect(rectsIntersect(firstRect, obstacleEl.getBoundingClientRect())).toBe(false);
        expect(tooltipEl!.style.cssText).toContain('max-height');
        expect(listEl!.style.overflowY).toBe('auto');
      });

      // List maxHeight must subtract the 28px chrome delta from tooltip maxHeight
      const tooltipMaxH = parseFloat(tooltipEl!.style.maxHeight);
      const listMaxH = parseFloat(listEl!.style.maxHeight);
      expect(tooltipMaxH).toBeGreaterThan(0);
      expect(listMaxH).toBeLessThanOrEqual(tooltipMaxH - CHROME_PX);

      // Simulate CM6 TooltipViewPlugin overwriting inline style.top back to overlapping position
      tooltipEl!.style.top = '342px';
      tooltipEl!.style.removeProperty('max-height');

      await vi.waitFor(() => {
        const recoveredRect = tooltipEl!.getBoundingClientRect();
        expect(rectsIntersect(recoveredRect, obstacleEl.getBoundingClientRect())).toBe(false);
        expect(recoveredRect.top).toBeGreaterThanOrEqual(376 + 6 - 1);
      });
    } finally {
      view.destroy();
    }
  });
});

