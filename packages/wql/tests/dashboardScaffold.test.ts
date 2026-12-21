import { describe, expect, it } from 'vitest';
import {
  buildDashboardScaffold,
  buildWorkoutDashboardScaffold,
  normalizeDashboardTitle,
  validateDashboardTitle,
} from '../src/dashboard/scaffold';
import { parseFrontmatter } from '../src/dashboard/frontmatter';
import { parseDashboardNote } from '../src/dashboard/parser';
import { buildDashboardDocument } from '../src/dashboard/model';
import type { WidgetSpec } from '../src/dashboard/noteOps';

describe('normalizeDashboardTitle', () => {
  it('trims leading/trailing whitespace and collapses internal runs', () => {
    expect(normalizeDashboardTitle('  Spring   Strength\tBlock \n ')).toBe('Spring Strength Block');
    expect(normalizeDashboardTitle('   ')).toBe('');
  });
});

describe('validateDashboardTitle (WW-254)', () => {
  it('returns an inline validation message for empty or whitespace-only titles', () => {
    expect(validateDashboardTitle('')).toBe('Dashboard title cannot be empty.');
    expect(validateDashboardTitle('   ')).toBe('Dashboard title cannot be empty.');
    expect(validateDashboardTitle('\t\n  ')).toBe('Dashboard title cannot be empty.');
  });

  it('returns null for non-empty titles', () => {
    expect(validateDashboardTitle('My Board')).toBeNull();
    expect(validateDashboardTitle('  Spring Volume  ')).toBeNull();
  });
});

describe('buildDashboardScaffold', () => {
  it('produces a blank dashboard note (dashboard: true, active) with zero widgets and zero metric tokens by default', () => {
    const raw = buildDashboardScaffold('My Board');
    const { meta, sections } = parseDashboardNote(raw);
    const doc = buildDashboardDocument(sections, meta);

    expect(meta['dashboard']).toBe('true');
    expect(meta['dashboard.active']).toBe('true');
    expect(meta['title']).toBe('My Board');
    expect(meta['slug']).toBe('my-board');
    expect(meta['dashboard.metric']).toBeUndefined();
    expect(doc.isDashboard).toBe(true);
    expect(doc.widgets).toHaveLength(0);
    expect(doc.tokens).toHaveLength(0);
    expect(raw).not.toContain('Weekly Trend');
  });

  it('defaults the title when omitted or blank', () => {
    expect(parseFrontmatter(buildDashboardScaffold()).meta['title']).toBe('New Dashboard');
    expect(parseFrontmatter(buildDashboardScaffold('   ')).meta['title']).toBe('New Dashboard');
  });

  it('emits only explicitly requested widgets and tokens', () => {
    const spec: WidgetSpec = {
      title: 'PR Volume',
      question: 'Weekly PR tonnage',
      type: 'timeseries',
      wql: 'sum:totalVolume{tags:pr} by {week}',
    };
    const raw = buildDashboardScaffold('PR Tracker', {
      slug: 'pr-custom',
      widgets: [spec],
      tokens: { range: ['12w', '24w'] },
      active: false,
    });
    const { meta, sections } = parseDashboardNote(raw);
    const doc = buildDashboardDocument(sections, meta);

    expect(meta['slug']).toBe('pr-custom');
    expect(meta['dashboard.active']).toBeUndefined();
    expect(meta['dashboard.range']).toEqual(['12w', '24w']);
    expect(doc.widgets).toHaveLength(1);
    expect(doc.widgets[0]!.title).toBe('PR Volume');
    expect(doc.widgets[0]!.body).toBe('sum:totalVolume{tags:pr} by {week}');
    expect(raw).not.toContain('Weekly Trend');
  });
});

describe('buildWorkoutDashboardScaffold', () => {
  it('retains its 4 explicit workout panels', () => {
    const raw = buildWorkoutDashboardScaffold({
      title: 'Fran Tracker',
      blockContentId: 'bc-fran',
      notebookSlug: 'benchmarks',
    });
    const { meta, sections } = parseDashboardNote(raw);
    const doc = buildDashboardDocument(sections, meta);

    expect(doc.isDashboard).toBe(true);
    expect(doc.widgets).toHaveLength(4);
    expect(meta['dashboard.block']).toBe('bc-fran');
    expect(meta['dashboard.notebook']).toBe('benchmarks');
    expect(meta['dashboard.range']).toBeUndefined();
    expect(raw).not.toContain('window: last $range');
  });
});

