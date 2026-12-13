import { describe, expect, it } from 'vitest';
import {
  rectsIntersect,
  resolveAutocompleteObstacleAvoidance,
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

function applyOverride(
  tooltip: Rect,
  override: { top?: number; left?: number; maxHeight?: number } | null,
): Rect {
  if (!override) return tooltip;
  const left = override.left ?? tooltip.left;
  const top = override.top ?? tooltip.top;
  const height =
    override.maxHeight !== undefined
      ? Math.min(tooltip.height, override.maxHeight)
      : tooltip.height;
  return rect(left, top, tooltip.width, height);
}

describe('autocomplete-collision (WW-245)', () => {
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

    const placed = applyOverride(tooltip, override);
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

    const placed = applyOverride(tooltip, override);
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

    const placed = applyOverride(tooltip, override);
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

    const placed = applyOverride(tooltip, override);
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

    const placed = applyOverride(tooltip, override);
    expect(rectsIntersect(placed, obstacle)).toBe(false);
    expect(placed.top).toBeGreaterThanOrEqual(viewport.top + 6);
    expect(placed.bottom).toBeLessThanOrEqual(cursor.top - 6);
  });
});
