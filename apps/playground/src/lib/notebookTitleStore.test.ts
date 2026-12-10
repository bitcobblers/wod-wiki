import { afterEach, describe, expect, it } from 'vitest';
import {
  clearResolvedNotebookTitles,
  getNotebookTitlesVersion,
  hasRegisteredNotebookTitle,
  hydrateNotebookTitlesFromNotes,
  registerNotebookTitle,
  registerNotebookTitlesBatch,
  resolveNotebookDisplayTitle,
  subscribeNotebookTitles,
} from './notebookTitleStore';
import { toDisplayName } from '@/repositories/groupings';
import type { Note } from '@bitcobblers/wod-wiki-core';

describe('notebookTitleStore (WW-101)', () => {
  afterEach(() => {
    clearResolvedNotebookTitles();
  });

  it('notifies subscribers only when title values actually change and preserves acronyms', () => {
    let notifications = 0;
    const unsub = subscribeNotebookTitles(() => {
      notifications += 1;
    });
    const v0 = getNotebookTitlesVersion();

    registerNotebookTitle('qa-strength', 'QA Strength');
    expect(notifications).toBe(1);
    expect(getNotebookTitlesVersion()).toBe(v0 + 1);
    expect(hasRegisteredNotebookTitle('qa-strength')).toBe(true);
    expect(resolveNotebookDisplayTitle('qa-strength')).toBe('QA Strength');

    // Duplicate registration with same title is a no-op
    registerNotebookTitle('qa-strength', 'QA Strength');
    expect(notifications).toBe(1);

    // Rename emits once
    registerNotebookTitle('qa-strength', 'QA Strength — Phase 2');
    expect(notifications).toBe(2);
    expect(resolveNotebookDisplayTitle('qa-strength')).toBe('QA Strength — Phase 2');

    // Clearing removes registration and falls back to acronym-aware humanized slug
    registerNotebookTitle('qa-strength', null);
    expect(notifications).toBe(3);
    expect(hasRegisteredNotebookTitle('qa-strength')).toBe(false);
    expect(resolveNotebookDisplayTitle('qa-strength')).toBe('QA Strength');
    expect(toDisplayName('does-not-exist-qa')).toBe('Does Not Exist QA');
    expect(resolveNotebookDisplayTitle('does-not-exist-qa')).toBe('Does Not Exist QA');

    unsub();
  });

  it('batch-registers and hydrates notebook landing notes with a single emission', () => {
    let notifications = 0;
    const unsub = subscribeNotebookTitles(() => {
      notifications += 1;
    });

    registerNotebookTitlesBatch([
      ['hiit-lab', 'HIIT Lab'],
      ['oly-prep', 'OLY Prep'],
    ]);
    expect(notifications).toBe(1);
    expect(resolveNotebookDisplayTitle('hiit-lab')).toBe('HIIT Lab');
    expect(resolveNotebookDisplayTitle('oly-prep')).toBe('OLY Prep');

    hydrateNotebookTitlesFromNotes([
      {
        id: 'notebook/emom-club',
        title: 'EMOM Club',
        rawContent: '# EMOM Club\n',
        blocks: {},
        createdAt: 1,
        sourceRevision: 1,
        type: 'note',
        notebookId: 'notebook/emom-club',
      } satisfies Note,
    ]);
    expect(notifications).toBe(2);
    expect(resolveNotebookDisplayTitle('emom-club')).toBe('EMOM Club');

    unsub();
  });
});
