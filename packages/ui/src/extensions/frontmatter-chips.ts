import type { FrontmatterReferenceProvider } from './frontmatter-preview';

export type FrontmatterChipKind =
  | 'tag'
  | 'reference'
  | 'unresolved-reference'
  | 'self-alias'
  | 'plain';

export type FrontmatterDefinitionKind = 'effort' | 'equipment' | null;

export interface FrontmatterChipModel {
  /** Authored token from YAML frontmatter. */
  rawText: string;
  /** Visible text rendered inside the chip. */
  displayText: string;
  /** Semantic chip classification (projected to `data-frontmatter-chip`). */
  kind: FrontmatterChipKind;
  /** Navigation target href when interactive; null for non-link chips and self-aliases. */
  href: string | null;
  targetKind?: 'effort' | 'equipment' | 'tag';
  targetSlug?: string;
  title?: string;
  removable: boolean;
}

export interface ResolveFrontmatterChipsInput {
  key: string;
  values: readonly string[];
  docKind?: FrontmatterDefinitionKind;
  docSlug?: string | null;
  docOwnName?: string | null;
  readOnly: boolean;
  referenceProvider?: FrontmatterReferenceProvider | null;
  /** Render `#` prefix on tag chips (used by the compact summary row). */
  hashPrefix?: boolean;
  /**
   * When true, treat unresolved effort/equipment references as `unresolved-reference`
   * (detail view destructive styling). Summary rows leave unresolved chips neutral.
   */
  highlightUnresolved?: boolean;
}

export interface CreateFrontmatterChipOptions {
  variant: 'summary' | 'detail';
  onRemove?: (rawText: string) => void;
  removeAriaLabel?: (chip: FrontmatterChipModel) => string;
}

export const TAG_CATEGORY_SUMMARY_KEYS: Record<string, true> = {
  tag: true,
  tags: true,
  category: true,
  domain: true,
  format: true,
  quality: true,
  intent: true,
  discipline: true,
  intensity: true,
  intensitytier: true,
  sound: true,
};

export function isAliasProperty(key: string): boolean {
  const norm = key.trim().toLowerCase();
  return norm === 'alias' || norm === 'aliases';
}

export function isTagProperty(key: string): boolean {
  const norm = key.trim().toLowerCase();
  return norm === 'tag' || norm === 'tags' || norm === 'category';
}

/**
 * True when an alias chip's resolved destination points back to the current
 * definition document itself (a self-linking no-op, WW-071).
 */
