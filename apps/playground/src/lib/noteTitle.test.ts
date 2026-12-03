import { describe, expect, it } from 'vitest';
import {
    applyNoteRenameToContent,
    deriveNoteTitle,
    extractFrontmatterTitle,
    extractHeadingTitle,
    normalizeNoteTitle,
} from './noteTitle';

describe('normalizeNoteTitle', () => {
    it('strips leading Markdown heading markers', () => {
        expect(normalizeNoteTitle('# Welcome workout')).toBe('Welcome workout');
        expect(normalizeNoteTitle('## Warm-up run')).toBe('Warm-up run');
    });

    it('leaves clean titles unchanged', () => {
        expect(normalizeNoteTitle('Fran')).toBe('Fran');
        expect(normalizeNoteTitle('Heavy squat day')).toBe('Heavy squat day');
    });

    it('returns an empty string for blank or whitespace-only titles', () => {
        expect(normalizeNoteTitle('')).toBe('');
        expect(normalizeNoteTitle('   ')).toBe('');
        expect(normalizeNoteTitle(null)).toBe('');
        expect(normalizeNoteTitle(undefined)).toBe('');
    });

    it('does not strip hashes without following whitespace', () => {
        expect(normalizeNoteTitle('#hashtag')).toBe('#hashtag');
    });
});

describe('noteTitle derivation and rename patching (WW-217)', () => {
    it('extractFrontmatterTitle reads frontmatter title scalar and ignores comments inside frontmatter', () => {
        const doc = '---\n# comment inside yaml\ntitle: "Engine Builder"\ntags: [cardio]\n---\n# Body Heading\n';
        expect(extractFrontmatterTitle(doc)).toBe('Engine Builder');
        expect(extractHeadingTitle(doc)).toBe('Body Heading');
        expect(deriveNoteTitle(doc, 'Fallback')).toBe('Engine Builder');
    });

    it('deriveNoteTitle falls back from frontmatter title to H1 to explicit metadata title', () => {
        expect(deriveNoteTitle('# H1 Title\n\nBody', 'Fallback')).toBe('H1 Title');
        expect(deriveNoteTitle('10 Push-ups\n', 'Headingless Title')).toBe('Headingless Title');
        expect(deriveNoteTitle('10 Push-ups\n', '')).toBeUndefined();
    });

    it('applyNoteRenameToContent updates frontmatter title and matching H1', () => {
        const doc = '---\ntitle: Old Title\ntags: [strength]\n---\n# Old Title\n\n5x5 Squat\n';
        const next = applyNoteRenameToContent(doc, 'New Title', 'Old Title');
        expect(next).toContain('title: New Title');
        expect(next).toContain('# New Title');
        expect(next).toContain('tags: [strength]');
        expect(next).toContain('5x5 Squat');
    });

    it('applyNoteRenameToContent updates leading H1 when no frontmatter title exists', () => {
        const doc = '---\ntags: [strength]\n---\n# Morning Lift\n\n5x5 Squat\n';
        const next = applyNoteRenameToContent(doc, 'Evening Lift', 'Morning Lift');
        expect(next).toBe('---\ntags: [strength]\n---\n# Evening Lift\n\n5x5 Squat\n');
    });

    it('applyNoteRenameToContent leaves headingless notes untouched', () => {
        const doc = '10 Push-ups\n20 Air Squats\n';
        expect(applyNoteRenameToContent(doc, 'Quick Burner', 'Untitled note')).toBe(doc);
    });
});
