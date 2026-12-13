import { describe, expect, it } from 'vitest';
import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { parseFrontmatterBody } from '@bitcobblers/wod-wiki-wql';
import {
  frontmatterPreview,
  frontmatterReferenceIndex,
  sectionField,
} from '../src/extensions';

/**
 * Alias fidelity — dogfood finding #10.
 *
 * The /t/effort/thruster note authors three aliases (thrusters, barbell
 * thruster, Weighted Thrusters). The compact summary renders them verbatim,
 * but the detailed properties table resolved every alias chip through the
 * reference provider and displayed the canonical label — three identical
 * "Thruster" pills. A pill that no longer shows its authored token cannot be
 * told apart from its siblings, and removal becomes guesswork.
 *
 * These tests pin the user-visible contract: aliases render as authored in
 * both views, and removing a pill removes exactly the authored token.
 */

const ALIASES = ['thrusters', 'barbell thruster', 'Weighted Thrusters'];

const THRUSTER_NOTE = `---
title: Thruster
type: effort
aliases:
  - thrusters
  - barbell thruster
  - Weighted Thrusters
---
# Thruster
A thruster is a front squat followed by an overhead press.
`;

// Deployed catalog shape: every authored alias resolves back to the same
// canonical Thruster entry — exactly what the live reference index returns.
const thrusterCatalog = {
  resolve: () => ({
    matched: 'thrusters',
    effortRef: { kind: 'effort' as const, slug: 'thruster', label: 'Thruster' },
    equipment: [],
    diagnostics: [],
  }),
  resolveEffort: (_token: string) => ({ slug: 'thruster', label: 'Thruster' }),
  resolveEquipment: (_token: string) => null,
  openHref: (kind: 'effort' | 'equipment' | 'tag', slug: string) => `/t/${kind}/${slug}`,
  createHref: (kind: 'effort' | 'equipment' | 'tag') => `/t/${kind}`,
};

function openThrusterEditor() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  const view = new EditorView({
    parent: container,
    state: EditorState.create({
      doc: THRUSTER_NOTE,
      extensions: [
        sectionField,
        frontmatterReferenceIndex.of(() => thrusterCatalog),
        frontmatterPreview,
      ],
    }),
  });
  return { container, view };
}

function openDetails(container: HTMLElement): void {
  container.querySelector<HTMLButtonElement>('button[aria-label="Show property details"]')?.click();
}

/** Texts of the rendered frontmatter chips inside `root`. */
function pillTexts(root: HTMLElement | null): string[] {
  if (!root) return [];
  return [...root.querySelectorAll('[data-frontmatter-chip]')].map((el) => el.textContent ?? '');
}

function frontmatterMeta(doc: string): Record<string, unknown> {
  const body = doc.replace(/^---\r?\n/, '').replace(/\r?\n---[\s\S]*$/, '');
  return parseFrontmatterBody(body);
}

