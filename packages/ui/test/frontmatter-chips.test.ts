import { describe, expect, it, vi } from 'vitest';
import {
  createFrontmatterChipElement,
  resolveFrontmatterChips,
} from '../src/extensions/frontmatter-chips';
import type { FrontmatterReferenceProvider } from '../src/extensions/frontmatter-preview';

function makeProvider(): FrontmatterReferenceProvider {
  return {
    resolve: () => ({ matched: '', effortRef: null, equipment: [], diagnostics: [] }),
    resolveEffort: (token: string) => {
      const lower = token.trim().toLowerCase();
      if (['thruster', 'thrusters', 'barbell thruster', 'weighted thrusters'].includes(lower)) {
        return { slug: 'thruster', label: 'Thruster' };
      }
      if (lower === 'front squat') {
        return { slug: 'front-squat', label: 'Front Squat' };
      }
      return null;
    },
    resolveEquipment: (token: string) => {
      const lower = token.trim().toLowerCase();
      if (['kettlebell', 'kb'].includes(lower)) {
        return { slug: 'kettlebell', label: 'Kettlebell' };
      }
      if (lower === 'barbell') {
        return { slug: 'barbell', label: 'Barbell' };
      }
      return null;
    },
    resolveTag: (token: string, tagType?: string) =>
      token.toLowerCase() === 'strength' ? { slug: 'strength', type: tagType ?? 'discipline' } : null,
    openHref: (kind, slug, tagType) =>
      kind === 'tag' ? `/t/${tagType ?? 'general'}/${slug}` : `/${kind}/${slug}`,
    createHref: (kind) => `/${kind}/new`,
  };
}

describe('frontmatter-chips pure model & DOM builder (WW-071)', () => {
  it('deduplicates case-variant aliases while preserving first-authored casing', () => {
    const chips = resolveFrontmatterChips({
      key: 'aliases',
      values: ['Thrusters', 'thrusters', 'THRUSTERS', 'Barbell Thruster'],
      docKind: 'effort',
      docSlug: 'thruster',
      readOnly: true,
      referenceProvider: makeProvider(),
    });

    expect(chips.map((c) => c.displayText)).toEqual(['Thrusters', 'Barbell Thruster']);
    expect(chips.every((c) => c.kind === 'self-alias' && c.href === null)).toBe(true);
  });

  it('classifies self-aliases on effort and equipment definitions as non-link self-alias chips', () => {
    const provider = makeProvider();
    const effortChips = resolveFrontmatterChips({
      key: 'aliases',
      values: ['thrusters', 'front squat'],
      docKind: 'effort',
      docSlug: 'thruster',
      readOnly: false,
      referenceProvider: provider,
    });

    expect(effortChips).toEqual([
      expect.objectContaining({
        rawText: 'thrusters',
        displayText: 'thrusters',
        kind: 'self-alias',
        href: null,
        removable: true,
      }),
      expect.objectContaining({
        rawText: 'front squat',
        displayText: 'front squat',
        kind: 'reference',
        href: '/effort/front-squat',
        targetKind: 'effort',
        targetSlug: 'front-squat',
        removable: true,
      }),
    ]);

    const equipChips = resolveFrontmatterChips({
      key: 'aliases',
      values: ['kb', 'barbell'],
      docKind: 'equipment',
      docSlug: 'kettlebell',
      readOnly: true,
      referenceProvider: provider,
    });

    expect(equipChips[0]).toMatchObject({
      displayText: 'kb',
      kind: 'self-alias',
      href: null,
      removable: false,
    });
    expect(equipChips[1]).toMatchObject({
      displayText: 'barbell',
      kind: 'reference',
      href: '/equipment/barbell',
      removable: false,
    });
  });

  it('creates flat single-node DOM elements without nested spans or duplicate anchors', () => {
    const provider = makeProvider();
    const [selfChip, refChip] = resolveFrontmatterChips({
      key: 'aliases',
      values: ['thrusters', 'front squat'],
      docKind: 'effort',
      docSlug: 'thruster',
      readOnly: false,
      referenceProvider: provider,
    });

    const summarySelf = createFrontmatterChipElement(selfChip!, { variant: 'summary' });
    expect(summarySelf.tagName).toBe('SPAN');
    expect(summarySelf.getAttribute('data-frontmatter-chip')).toBe('self-alias');
    expect(summarySelf.querySelectorAll('span').length).toBe(0);
    expect(summarySelf.querySelectorAll('a').length).toBe(0);
    expect(summarySelf.textContent).toBe('thrusters');

    const summaryRef = createFrontmatterChipElement(refChip!, { variant: 'summary' });
    expect(summaryRef.tagName).toBe('A');
    expect(summaryRef.getAttribute('href')).toBe('/effort/front-squat');
    expect(summaryRef.getAttribute('data-frontmatter-chip')).toBe('reference');
    expect(summaryRef.querySelectorAll('span').length).toBe(0);

    const onRemove = vi.fn();
    const detailRef = createFrontmatterChipElement(refChip!, { variant: 'detail', onRemove });
    expect(detailRef.querySelectorAll('a').length).toBe(1);
    expect(detailRef.querySelectorAll('span').length).toBe(0);
    const rmBtn = detailRef.querySelector<HTMLButtonElement>('button[aria-label="Remove front squat"]');
    expect(rmBtn).not.toBeNull();
    rmBtn!.click();
    expect(onRemove).toHaveBeenCalledWith('front squat');
  });
});