export function isSelfReferenceHref(
  docKind: FrontmatterDefinitionKind | undefined,
  docSlug: string | null | undefined,
  docOwnName: string | null | undefined,
  matchSlug: string,
  href: string,
  referenceProvider: FrontmatterReferenceProvider,
): boolean {
  const normMatch = matchSlug.trim().toLowerCase();
  const normDocSlug = typeof docSlug === 'string' ? docSlug.trim().toLowerCase() : '';
  if (normDocSlug && normDocSlug === normMatch) return true;

  if ((docKind === 'effort' || docKind === 'equipment') && docOwnName?.trim()) {
    const ownMatch =
      docKind === 'effort'
        ? referenceProvider.resolveEffort(docOwnName.trim())
        : referenceProvider.resolveEquipment(docOwnName.trim());
    if (ownMatch && ownMatch.slug.trim().toLowerCase() === normMatch) return true;
  }

  if (typeof window !== 'undefined' && window.location?.pathname) {
    const currentPath = window.location.pathname.replace(/\/+$/, '');
    const targetPath = href.split(/[?#]/)[0]?.replace(/\/+$/, '') ?? '';
    if (currentPath && targetPath && currentPath === targetPath) return true;
  }

  return false;
}

/**
 * Resolve frontmatter property list values into a deduplicated, semantic array
 * of chip models shared by both compact summary and detailed property rows.
 */
export function resolveFrontmatterChips(
  input: ResolveFrontmatterChipsInput,
): FrontmatterChipModel[] {
  const {
    key,
    values,
    docKind = null,
    docSlug,
    docOwnName,
    readOnly,
    referenceProvider,
    hashPrefix = false,
    highlightUnresolved = false,
  } = input;

  const normKey = key.trim().toLowerCase();
  const aliasRow = isAliasProperty(normKey);
  const isEffortRefKey = normKey === 'effort' || normKey === 'metrics.effort';
  const isEquipmentRefKey = normKey === 'equipment' || normKey === 'metrics.equipment';
  const isTagSummaryKey = Boolean(TAG_CATEGORY_SUMMARY_KEYS[normKey]);
  const isTagRow = isTagProperty(normKey);

  const seen = new Set<string>();
  const chips: FrontmatterChipModel[] = [];

  for (const rawValue of values) {
    const rawText = rawValue.trim();
    if (!rawText) continue;
    const dedupeKey = rawText.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);

    if (aliasRow) {
      if (referenceProvider && (docKind === 'effort' || docKind === 'equipment')) {
        const match =
          docKind === 'effort'
            ? referenceProvider.resolveEffort(rawText)
            : referenceProvider.resolveEquipment(rawText);
        if (match) {
          const candidateHref = referenceProvider.openHref(docKind, match.slug);
          if (isSelfReferenceHref(docKind, docSlug, docOwnName, match.slug, candidateHref, referenceProvider)) {
            chips.push({
              rawText,
              displayText: rawText,
              kind: 'self-alias',
              href: null,
              title: 'Alias for this definition',
              removable: !readOnly,
            });
            continue;
          }
          chips.push({
            rawText,
            displayText: rawText,
            kind: 'reference',
            href: candidateHref,
            targetKind: docKind,
            targetSlug: match.slug,
            title: `Open ${match.label}`,
            removable: !readOnly,
          });
          continue;
        }
        chips.push({
          rawText,
          displayText: rawText,
          kind: 'self-alias',
          href: null,
          title: 'Alias for this definition',
          removable: !readOnly,
        });
        continue;
      }

      chips.push({
        rawText,
        displayText: rawText,
        kind: docKind === 'effort' || docKind === 'equipment' ? 'self-alias' : 'plain',
        href: null,
        title: docKind === 'effort' || docKind === 'equipment' ? 'Alias for this definition' : undefined,
        removable: !readOnly,
      });
      continue;
    }

    if (isEffortRefKey || isEquipmentRefKey) {
      const targetKind: 'effort' | 'equipment' = isEffortRefKey ? 'effort' : 'equipment';
      const match = referenceProvider
        ? targetKind === 'effort'
          ? referenceProvider.resolveEffort(rawText)
          : referenceProvider.resolveEquipment(rawText)
        : null;
      if (match && referenceProvider) {
        chips.push({
          rawText,
          displayText: match.label,
          kind: 'reference',
          href: referenceProvider.openHref(targetKind, match.slug),
          targetKind,
          targetSlug: match.slug,
          title: `Open ${match.label}`,
          removable: !readOnly,
        });
      } else {
        chips.push({
          rawText,
          displayText: rawText,
          kind: highlightUnresolved ? 'unresolved-reference' : 'plain',
          href: null,
          removable: !readOnly,
        });
      }
      continue;
    }

    if (isTagSummaryKey || isTagRow) {
      const match = hashPrefix ? (referenceProvider?.resolveTag?.(rawText, normKey) ?? null) : null;
      const displayText = hashPrefix ? `#${rawText}` : rawText;
      chips.push({
        rawText,
        displayText,
        kind: 'tag',
        href:
          match && referenceProvider
            ? referenceProvider.openHref('tag', match.slug, match.type ?? normKey)
            : null,
        ...(match ? { targetKind: 'tag' as const, targetSlug: match.slug } : {}),
        removable: !readOnly,
      });
      continue;
    }

    chips.push({
      rawText,
      displayText: rawText,
      kind: 'plain',
      href: null,
      removable: !readOnly,
    });
  }

  return chips;
}

function createChipCloseIcon(): SVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2.5');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('class', 'h-2.5 w-2.5');

  const l1 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  l1.setAttribute('x1', '18');
  l1.setAttribute('x2', '6');
  l1.setAttribute('y1', '6');
  l1.setAttribute('y2', '18');
  svg.appendChild(l1);

  const l2 = document.createElementNS('http://www.w3.org/2000/svg', 'line');
  l2.setAttribute('x1', '6');
  l2.setAttribute('x2', '18');
  l2.setAttribute('y1', '6');
  l2.setAttribute('y2', '18');
  svg.appendChild(l2);

  return svg;
}

