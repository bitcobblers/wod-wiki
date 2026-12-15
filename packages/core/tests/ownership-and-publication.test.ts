import { describe, expect, it } from 'vitest';
import {
  BUILTIN_NOTEBOOKS,
  EDITABLE_BUILTIN_NOTEBOOK_SLUGS,
  HIDDEN_SYSTEM_NOTEBOOK_SLUGS,
  PROPERTY_NOTE_KINDS,
  SYSTEM_CONTENT_NOTE_KINDS,
  derivePublicationStatusLabel,
  derivePublicationVisibility,
  getNotebookCapabilities,
  isEditableBuiltInNotebook,
  isHiddenSystemNotebook,
  isNonPublishableNotebook,
  isNoteEditable,
  isPropertyNoteKind,
  isPublishableNotebookLanding,
  isSystemNoteKind,
  isSystemReadOnlyNotebook,
  isUserStreamNoteKind,
  isUserVisibleNotebookTarget,
  projectPromotionNotebookRows,
  projectWritableNotebookTargets,
  resolveNoteOwnership,
  resolveNotebookName,
  type Note,
  type NoteKind,
} from '../src/index';

describe('Note authorship, retention & publication helpers', () => {
  it('classifies user notes inside private vs publishable notebooks', () => {
    const journalNote: Partial<Note> = {
      id: 'user-1',
      seedOrigin: 'user',
      notebookId: 'notebook/journal',
    };
    expect(resolveNoteOwnership(journalNote)).toEqual({
      kind: 'user',
      editable: true,
      canPublish: true,
      sourceNotebookId: 'notebook/journal',
    });

    const userNbNote: Partial<Note> = {
      id: 'user-2',
      seedOrigin: 'user',
      notebookIds: ['notebook/journal', 'notebook/benchmarks'],
    };
    expect(resolveNoteOwnership(userNbNote, 'user', 'notebook/benchmarks')).toEqual({
      kind: 'user',
      editable: true,
      canPublish: true,
      sourceNotebookId: 'notebook/benchmarks',
    });

    const customNote: Partial<Note> = {
      id: 'user-3',
      seedOrigin: 'user',
      notebookId: 'notebook/custom',
    };
    expect(resolveNoteOwnership(customNote)).toEqual({
      kind: 'user',
      editable: true,
      canPublish: true,
      sourceNotebookId: 'notebook/custom',
    });

    const userDashboard: Partial<Note> = {
      id: 'user-dash-1',
      type: 'dashboard',
    };
    expect(resolveNoteOwnership(userDashboard, 'feed', 'notebook/dashboards')).toEqual({
      kind: 'user',
      editable: true,
      canPublish: false,
      sourceNotebookId: 'notebook/dashboards',
    });
    expect(isNoteEditable(userDashboard, 'feed', 'notebook/dashboards')).toBe(true);
  });

  it('keeps local user journal and playground notes cloned from system templates as user-owned and editable', () => {
    const journalFromGuide: Partial<Note> = {
      id: 'user-journal-from-guide',
      type: 'journal',
      seedOrigin: 'user',
      sourceId: 'guides:page/guide-clock',
    };
    expect(resolveNoteOwnership(journalFromGuide)).toEqual({
      kind: 'user',
      editable: true,
      canPublish: false,
      sourceNotebookId: 'notebook/journal',
    });
    expect(isNoteEditable(journalFromGuide)).toBe(true);

    const playgroundFromSystemNb: Partial<Note> = {
      id: 'user-pg-from-defaults',
      type: 'playground',
      sourceId: 'notebook:defaults/starter',
      provenance: {
        sourceNoteId: 'defaults-starter',
        sourceNotebookId: 'notebook/defaults',
      },
    };
    expect(resolveNoteOwnership(playgroundFromSystemNb)).toEqual({
      kind: 'user',
      editable: true,
      canPublish: false,
      sourceNotebookId: 'notebook/defaults',
    });
    expect(isNoteEditable(playgroundFromSystemNb)).toBe(true);

    // Explicit read-only notebookId or seed/feed stamps remain non-user
    expect(
      resolveNoteOwnership({
        id: 'seed-journal-stub',
        type: 'journal',
        seedOrigin: 'seed',
        sourceId: 'guides:page/guide-clock',
      }).kind,
    ).toBe('system');
    expect(
      resolveNoteOwnership({
        id: 'explicit-ro-journal',
        type: 'journal',
        notebookId: 'notebook/guides',
      }).kind,
    ).toBe('system');
  });

  it('classifies live feed notes, remote indexed previews, system notes, and archived feed notes', () => {
    const liveFeed: Partial<Note> = {
      id: 'seed-fran',
      seedOrigin: 'seed',
      feedOrigin: 'feed',
      feedSourceId: 'sport-crossfit',
      sourceId: 'notebook:crossfit-girls/fran',
      retention: 'session-pinned',
    };
    expect(resolveNoteOwnership(liveFeed)).toEqual({
      kind: 'feed',
      editable: false,
      canPublish: false,
      feedSourceId: 'sport-crossfit',
      sourceNotebookId: 'notebook/crossfit-girls',
      upstreamStatus: 'live',
    });
    expect(isNoteEditable(liveFeed)).toBe(false);

    // Remote indexed previews carry notebookId for display, but are still non-editable feed items
    const remoteIndexed: Partial<Note> = {
      id: 'remote:peer-kb:uuid-1',
      notebookId: 'notebook/snatch-cycle',
      sourceId: 'notebook:snatch-cycle/day-1',
      feedOrigin: 'feed',
      feedSourceId: 'peer-kb',
      seedOrigin: 'seed',
      retention: 'indexed',
    };
    expect(resolveNoteOwnership(remoteIndexed, 'user', 'notebook/snatch-cycle')).toEqual({
      kind: 'feed',
      editable: false,
      canPublish: false,
      feedSourceId: 'peer-kb',
      sourceNotebookId: 'notebook/snatch-cycle',
      upstreamStatus: 'live',
    });
    expect(isNoteEditable(remoteIndexed, 'user')).toBe(false);

    const systemGuide: Partial<Note> = {
      id: 'guide-clock',
      sourceId: 'guides:page/guide-clock',
      seedOrigin: 'seed',
      feedOrigin: 'feed',
      feedSourceId: 'core',
    };
    expect(resolveNoteOwnership(systemGuide)).toEqual({
      kind: 'system',
      editable: false,
      canPublish: false,
      feedSourceId: 'core',
      sourceNotebookId: 'notebook/guides',
    });

    const archivedFeed: Partial<Note> = {
      id: 'seed-fran',
      seedOrigin: 'seed',
      feedOrigin: 'feed',
      feedSourceId: 'sport-crossfit',
      sourceId: 'notebook:crossfit-girls/fran',
      retention: 'session-pinned',
      upstreamStatus: 'unsubscribed',
    };
    expect(resolveNoteOwnership(archivedFeed)).toEqual({
      kind: 'feed-archived',
      editable: false,
      canPublish: false,
      feedSourceId: 'sport-crossfit',
      sourceNotebookId: 'notebook/crossfit-girls',
      upstreamStatus: 'unsubscribed',
    });
    expect(isNoteEditable(archivedFeed)).toBe(false);
  });

  it('distinguishes non-owned notes from Private in publication helpers', () => {
    const feedSummary = derivePublicationVisibility({
      notebookPublic: true,
      publicSessions: 2,
      totalSessions: 3,
      ownership: resolveNoteOwnership({
        id: 'seed-1',
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'peer',
        sourceId: 'notebook:girls/fran',
      }),
    });
    expect(feedSummary.canPublish).toBe(false);
    expect(feedSummary.notebookPublic).toBe(false);
    expect(feedSummary.displayLabel).toBe('Subscribed Feed');
    expect(feedSummary.displayLabel).not.toBe('Private');

    expect(derivePublicationStatusLabel('Private', { kind: 'feed-archived' })).toBe('Archived Feed');
    expect(derivePublicationStatusLabel('Private', { kind: 'system' })).toBe('System');

    expect(
      isPublishableNotebookLanding({
        id: 'notebook/my-wods',
        notebookId: 'notebook/my-wods',
        seedOrigin: 'user',
      }),
    ).toBe(true);
    expect(
      isPublishableNotebookLanding({
        id: 'notebook/my-wods',
        notebookId: 'notebook/my-wods',
        seedOrigin: 'seed',
        feedOrigin: 'feed',
      }),
    ).toBe(false);
  });

  it('exposes plain NoteKind predicates, Note.bodyVersion, and hidden system notebook helpers', () => {
    expect(PROPERTY_NOTE_KINDS).toEqual(['effort', 'equipment', 'tag', 'tag-type']);
    expect(SYSTEM_CONTENT_NOTE_KINDS).toEqual(['guide', 'dashboard']);

    const kinds: NoteKind[] = [
      'note',
      'journal',
      'playground',
      'page',
      'effort',
      'equipment',
      'tag',
      'tag-type',
      'guide',
      'dashboard',
    ];
    for (const kind of kinds) {
      expect(kind.startsWith('note-')).toBe(false);
    }

    expect(isPropertyNoteKind('effort')).toBe(true);
    expect(isPropertyNoteKind('equipment')).toBe(true);
    expect(isPropertyNoteKind('tag')).toBe(true);
    expect(isPropertyNoteKind('tag-type')).toBe(true);
    expect(isPropertyNoteKind('guide')).toBe(false);
    expect(isPropertyNoteKind(undefined)).toBe(false);

    expect(isSystemNoteKind('effort')).toBe(true);
    expect(isSystemNoteKind('equipment')).toBe(true);
    expect(isSystemNoteKind('tag')).toBe(true);
    expect(isSystemNoteKind('tag-type')).toBe(true);
    expect(isSystemNoteKind('guide')).toBe(true);
    expect(isSystemNoteKind('dashboard')).toBe(true);
    expect(isSystemNoteKind('note')).toBe(false);
    expect(isSystemNoteKind(null)).toBe(false);

    expect(isUserStreamNoteKind('note')).toBe(true);
    expect(isUserStreamNoteKind('journal')).toBe(true);
    expect(isUserStreamNoteKind('playground')).toBe(true);
    expect(isUserStreamNoteKind('page')).toBe(true);
    expect(isUserStreamNoteKind(undefined)).toBe(true);
    expect(isUserStreamNoteKind('')).toBe(false);
    expect(isUserStreamNoteKind('effort')).toBe(false);
    expect(isUserStreamNoteKind('guide')).toBe(false);
    expect(isUserStreamNoteKind('dashboard')).toBe(false);

    const lazyCachedNote: Partial<Note> = {
      id: 'lazy-1',
      sourceRevision: 2,
      bodyVersion: 1,
      retention: 'cached',
    };
    expect(lazyCachedNote.bodyVersion).toBe(1);

    for (const slug of ['defaults', 'custom', 'guides', 'efforts', 'equipment', 'dashboards']) {
      expect(isHiddenSystemNotebook(slug)).toBe(true);
      expect(isHiddenSystemNotebook(`notebook/${slug}`)).toBe(true);
      expect(BUILTIN_NOTEBOOKS.find((b) => b.slug === slug)?.hidden).toBe(true);
    }
    for (const slug of ['journal', 'playground', 'my-training']) {
      expect(isHiddenSystemNotebook(slug)).toBe(false);
      expect(isHiddenSystemNotebook(`notebook/${slug}`)).toBe(false);
    }
    expect(BUILTIN_NOTEBOOKS.find((b) => b.slug === 'journal')?.hidden).toBeUndefined();
    expect(BUILTIN_NOTEBOOKS.find((b) => b.slug === 'playground')?.hidden).toBeUndefined();

    // Backward compatibility: custom stays editable & publishable check stays unaffected
    expect(isSystemReadOnlyNotebook('notebook/custom')).toBe(false);
    expect(isNonPublishableNotebook('notebook/custom')).toBe(false);
  });

  it('recognizes explicit Note.type for guide, effort, equipment, tag, and tag-type in resolveNoteOwnership', () => {
    const expectedNotebooks: Array<[NoteKind, string]> = [
      ['guide', 'notebook/guides'],
      ['effort', 'notebook/efforts'],
      ['equipment', 'notebook/equipment'],
      ['tag', 'notebook/defaults'],
      ['tag-type', 'notebook/defaults'],
    ];

    for (const [type, expectedNb] of expectedNotebooks) {
      const systemNote: Partial<Note> = { id: `sys-${type}`, type };
      expect(resolveNoteOwnership(systemNote)).toEqual({
        kind: 'system',
        editable: false,
        canPublish: false,
        sourceNotebookId: expectedNb,
      });
      expect(isNoteEditable(systemNote)).toBe(false);

      const feedNote: Partial<Note> = {
        id: `feed-${type}`,
        type,
        seedOrigin: 'seed',
        feedOrigin: 'feed',
        feedSourceId: 'coach-kb',
      };
      expect(resolveNoteOwnership(feedNote)).toEqual({
        kind: 'feed',
        editable: false,
        canPublish: false,
        feedSourceId: 'coach-kb',
        sourceNotebookId: expectedNb,
        upstreamStatus: 'live',
      });
      expect(isNoteEditable(feedNote)).toBe(false);

      const userOverride: Partial<Note> = {
        id: `override/custom/${type}/demo`,
        type,
        notebookId: 'notebook/custom',
        seedOrigin: 'user',
      };
      expect(resolveNoteOwnership(userOverride)).toEqual({
        kind: 'user',
        editable: true,
        canPublish: true,
        sourceNotebookId: 'notebook/custom',
      });
      expect(isNoteEditable(userOverride)).toBe(true);
    }
  });

  it('WW-176: allows editing built-in journal while keeping delete disabled and other built-ins non-editable', () => {
    expect(EDITABLE_BUILTIN_NOTEBOOK_SLUGS).toEqual(['journal']);
    expect(isEditableBuiltInNotebook('journal')).toBe(true);
    expect(isEditableBuiltInNotebook('notebook/journal')).toBe(true);
    for (const slug of ['playground', 'custom', 'defaults', 'guides', 'efforts', 'equipment', 'dashboards', 'my-wods']) {
      expect(isEditableBuiltInNotebook(slug)).toBe(false);
      expect(isEditableBuiltInNotebook(`notebook/${slug}`)).toBe(false);
    }

    // Journal with origin: 'default' or local feedId is editable but non-deletable
    expect(getNotebookCapabilities({ slug: 'journal', origin: 'default' })).toEqual({
      slug: 'journal',
      isBuiltIn: true,
      isSystem: false,
      canEdit: true,
      canDelete: false,
      canTogglePublic: true,
    });
    expect(getNotebookCapabilities({ notebookId: 'notebook/journal', feedId: 'local' })).toEqual({
      slug: 'journal',
      isBuiltIn: true,
      isSystem: false,
      canEdit: true,
      canDelete: false,
      canTogglePublic: true,
    });
    // Subscribed feed notebook cannot be edited even if slug happens to match
    expect(getNotebookCapabilities({ slug: 'journal', origin: 'feed', feedId: 'peer-kb' })).toEqual({
      slug: 'journal',
      isBuiltIn: true,
      isSystem: false,
      canEdit: false,
      canDelete: false,
      canTogglePublic: false,
    });

    // Non-editable built-ins remain non-editable and non-deletable
    for (const slug of ['playground', 'custom', 'defaults', 'guides', 'efforts', 'equipment', 'dashboards']) {
      const caps = getNotebookCapabilities({ slug, origin: 'default' });
      expect(caps.canEdit).toBe(false);
      expect(caps.canDelete).toBe(false);
    }

    // User notebooks remain editable and deletable
    expect(getNotebookCapabilities({ slug: 'my-wods', origin: 'user' })).toEqual({
      slug: 'my-wods',
      isBuiltIn: false,
      isSystem: false,
      canEdit: true,
      canDelete: true,
      canTogglePublic: true,
    });
  });

  it('WW-176: resolves custom journal title while healing bare lowercase slug and keeping other built-ins canonical', () => {
    expect(resolveNotebookName('journal', 'Training Log')).toBe('Training Log');
    expect(resolveNotebookName('notebook/journal', '  My Journal  ')).toBe('My Journal');
    // WW-170 self-heal: bare lowercase 'journal' or empty falls back to canonical 'Journal'
    expect(resolveNotebookName('journal', 'journal')).toBe('Journal');
    expect(resolveNotebookName('journal', '  journal  ')).toBe('Journal');
    expect(resolveNotebookName('journal', '')).toBe('Journal');
    expect(resolveNotebookName('journal', undefined)).toBe('Journal');
    expect(resolveNotebookName('journal', null)).toBe('Journal');

    // Non-editable built-ins always return canonical built-in name
    expect(resolveNotebookName('playground', 'Custom Playground')).toBe('Playground');
    expect(resolveNotebookName('notebook/custom', 'Renamed Custom')).toBe('Custom');
    expect(resolveNotebookName('defaults', 'Renamed Defaults')).toBe('Defaults');
    expect(resolveNotebookName('guides', 'Renamed Guides')).toBe('Guides');

    // User notebooks preserve stored title or fall back to slug
    expect(resolveNotebookName('benchmarks', 'Hero WODs')).toBe('Hero WODs');
    expect(resolveNotebookName('notebook/benchmarks', '   ')).toBe('benchmarks');
    expect(resolveNotebookName('benchmarks', undefined)).toBe('benchmarks');
  });

  it('WW-277: excludes all hidden system notebooks from promotion rows and writable notebook targets', () => {
    const now = 1_700_000_000_000;
    const makeLanding = (
      slug: string,
      overrides: Partial<Note> = {},
    ): Note => ({
      id: `notebook/${slug}`,
      title: slug.charAt(0).toUpperCase() + slug.slice(1),
      rawContent: `# ${slug}\n`,
      sourceRevision: 1,
      blocks: {},
      type: 'note',
      notebookId: `notebook/${slug}`,
      notebookIds: [`notebook/${slug}`],
      seedOrigin: 'user',
      createdAt: now,
      ...overrides,
    });

    for (const slug of HIDDEN_SYSTEM_NOTEBOOK_SLUGS) {
      expect(isUserVisibleNotebookTarget(slug)).toBe(false);
      expect(isUserVisibleNotebookTarget(`notebook/${slug}`)).toBe(false);
    }
    expect(isUserVisibleNotebookTarget('journal')).toBe(true);
    expect(isUserVisibleNotebookTarget('notebook/journal')).toBe(true);
    expect(isUserVisibleNotebookTarget('playground')).toBe(true);
    expect(isUserVisibleNotebookTarget('notebook/barbell-club')).toBe(true);

    // Core invariant remains untouched: notebook/custom is not non-publishable at the core ownership layer
    expect(isNonPublishableNotebook('notebook/custom')).toBe(false);

    const hiddenLandings = HIDDEN_SYSTEM_NOTEBOOK_SLUGS.map((slug) => makeLanding(slug));
    const userLanding = makeLanding('barbell-club', { title: 'Barbell Club', public: true });
    const feedLanding = makeLanding('crossfit-girls', {
      title: 'CrossFit Girls',
      seedOrigin: 'seed',
      feedOrigin: 'feed',
    });

    const allNotes: Note[] = [...hiddenLandings, userLanding, feedLanding];
    const linkedIds = [
      'notebook/journal' as const,
      ...HIDDEN_SYSTEM_NOTEBOOK_SLUGS.map((slug) => `notebook/${slug}` as const),
      'notebook/playground' as const,
      'notebook/barbell-club' as const,
    ];

    const promotionRows = projectPromotionNotebookRows(allNotes, linkedIds);
    expect(promotionRows).toEqual([
      {
        id: 'notebook/barbell-club',
        slug: 'barbell-club',
        title: 'Barbell Club',
        isPublic: true,
        canPublish: true,
      },
      {
        id: 'notebook/playground',
        slug: 'playground',
        title: 'Playground',
        isPublic: false,
        canPublish: true,
      },
    ]);
    for (const slug of HIDDEN_SYSTEM_NOTEBOOK_SLUGS) {
      expect(promotionRows.some((row) => row.id === `notebook/${slug}`)).toBe(false);
    }

    const writableTargets = projectWritableNotebookTargets(allNotes);
    expect(writableTargets).toEqual([
      { id: 'notebook/journal', slug: 'journal', name: 'Journal' },
      { id: 'notebook/barbell-club', slug: 'barbell-club', name: 'Barbell Club' },
    ]);
    for (const slug of HIDDEN_SYSTEM_NOTEBOOK_SLUGS) {
      expect(writableTargets.some((target) => target.id === `notebook/${slug}`)).toBe(false);
    }
  });
});