describe('frontmatter alias fidelity', () => {
  it('summary lists the authored aliases verbatim', () => {
    const { container, view } = openThrusterEditor();
    try {
      const summary = container.querySelector<HTMLElement>('[data-frontmatter-summary]');
      expect(summary).not.toBeNull();
      expect(pillTexts(summary)).toEqual(ALIASES);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('detailed pills show the authored alias values, not the resolved canonical label', () => {
    const { container, view } = openThrusterEditor();
    try {
      openDetails(container);
      const row = container.querySelector<HTMLElement>('[data-frontmatter-row="aliases"]');
      expect(row).not.toBeNull();
      const texts = pillTexts(row);
      expect(
        texts,
        `alias pills collapsed to the canonical label: ${JSON.stringify(texts)} — ` +
          'detailed view must render each authored alias so its pill is distinguishable',
      ).toEqual(ALIASES);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('summary and detailed views agree on the alias values', () => {
    const { container, view } = openThrusterEditor();
    try {
      const summary = container.querySelector<HTMLElement>('[data-frontmatter-summary]');
      const summarized = pillTexts(summary);
      openDetails(container);
      const detailed = pillTexts(container.querySelector('[data-frontmatter-row="aliases"]'));
      expect(detailed).toEqual(summarized);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('removing one alias pill removes exactly that authored token and keeps its siblings', () => {
    const { container, view } = openThrusterEditor();
    try {
      openDetails(container);
      const remove = container.querySelector<HTMLButtonElement>(
        'button[aria-label="Remove barbell thruster"]',
      );
      expect(remove, 'each alias pill must expose a remove control keyed by its authored token').not.toBeNull();
      remove!.click();

      const meta = frontmatterMeta(view.state.doc.toString());
      expect(meta['aliases']).toEqual(['thrusters', 'Weighted Thrusters']);
      // Authored casing must survive the round-trip.
      expect(view.state.doc.toString()).toContain('Weighted Thrusters');

      const texts = pillTexts(container.querySelector('[data-frontmatter-row="aliases"]'));
      expect(texts).toEqual(['thrusters', 'Weighted Thrusters']);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('never flags resolvable aliases as unknown references', () => {
    const { container, view } = openThrusterEditor();
    try {
      openDetails(container);
      expect(container.querySelector('[data-testid="editor-ref-unknown"]')).toBeNull();
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-071: does not self-link alias chips to the current effort canonical URL in summary or detailed view', () => {
    const { container, view } = openThrusterEditor();
    try {
      const summary = container.querySelector<HTMLElement>('[data-frontmatter-summary]');
      expect(summary).not.toBeNull();
      expect(summary!.querySelectorAll('a').length).toBe(0);

      openDetails(container);
      const row = container.querySelector<HTMLElement>('[data-frontmatter-row="aliases"]');
      expect(row).not.toBeNull();
      expect(row!.querySelectorAll('a').length).toBe(0);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-071: still links an alias chip when it resolves to a distinct effort destination', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const mixedCatalog = {
      ...thrusterCatalog,
      resolveEffort: (token: string) =>
        token.toLowerCase() === 'front squat'
          ? { slug: 'front-squat', label: 'Front Squat' }
          : { slug: 'thruster', label: 'Thruster' },
    };
    const doc = `---
slug: thruster
title: Thruster
type: effort
aliases:
  - thrusters
  - front squat
---
# Thruster
`;
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [
          sectionField,
          frontmatterReferenceIndex.of(() => mixedCatalog),
          frontmatterPreview,
        ],
      }),
    });
    try {
      const summary = container.querySelector<HTMLElement>('[data-frontmatter-summary]')!;
      const links = [...summary.querySelectorAll('a')];
      expect(links.map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
        ['front squat', '/t/effort/front-squat'],
      ]);
    } finally {
      view.destroy();
      container.remove();
    }
  });

  it('WW-071: emits flat single-node chips without nested spans, single anchor for distinct targets at idx=0, and deduplicates case variants', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const mixedCatalog = {
      ...thrusterCatalog,
      resolveEffort: (token: string) =>
        token.toLowerCase() === 'front squat'
          ? { slug: 'front-squat', label: 'Front Squat' }
          : { slug: 'thruster', label: 'Thruster' },
    };
    const doc = `---
slug: thruster
title: Thruster
type: effort
aliases:
  - front squat
  - Front Squat
  - thrusters
  - Thrusters
---
# Thruster
`;
    const view = new EditorView({
      parent: container,
      state: EditorState.create({
        doc,
        extensions: [
          sectionField,
          frontmatterReferenceIndex.of(() => mixedCatalog),
          frontmatterPreview,
        ],
      }),
    });
    try {
      const summary = container.querySelector<HTMLElement>('[data-frontmatter-summary]')!;
      expect(pillTexts(summary)).toEqual(['front squat', 'thrusters']);
      expect(summary.querySelectorAll('span span').length).toBe(0);
      expect(summary.querySelectorAll('a').length).toBe(1);
      expect(summary.querySelector('[data-frontmatter-chip="self-alias"]')?.textContent).toBe('thrusters');

      openDetails(container);
      const row = container.querySelector<HTMLElement>('[data-frontmatter-row="aliases"]')!;
      expect(pillTexts(row)).toEqual(['front squat', 'thrusters']);
      expect(row.querySelectorAll('span span').length).toBe(0);
      // Distinct target at idx === 0 must emit ONE <a> anchor, never two duplicate anchors
      expect(row.querySelectorAll('a').length).toBe(1);
      expect(row.querySelector('a')?.getAttribute('href')).toBe('/t/effort/front-squat');
      expect(row.querySelector('[data-frontmatter-chip="self-alias"]')?.textContent).toBe('thrusters');
    } finally {
      view.destroy();
      container.remove();
    }
  });
});

