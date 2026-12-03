/**
 * Note title display & authoring helpers.
 *
 * `normalizeNoteTitle` strips accidental Markdown heading markers for UI display.
 * `deriveNoteTitle` and `applyNoteRenameToContent` define canonical precedence
 * across frontmatter `title:`, leading H1 `# Heading`, and explicit `note.title`.
 */
import { patchFrontmatterProperty } from '@bitcobblers/wod-wiki-core';
import { parseFrontmatterBody } from '@bitcobblers/wod-wiki-wql';

const MARKDOWN_HEADING_RE = /^#{1,6}\s+/;
const FRONTMATTER_BLOCK_RE = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;

/**
 * Strip leading Markdown heading markers (e.g. `# Welcome workout` →
 * `Welcome workout`) and trim whitespace. Returns an empty string for
 * blank/whitespace-only titles so callers can render a placeholder.
 */
export function normalizeNoteTitle(title: string | undefined | null): string {
    return (title ?? '').replace(MARKDOWN_HEADING_RE, '').trim();
}

/** Extract frontmatter `title:` scalar if present and non-empty. */
export function extractFrontmatterTitle(rawContent: string): string | undefined {
    const match = rawContent.match(FRONTMATTER_BLOCK_RE);
    if (!match) return undefined;
    const meta = parseFrontmatterBody(match[1]);
    const raw = meta.title;
    if (typeof raw === 'string' || typeof raw === 'number') {
        const normalized = normalizeNoteTitle(String(raw));
        return normalized || undefined;
    }
    return undefined;
}

/** Extract the first H1 markdown heading title from raw note content (outside frontmatter). */
export function extractHeadingTitle(rawContent: string): string | undefined {
    const withoutFrontmatter = rawContent.replace(FRONTMATTER_BLOCK_RE, '');
    const match = withoutFrontmatter.match(/^#\s+(.+)$/m);
    return match ? match[1].trim() || undefined : undefined;
}

/**
 * Canonical title precedence:
 * 1. Frontmatter `title:`
 * 2. Leading H1 `# Heading` outside frontmatter
 * 3. Explicit fallback `note.title`
 */
export function deriveNoteTitle(rawContent: string, fallbackTitle?: string): string | undefined {
    return (
        extractFrontmatterTitle(rawContent) ??
        extractHeadingTitle(rawContent) ??
        (normalizeNoteTitle(fallbackTitle) || undefined)
    );
}

function replaceFirstBodyHeading(rawContent: string, nextHeading: string): string | null {
    const fmMatch = rawContent.match(FRONTMATTER_BLOCK_RE);
    const prefix = fmMatch ? fmMatch[0] : '';
    const body = rawContent.slice(prefix.length);
    const headingMatch = body.match(/^(#\s+)(.+?)(\r?)$/m);
    if (!headingMatch || headingMatch.index === undefined) return null;
    const start = headingMatch.index;
    const end = start + headingMatch[0].length;
    return `${prefix}${body.slice(0, start)}# ${nextHeading}${headingMatch[3]}${body.slice(end)}`;
}

/**
 * Apply an explicit Note rename to raw Markdown content:
 * - If frontmatter `title:` exists, update it (and also update a matching leading H1 if present).
 * - Otherwise if a leading H1 `# Heading` exists in the body, update that H1 line.
 * - Otherwise (headingless note with no frontmatter `title:`), keep `rawContent` untouched.
 */
export function applyNoteRenameToContent(
    rawContent: string,
    nextTitle: string,
    previousTitle?: string,
): string {
    const clean = normalizeNoteTitle(nextTitle);
    if (!clean) return rawContent;

    const fmMatch = rawContent.match(FRONTMATTER_BLOCK_RE);
    const hasFrontmatterTitleKey = fmMatch
        ? Object.prototype.hasOwnProperty.call(parseFrontmatterBody(fmMatch[1]), 'title')
        : false;

    if (hasFrontmatterTitleKey) {
        let updated = patchFrontmatterProperty(rawContent, ['title'], clean);
        const prevClean = normalizeNoteTitle(previousTitle);
        const existingH1 = extractHeadingTitle(updated);
        if (prevClean && existingH1 && existingH1.toLowerCase() === prevClean.toLowerCase()) {
            updated = replaceFirstBodyHeading(updated, clean) ?? updated;
        }
        return updated;
    }

    return replaceFirstBodyHeading(rawContent, clean) ?? rawContent;
}