const SUMMARY_CHIP_CLASS =
  'inline-flex max-w-full items-center truncate rounded-md border border-border/60 bg-muted/40 px-2 py-0.5 text-xs text-foreground';

function detailChipClass(kind: FrontmatterChipKind): string {
  if (kind === 'unresolved-reference') {
    return 'group/pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-destructive/10 text-destructive border border-destructive/30';
  }
  if (kind === 'reference' || kind === 'self-alias') {
    return 'group/pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-muted/50 text-foreground border border-border/60';
  }
  return 'group/pill inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-muted/40 text-foreground/90 border border-border/60';
}

/**
 * Construct a flat, deduplicated DOM element for a single frontmatter chip:
 * - Zero redundant nested `<span><span>` wrappers.
 * - Strictly one `<a>` anchor when `chip.href` is non-null, zero when null.
 */
export function createFrontmatterChipElement(
  chip: FrontmatterChipModel,
  opts: CreateFrontmatterChipOptions,
): HTMLElement {
  if (opts.variant === 'summary') {
    if (chip.href) {
      const link = document.createElement('a');
      link.href = chip.href;
      link.textContent = chip.displayText;
      link.dataset.frontmatterChip = chip.kind;
      link.className = `${SUMMARY_CHIP_CLASS} hover:underline cursor-pointer`;
      if (chip.title) link.title = chip.title;
      return link;
    }

    const span = document.createElement('span');
    span.textContent = chip.displayText;
    span.dataset.frontmatterChip = chip.kind;
    span.className = SUMMARY_CHIP_CLASS;
    if (chip.title) span.title = chip.title;
    return span;
  }

  const baseClass = detailChipClass(chip.kind);
  const canRemove = Boolean(chip.removable && opts.onRemove);

  if (!canRemove) {
    if (chip.href) {
      const link = document.createElement('a');
      link.href = chip.href;
      link.textContent = chip.displayText;
      link.dataset.frontmatterChip = chip.kind;
      link.className = `${baseClass} hover:underline cursor-pointer`;
      if (chip.title) link.title = chip.title;
      return link;
    }

    const span = document.createElement('span');
    span.textContent = chip.displayText;
    span.dataset.frontmatterChip = chip.kind;
    span.className = baseClass;
    if (chip.title) span.title = chip.title;
    return span;
  }

  const rmBtn = document.createElement('button');
  rmBtn.type = 'button';
  rmBtn.tabIndex = -1;
  const ariaLabel = opts.removeAriaLabel
    ? opts.removeAriaLabel(chip)
    : chip.kind === 'tag'
      ? `Remove tag ${chip.rawText}`
      : `Remove ${chip.rawText}`;
  rmBtn.setAttribute('aria-label', ariaLabel);
  rmBtn.className =
    'inline-flex items-center justify-center text-muted-foreground/50 hover:text-destructive cursor-pointer transition-colors';
  rmBtn.appendChild(createChipCloseIcon());
  rmBtn.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    opts.onRemove!(chip.rawText);
  });

  if (chip.href) {
    const wrapper = document.createElement('span');
    wrapper.className = baseClass;
    const link = document.createElement('a');
    link.href = chip.href;
    link.textContent = chip.displayText;
    link.dataset.frontmatterChip = chip.kind;
    link.className = 'hover:underline cursor-pointer';
    if (chip.title) link.title = chip.title;
    wrapper.appendChild(link);
    wrapper.appendChild(rmBtn);
    return wrapper;
  }

  const span = document.createElement('span');
  span.dataset.frontmatterChip = chip.kind;
  span.className = baseClass;
  if (chip.title) span.title = chip.title;
  span.appendChild(document.createTextNode(chip.displayText));
  span.appendChild(rmBtn);
  return span;
}
