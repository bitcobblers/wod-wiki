import type { Section } from '../types/section';
import { parseDocumentSections } from './sectionParser';

export interface TimerTransformSelection {
  readonly from: number;
  readonly to: number;
}

export type TimerTransformAction =
  | 'wrapped-selection'
  | 'wrapped-block'
  | 'inserted-starter';

export interface TimerTransformResult {
  readonly content: string;
  readonly action: TimerTransformAction;
  /** Offset of the first character on the first body line inside the resulting ```time block. */
  readonly cursorPos: number;
}

const STARTER_TIMER_BODY = '10:00';
const OPEN_FENCE = '```time\n';
const CLOSE_FENCE = '\n```';

function isLeadingH1Title(section: Section): boolean {
  return (
    section.type === 'title' &&
    section.subtype === 'heading' &&
    /^#\s/.test(section.rawContent.trim())
  );
}

function isWrappableMarkdownSection(section: Section): boolean {
  if (section.type !== 'markdown' && section.type !== 'title') return false;
  if (isLeadingH1Title(section)) return false;
  return section.rawContent.trim().length > 0;
}

function isBlankMarkdownSection(section: Section): boolean {
  return (section.type === 'markdown' || section.type === 'title') && section.rawContent.trim().length === 0;
}

function wrapRangeInTimeFence(
  content: string,
  from: number,
  to: number,
  action: 'wrapped-selection' | 'wrapped-block',
): TimerTransformResult {
  const rawSlice = content.slice(from, to);
  const leadTrim = /^(?:[ \t]*\r?\n)*/.exec(rawSlice)?.[0].length ?? 0;
  const trailTrim = /(?:\r?\n[ \t]*)*$/.exec(rawSlice)?.[0].length ?? 0;
  const sliceFrom = from + leadTrim;
  const sliceTo = Math.max(sliceFrom, to - trailTrim);
  const body = content.slice(sliceFrom, sliceTo);

  const before = content.slice(0, sliceFrom);
  const after = content.slice(sliceTo);
  const leadingBreak = before.length > 0 && !before.endsWith('\n') ? '\n' : '';
  const trailingBreak = after.length > 0 && !after.startsWith('\n') ? '\n' : '';

  const wrapped = `${leadingBreak}${OPEN_FENCE}${body}${CLOSE_FENCE}${trailingBreak}`;
  const cursorPos = before.length + leadingBreak.length + OPEN_FENCE.length;

  return {
    content: `${before}${wrapped}${after}`,
    action,
    cursorPos,
  };
}

function insertStarterTimer(content: string): TimerTransformResult {
  const trimmedEnd = content.trimEnd();
  if (!trimmedEnd) {
    const next = `${OPEN_FENCE}${STARTER_TIMER_BODY}${CLOSE_FENCE}\n`;
    return {
      content: next,
      action: 'inserted-starter',
      cursorPos: OPEN_FENCE.length,
    };
  }
  const prefix = `${trimmedEnd}\n\n`;
  return {
    content: `${prefix}${OPEN_FENCE}${STARTER_TIMER_BODY}${CLOSE_FENCE}\n`,
    action: 'inserted-starter',
    cursorPos: prefix.length + OPEN_FENCE.length,
  };
}

function findContiguousUnwrappedBodyRange(sections: readonly Section[]): { from: number; to: number } | null {
  let startIndex = 0;
  while (startIndex < sections.length) {
    const sec = sections[startIndex];
    if (sec.type === 'frontmatter' || isBlankMarkdownSection(sec) || isLeadingH1Title(sec)) {
      startIndex++;
      continue;
    }
    break;
  }

  if (startIndex >= sections.length || !isWrappableMarkdownSection(sections[startIndex])) {
    return null;
  }

  const first = sections[startIndex];
  let lastNonBlank = first;
  for (let i = startIndex + 1; i < sections.length; i++) {
    const sec = sections[i];
    if (isBlankMarkdownSection(sec)) continue;
    if (isWrappableMarkdownSection(sec)) {
      lastNonBlank = sec;
      continue;
    }
    break;
  }

  return { from: first.from, to: lastNonBlank.to };
}

/**
 * Pure note-content transformation for "Add timer" actions (`Details > Add timer`,
 * toolbar/command triggers):
 * 1. If a live non-empty selection sits cleanly inside unwrapped markdown body
 *    (not overlapping frontmatter, leading H1, or fenced/embed blocks), wrap that
 *    selection in a column-0 ```` ```time ```` fence.
 * 2. If a collapsed cursor sits inside a wrappable markdown body section, wrap
 *    that section.
 * 3. Otherwise (no editor focus or cursor outside markdown body), wrap the
 *    contiguous unwrapped markdown body after frontmatter/H1 (stopping before
 *    existing fenced blocks).
 * 4. Fall back to appending a starter ```` ```time\n10:00\n``` ```` block only
 *    when no unwrapped body content exists.
 */
export function applyAddTimerToNote(
  content: string,
  selection?: TimerTransformSelection,
): TimerTransformResult {
  const sections = parseDocumentSections(content);

  if (selection) {
    const from = Math.max(0, Math.min(selection.from, content.length));
    const to = Math.max(from, Math.min(selection.to, content.length));

    if (from < to) {
      const selected = content.slice(from, to);
      if (selected.trim().length > 0) {
        const overlapping = sections.filter((sec) => sec.to > from && sec.from < to);
        const safeToWrap =
          overlapping.length > 0 &&
          overlapping.every((sec) => isWrappableMarkdownSection(sec) || isBlankMarkdownSection(sec));
        if (safeToWrap) {
          return wrapRangeInTimeFence(content, from, to, 'wrapped-selection');
        }
      }
    } else {
      const activeSection = sections.find((sec) => sec.from <= from && from <= sec.to);
      if (activeSection && isWrappableMarkdownSection(activeSection)) {
        return wrapRangeInTimeFence(content, activeSection.from, activeSection.to, 'wrapped-block');
      }
    }
  }

  const contiguous = findContiguousUnwrappedBodyRange(sections);
  if (contiguous) {
    return wrapRangeInTimeFence(content, contiguous.from, contiguous.to, 'wrapped-block');
  }

  return insertStarterTimer(content);
}
