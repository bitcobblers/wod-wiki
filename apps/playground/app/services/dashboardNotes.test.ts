import { describe, expect, it, spyOn } from 'bun:test';

import type { INotePersistence } from '@/services/persistence';
import { IndexedDBNotePersistence, notePersistence } from '@/services/persistence';
import { IndexedDBContentProvider } from '@/services/content/IndexedDBContentProvider';
import { InMemoryStorage } from '@/services/storage/InMemoryStorage';
import { StorageService } from '@/services/storage/StorageService';
import { storageService } from '@/services/storage';
import { KNOWN_SECTION_WIDGETS, reconcileNoteBlocks } from '@bitcobblers/wod-wiki-core';
import type { HistoryRecord } from '@/types/history';
import type {
  CreateNoteInput,
  GetNoteOptions,
  NoteLocator,
  NoteMutation,
  NoteQuery,
} from '@/services/persistence';
import { parseFrontmatter } from '@/lib/frontmatter';

import { createJournalNotes, journalNotes } from './journalNotes';
import {
  createDashboardNotes,
  dashboardNotes,
  loadPrebuiltDashboardSlugs,
  registerDashboardTitle,
  resolveDashboardDisplayTitle,
} from './dashboardNotes';
import { subscribeDashboardsChanged } from './dashboardEvents';

class MemoryNotePersistence implements Pick<INotePersistence, 'createNote' | 'getNote' | 'listNotes' | 'mutateNote' | 'deleteNote'> {
  readonly notes = new Map<string, HistoryRecord>();

  async createNote(input: CreateNoteInput): Promise<HistoryRecord> {
    const entry: HistoryRecord = {
      id: input.id,
      title: input.title,
      rawContent: input.rawContent,
      blocks: {},
      sourceRevision: 1,
      tags: input.tags ?? [],
      createdAt: 1_720_828_800_000,
      updatedAt: 1_720_828_800_000,
      targetDate: input.targetDate,
      journalDate: input.journalDate,
      type: input.type,
      slug: input.slug,
      sourceId: input.sourceId,
      schemaVersion: 1,
    };
    this.notes.set(entry.id, entry);
    return entry;
  }

  async getNote(locator: NoteLocator, _options?: GetNoteOptions): Promise<HistoryRecord> {
    const id = typeof locator === 'string' ? locator : locator.id;
    const entry = id ? this.notes.get(id) : undefined;
    if (!entry) throw new Error('not found');
    return entry;
  }

  async listNotes(query: NoteQuery = {}): Promise<HistoryRecord[]> {
    return Array.from(this.notes.values()).filter(
      (note) =>
        (!query.journalDate || note.journalDate === query.journalDate) &&
        (!query.kind || note.type === query.kind),
    );
  }

  async mutateNote(locator: NoteLocator, mutation: NoteMutation): Promise<HistoryRecord> {
    const current = await this.getNote(locator);
    const next = {
      ...current,
      rawContent: mutation.rawContent ?? current.rawContent,
      title: mutation.metadata?.title ?? current.title,
      slug: mutation.metadata?.slug ?? current.slug,
      journalDate: mutation.metadata?.journalDate ?? current.journalDate,
    };
    this.notes.set(next.id, next);
    return next;
  }

  async deleteNote(locator: NoteLocator): Promise<void> {
    const current = await this.getNote(locator);
    this.notes.delete(current.id);
  }
}

function setup() {
  const persistence = new MemoryNotePersistence();
  let sequence = 0;
  const journal = createJournalNotes({
    persistence,
    uuid: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
  });
  const dashboards = createDashboardNotes({ persistence, journal });
  return { persistence, journal, dashboards };
}

describe('createDashboardNotes.createDashboard', () => {
  it('creates a blank dashboard note (zero Weekly Trend, frontmatter slug) marked active', async () => {
    const { persistence, dashboards } = setup();

    const note = await dashboards.createDashboard('Road to Regionals');

    const stored = await persistence.getNote(note.id);
    const { meta } = parseFrontmatter(stored.rawContent);
    expect(meta['dashboard']).toBe('true');
    expect(meta['dashboard.active']).toBe('true');
    expect(meta['title']).toBe('Road to Regionals');
    expect(meta['slug']).toBe('road-to-regionals');
    expect(stored.slug).toBeUndefined();
    expect(stored.rawContent).not.toContain('Weekly Trend');
    expect(meta['dashboard.metric']).toBeUndefined();
  });

  it('creates a dashboard with explicit widgets in a single write and zero Weekly Trend', async () => {
    const { persistence, dashboards } = setup();
    let mutateCalls = 0;
    const origMutate = persistence.mutateNote.bind(persistence);
    persistence.mutateNote = async (locator, mutation) => {
      mutateCalls += 1;
      return origMutate(locator, mutation);
    };

    const note = await dashboards.createDashboard('PR Board', {
      widgets: [
        {
          title: 'PR Tonnage',
          question: 'Weekly PR volume',
          type: 'timeseries',
          wql: 'sum:totalVolume{tags:pr} by {week}',
        },
      ],
    });

    const stored = await persistence.getNote(note.id);
    expect(mutateCalls).toBe(0);
    expect(parseFrontmatter(stored.rawContent).meta['slug']).toBe('pr-board');
    expect(stored.slug).toBeUndefined();
    expect(stored.rawContent).toContain('title: PR Tonnage');
    expect(stored.rawContent).toContain('sum:totalVolume{tags:pr} by {week}');
    expect(stored.rawContent).not.toContain('Weekly Trend');
  });

  it('defaults the title', async () => {
    const { dashboards } = setup();
    const note = await dashboards.createDashboard();
    expect(note.title).toBe('New Dashboard');
  });

  it('is not filed under a journal date', async () => {
    const { dashboards } = setup();
    const note = await dashboards.createDashboard();
    expect(note.journalDate).toBeUndefined();
    expect(note.type).toBe('dashboard');
    expect(note.sourceId).toBe('dashboards');
  });

  it('deactivates the previously active dashboard without mutating prebuilt seed notes', async () => {
    const { persistence, dashboards } = setup();
    const seedNote: HistoryRecord = {
      id: 'seed-recovery',
      title: 'Recovery & Readiness',
      rawContent: '---\ndashboard: true\ndashboard.active: true\ntitle: Recovery & Readiness\nslug: recovery-readiness\n---\n',
      blocks: {},
      sourceRevision: 1,
      tags: [],
      createdAt: 1,
      updatedAt: 1,
      targetDate: 1,
      type: 'dashboard',
      slug: 'recovery-readiness',
      seedOrigin: 'seed',
      schemaVersion: 1,
    };
    persistence.notes.set(seedNote.id, seedNote);

    const first = await dashboards.createDashboard('First');
    const second = await dashboards.createDashboard('Second');

    const firstMeta = parseFrontmatter((await persistence.getNote(first.id)).rawContent).meta;
    const secondMeta = parseFrontmatter((await persistence.getNote(second.id)).rawContent).meta;
    const seedMeta = parseFrontmatter((await persistence.getNote(seedNote.id)).rawContent).meta;
    expect(firstMeta['dashboard']).toBe('true');
    expect(firstMeta['dashboard.active']).toBeUndefined();
    expect(secondMeta['dashboard.active']).toBe('true');
    expect(seedMeta['dashboard.active']).toBe('true');
  });

  it('leaves non-dashboard and already-inactive notes untouched', async () => {
    const { persistence, journal, dashboards } = setup();
    const plain = await journal.create({ title: 'Fran', rawContent: '# Fran' });
    const inactive = await dashboards.createDashboard('Old');
    await dashboards.createDashboard('New'); // deactivates Old

    const before = (await persistence.getNote(plain.id)).rawContent;
    await dashboards.createDashboard('Newer');

    expect((await persistence.getNote(plain.id)).rawContent).toBe(before);
    expect(parseFrontmatter((await persistence.getNote(inactive.id)).rawContent).meta['dashboard.active']).toBeUndefined();
  });

  it('deduplicates slugs on repeated default creations and notifies dashboard subscribers', async () => {
    const { persistence, dashboards } = setup();
    let notifications = 0;
    const unsub = subscribeDashboardsChanged(() => {
      notifications += 1;
    });

    try {
      const d1 = await dashboards.createDashboard();
      const d2 = await dashboards.createDashboard();
      const m1 = parseFrontmatter((await persistence.getNote(d1.id)).rawContent).meta;
      const m2 = parseFrontmatter((await persistence.getNote(d2.id)).rawContent).meta;

      expect(m1['slug']).toBe('new-dashboard');
      expect(m2['slug']).toBe('new-dashboard-2');
      expect(d2.title).toBe('New Dashboard 2');
      expect(notifications).toBe(2);
    } finally {
      unsub();
    }
  });
});

describe('createDashboardNotes.renameDashboard', () => {
  it('updates frontmatter, record metadata (title + slug), and notifies listeners', async () => {
    const { persistence, dashboards } = setup();
    const created = await dashboards.createDashboard('Draft Board', {
      widgets: [{ title: 'Volume', type: 'value', wql: 'sum:totalVolume{}' }],
    });
    let notifications = 0;
    const unsub = subscribeDashboardsChanged(() => {
      notifications += 1;
    });

    try {
      const renamed = await dashboards.renameDashboard(created.id, '  Spring   Strength  ');
      const stored = await persistence.getNote(created.id);
      const { meta } = parseFrontmatter(stored.rawContent);

      expect(renamed.title).toBe('Spring Strength');
      expect(renamed.slug).toBe('spring-strength');
      expect(stored.title).toBe('Spring Strength');
      expect(stored.slug).toBeUndefined();
      expect(meta['title']).toBe('Spring Strength');
      expect(meta['slug']).toBe('spring-strength');
      expect(stored.rawContent).toContain('sum:totalVolume{}');
      expect(notifications).toBe(1);
    } finally {
      unsub();
    }
  });

  it('keeps the same slug on case/punctuation-only rename without appending -2', async () => {
    const { dashboards } = setup();
    const created = await dashboards.createDashboard('Spring Strength');

    const renamed = await dashboards.renameDashboard(created.id, 'SPRING — Strength!');
    expect(renamed.title).toBe('SPRING — Strength!');
    expect(renamed.slug).toBe('spring-strength');
  });

  it('deduplicates slug against other vault and prebuilt seed dashboards', async () => {
    const { persistence, dashboards } = setup();
    persistence.notes.set('seed-1', {
      id: 'seed-1',
      title: 'Recovery & Readiness',
      rawContent: '---\ndashboard: true\ntitle: Recovery & Readiness\nslug: recovery-readiness\n---\n',
      blocks: {},
      sourceRevision: 1,
      tags: [],
      createdAt: 1,
      updatedAt: 1,
      targetDate: 1,
      type: 'dashboard',
      slug: 'recovery-readiness',
      seedOrigin: 'seed',
      schemaVersion: 1,
    });
    await dashboards.createDashboard('Strength');
    const second = await dashboards.createDashboard('Cardio');

    const vsVault = await dashboards.renameDashboard(second.id, 'Strength');
    expect(vsVault.slug).toBe('strength-2');

    const vsSeed = await dashboards.renameDashboard(second.id, 'Recovery Readiness');
    expect(vsSeed.slug).toBe('recovery-readiness-2');
  });

  it('rejects blank titles, non-dashboard notes, and prebuilt seeds', async () => {
    const { persistence, journal, dashboards } = setup();
    const board = await dashboards.createDashboard('Valid');
    const plain = await journal.create({ title: 'Journal Note', rawContent: '# Journal Note' });
    persistence.notes.set('seed-ro', {
      id: 'seed-ro',
      title: 'Prebuilt',
      rawContent: '---\ndashboard: true\ntitle: Prebuilt\nslug: prebuilt\n---\n',
      blocks: {},
      sourceRevision: 1,
      tags: [],
      createdAt: 1,
      updatedAt: 1,
      targetDate: 1,
      type: 'dashboard',
      slug: 'prebuilt',
      seedOrigin: 'seed',
      schemaVersion: 1,
    });

    await expect(dashboards.renameDashboard(board.id, '   ')).rejects.toThrow(/empty/i);
    await expect(dashboards.renameDashboard(plain.id, 'Renamed')).rejects.toThrow(/dashboard/i);
    await expect(dashboards.renameDashboard('seed-ro', 'Renamed')).rejects.toThrow(/read-only|prebuilt|seed/i);
  });
});

describe('createDashboardNotes workout, clone, and append helpers', () => {
  it('createWorkoutDashboard deactivates others, deduplicates slug, and appends extra widgets in one create', async () => {
    const { persistence, dashboards } = setup();
    const first = await dashboards.createDashboard('Existing');
    const workout = await dashboards.createWorkoutDashboard({
      title: 'Fran Tracker',
      blockContentId: 'bc-fran',
      notebookSlug: 'benchmarks',
      extraWidgets: [{ title: 'Extra Metric', type: 'value', wql: 'count:session{}' }],
    });

    const stored = await persistence.getNote(workout.id);
    expect(parseFrontmatter(stored.rawContent).meta['slug']).toBe('fran-tracker');
    expect(stored.slug).toBeUndefined();
    expect(stored.rawContent).toContain('title: Latest Session Summary');
    expect(stored.rawContent).toContain('title: Extra Metric');
    expect(parseFrontmatter((await persistence.getNote(first.id)).rawContent).meta['dashboard.active']).toBeUndefined();
  });

  it('cloneDashboard supports atomic extraWidgets and stamps frontmatter slug', async () => {
    const { persistence, dashboards } = setup();
    const seedRaw = '---\ndashboard: true\ntitle: Recovery & Readiness\nslug: recovery-readiness\n---\n\n```query\ntitle: Base\nview: value\nquery: count:session{}\n```\n';
    const cloned = await dashboards.cloneDashboard('recovery-readiness', seedRaw, {
      title: 'Recovery & Readiness',
      extraWidgets: [{ title: 'Added Panel', type: 'timeseries', wql: 'sum:totalVolume{} by {week}' }],
    });

    const stored = await persistence.getNote(cloned.id);
    expect(parseFrontmatter(stored.rawContent).meta['slug']).toBe('recovery-readiness');
    expect(stored.slug).toBeUndefined();
    expect(stored.rawContent).toContain('title: Base');
    expect(stored.rawContent).toContain('title: Added Panel');
  });

  it('appendWidgetToDashboard appends to an existing vault dashboard and notifies listeners', async () => {
    const { persistence, dashboards } = setup();
    const board = await dashboards.createDashboard('Append Target');
    let notifications = 0;
    const unsub = subscribeDashboardsChanged(() => {
      notifications += 1;
    });

    try {
      await dashboards.appendWidgetToDashboard(board.id, {
        title: 'Appended Panel',
        type: 'bar',
        wql: 'sum:totalReps{} by {effort}',
      });
      const stored = await persistence.getNote(board.id);
      expect(stored.rawContent).toContain('title: Appended Panel');
      expect(notifications).toBe(1);
    } finally {
      unsub();
    }
  });

  it('appendWidgetToDashboard auto-declares missing $token references in destination frontmatter with sensible defaults', async () => {
    const { persistence, dashboards } = setup();
    const board = await dashboards.createDashboard('Token Target', {
      tokens: { squatGoal: 180 },
    });

    await dashboards.appendWidgetToDashboard(board.id, {
      title: 'Bench Goal',
      type: 'goal-rings',
      wql: 'max:calc.e1rm{effort:$lift, $scope}',
      attributes: { goal: '$benchGoal' },
    });

    const stored = await persistence.getNote(board.id);
    const { meta } = parseFrontmatter(stored.rawContent);
    expect(meta['dashboard.squatGoal']).toBe(180);
    expect(meta['dashboard.benchGoal']).toBe(100);
    expect(meta['dashboard.lift']).toBe('*');
    expect(meta['dashboard.scope']).toBeUndefined();
  });

  it('registerDashboardTitle resolves human titles for dashboard slugs and humanizes unregistered slugs', () => {
    expect(resolveDashboardDisplayTitle('road-to-560-total')).toBe('Road To 560 Total');
    registerDashboardTitle('road-to-560-total', 'Road to a 560 kg Total');
    expect(resolveDashboardDisplayTitle('road-to-560-total')).toBe('Road to a 560 kg Total');
  });
});

describe('dashboardNotes real IndexedDBNotePersistence integration (prebuilt slug protection & slug reuse)', () => {
  const REALISTIC_RECOVERY_SEED = [
    '---',
    'dashboard: true',
    'title: Recovery & Readiness',
    'quality:',
    '  - recovery',
    '---',
    '',
    '# Recovery & Readiness',
    '',
    '```query',
    'title: Readiness today',
    'view: value',
    'query: avg:calc.readiness{}',
    '```',
    '',
  ].join('\n');

  function setupIndexedDb() {
    const storage = new StorageService(new InMemoryStorage());
    const persistence = new IndexedDBNotePersistence(storage, new IndexedDBContentProvider(storage));
    let sequence = 0;
    const journal = createJournalNotes({
      persistence,
      uuid: () => `00000000-0000-4000-8000-${String(++sequence).padStart(12, '0')}`,
    });
    const dashboards = createDashboardNotes({
      persistence,
      journal,
      reservedSlugs: () =>
        loadPrebuiltDashboardSlugs({
          getSeedFiles: async () => {
            const entries = await storage.getSeedContent();
            const files: Record<string, string> = {};
            for (const { path, raw } of entries) files[path] = raw;
            return files;
          },
          getDashboardNotes: () => storage.getNotesByType('dashboard'),
        }),
    });
    return { storage, persistence, journal, dashboards };
  }

  it('prevents new and renamed vault dashboards from colliding with prebuilt seeds whose frontmatter omits slug', async () => {
    const { storage, persistence, dashboards } = setupIndexedDb();

    // Realistic seed note: no `slug:` in frontmatter; slug comes from sourcePath filename.
    await storage.saveNote({
      id: 'seed-recovery-readiness',
      title: 'Recovery & Readiness',
      rawContent: REALISTIC_RECOVERY_SEED,
      sourceRevision: 1,
      blocks: reconcileNoteBlocks(REALISTIC_RECOVERY_SEED, {
        sourceRevision: 1,
        registeredWidgets: KNOWN_SECTION_WIDGETS,
      }),
      createdAt: 1,
      type: 'dashboard',
      sourceId: 'dashboards',
      sourcePath: 'markdown/dashboards/recovery-readiness.md',
      seedOrigin: 'seed',
    });

    // Confirm realistic persistence behavior: listNotes does not populate slug on the seed record.
    const listed = await persistence.listNotes({ kind: 'dashboard' });
    expect(listed).toHaveLength(1);
    expect(listed[0]?.slug).toBeUndefined();

    const created = await dashboards.createDashboard('Recovery & Readiness');
    const createdMeta = parseFrontmatter((await persistence.getNote(created.id)).rawContent).meta;
    expect(createdMeta['slug']).toBe('recovery-readiness-2');

    const other = await dashboards.createDashboard('Temp Board');
    const renamed = await dashboards.renameDashboard(other.id, 'Recovery & Readiness');
    expect(renamed.slug).toBe('recovery-readiness-3');
  });

  it('production dashboardNotes singleton wires prebuilt seed slugs into reservedSlugs', async () => {
    const listSpy = spyOn(notePersistence, 'listNotes').mockResolvedValue([]);
    const seedContentSpy = spyOn(storageService, 'getSeedContent').mockResolvedValue([]);
    const notesByTypeSpy = spyOn(storageService, 'getNotesByType').mockResolvedValue([
      {
        id: 'seed-recovery-readiness',
        title: 'Recovery & Readiness',
        rawContent: REALISTIC_RECOVERY_SEED,
        sourceRevision: 1,
        blocks: {},
        createdAt: 1,
        type: 'dashboard',
        sourceId: 'dashboards',
        sourcePath: 'markdown/dashboards/recovery-readiness.md',
        seedOrigin: 'seed',
      },
    ]);
    let capturedRaw = '';
    const createSpy = spyOn(journalNotes, 'create').mockImplementation(async (input) => {
      capturedRaw = input.rawContent;
      return {
        id: 'created-1',
        title: input.title,
        rawContent: input.rawContent,
        blocks: {},
        sourceRevision: 1,
        tags: [],
        createdAt: 1,
        updatedAt: 1,
        targetDate: 1,
        type: 'dashboard',
        sourceId: 'dashboards',
        schemaVersion: 1,
      };
    });

    try {
      await dashboardNotes.createDashboard('Recovery & Readiness');
      expect(parseFrontmatter(capturedRaw).meta['slug']).toBe('recovery-readiness-2');
    } finally {
      listSpy.mockRestore();
      seedContentSpy.mockRestore();
      notesByTypeSpy.mockRestore();
      createSpy.mockRestore();
    }
  });

  it('renaming Dashboard A and reusing its slug on Dashboard B lets appendWidgetToDashboard mutate Dashboard B cleanly without stale Page links', async () => {
    const { storage, persistence, journal, dashboards } = setupIndexedDb();

    const boardA = await dashboards.createDashboard('My Dashboard');
    expect(parseFrontmatter((await persistence.getNote(boardA.id)).rawContent).meta['slug']).toBe('my-dashboard');
    expect(await storage.getPageBySlug('my-dashboard')).toBeUndefined();

    const renamedA = await dashboards.renameDashboard(boardA.id, 'Strength Progress');
    expect(renamedA.slug).toBe('strength-progress');
    expect(await storage.getPageBySlug('my-dashboard')).toBeUndefined();
    expect(await storage.getPageBySlug('strength-progress')).toBeUndefined();

    const boardB = await dashboards.createDashboard('My Dashboard');
    expect(parseFrontmatter((await persistence.getNote(boardB.id)).rawContent).meta['slug']).toBe('my-dashboard');

    await dashboards.appendWidgetToDashboard('my-dashboard', {
      title: 'Bench PR',
      type: 'value',
      wql: 'max:weight{}',
    });

    const latestA = await persistence.getNote(boardA.id);
    const latestB = await persistence.getNote(boardB.id);
    expect(latestA.title).toBe('Strength Progress');
    expect(latestA.rawContent).not.toContain('title: Bench PR');
    expect(latestB.rawContent).toContain('title: Bench PR');

    // Frontmatter-only vault dashboards created without a Page link also resolve by slug.
    const frontmatterOnly = await journal.create({
      title: 'Frontmatter Only',
      rawContent: '---\ndashboard: true\ntitle: Frontmatter Only\nslug: fm-only-board\n---\n',
      type: 'dashboard',
      sourceId: 'dashboards',
    });
    await dashboards.appendWidgetToDashboard('fm-only-board', {
      title: 'Frontmatter Widget',
      type: 'value',
      wql: 'count:session{}',
    });
    expect((await persistence.getNote(frontmatterOnly.id)).rawContent).toContain('title: Frontmatter Widget');
  });

  it('appendWidgetToDashboard rejects uncloned prebuilt seeds and mutates the vault clone when shadowed', async () => {
    const { storage, persistence, dashboards } = setupIndexedDb();

    await storage.saveNote({
      id: 'seed-recovery-readiness',
      title: 'Recovery & Readiness',
      rawContent: REALISTIC_RECOVERY_SEED,
      sourceRevision: 1,
      blocks: reconcileNoteBlocks(REALISTIC_RECOVERY_SEED, {
        sourceRevision: 1,
        registeredWidgets: KNOWN_SECTION_WIDGETS,
      }),
      createdAt: 1,
      type: 'dashboard',
      sourceId: 'dashboards',
      sourcePath: 'markdown/dashboards/recovery-readiness.md',
      seedOrigin: 'seed',
    });

    await expect(
      dashboards.appendWidgetToDashboard('seed-recovery-readiness', {
        title: 'Blocked Widget',
        type: 'value',
        wql: 'count:session{}',
      }),
    ).rejects.toThrow(/cloned|read-only|prebuilt/i);

    const cloned = await dashboards.cloneDashboard('recovery-readiness', REALISTIC_RECOVERY_SEED);
    await dashboards.appendWidgetToDashboard('recovery-readiness', {
      title: 'Cloned Extra Widget',
      type: 'value',
      wql: 'count:session{}',
    });

    expect((await persistence.getNote(cloned.id)).rawContent).toContain('title: Cloned Extra Widget');
    expect((await persistence.getNote('seed-recovery-readiness')).rawContent).not.toContain('title: Cloned Extra Widget');
  });

  it('allocates a fresh unique slug when allocateNewSlug: true is passed (From Template)', async () => {
    const { persistence, journal } = setup();
    const dashboards = createDashboardNotes({
      persistence,
      journal,
      reservedSlugs: () => ['recovery-readiness'],
    });
    const seed = '---\ndashboard: true\ntitle: Recovery & Readiness\nslug: recovery-readiness\n---\n# Recovery & Readiness\n';

    const copy1 = await dashboards.cloneDashboard('recovery-readiness', seed, {
      title: 'My Recovery',
      allocateNewSlug: true,
    });
    const copy2 = await dashboards.cloneDashboard('recovery-readiness', seed, {
      title: 'Recovery & Readiness',
      allocateNewSlug: true,
    });

    expect(parseFrontmatter((await persistence.getNote(copy1.id)).rawContent).meta['slug']).toBe('my-recovery');
    expect(parseFrontmatter((await persistence.getNote(copy2.id)).rawContent).meta['slug']).toBe('recovery-readiness-2');
  });
});

describe('WW-036 Slice 2: prebuilt dashboard loader avoids full notes scan', () => {
  const SAMPLE_SEED = [
    '---',
    'dashboard: true',
    'title: Recovery & Readiness',
    '---',
    '# Recovery & Readiness',
  ].join('\n');

  it('loadPrebuiltDashboardSeeds & loadPrebuiltDashboardSlugs read getNotesByType first with 0 getSeedContent/getAllNotes calls', async () => {
    const dashboardNotesMod = await import('./dashboardNotes');
    const loadPrebuiltDashboardSeeds = (
      dashboardNotesMod as unknown as {
        loadPrebuiltDashboardSeeds: () => Promise<Array<{ slug: string; title: string; rawContent: string }>>;
      }
    ).loadPrebuiltDashboardSeeds;
    expect(typeof loadPrebuiltDashboardSeeds).toBe('function');

    const getSeedContentSpy = spyOn(storageService, 'getSeedContent').mockResolvedValue([]);
    const getAllNotesSpy = spyOn(storageService, 'getAllNotes').mockResolvedValue([]);
    const getNotesByTypeSpy = spyOn(storageService, 'getNotesByType').mockResolvedValue([
      {
        id: 'seed-recovery',
        title: 'Recovery & Readiness',
        rawContent: SAMPLE_SEED,
        sourceRevision: 1,
        blocks: {},
        createdAt: 1,
        type: 'dashboard',
        sourceId: 'dashboards',
        sourcePath: 'markdown/dashboards/recovery-readiness.md',
        seedOrigin: 'seed',
      },
    ]);

    try {
      const seeds = await loadPrebuiltDashboardSeeds();
      expect(seeds.map((s) => s.slug)).toEqual(['recovery-readiness']);
      const slugs = await loadPrebuiltDashboardSlugs();
      expect(slugs).toEqual(['recovery-readiness']);
      expect(getNotesByTypeSpy).toHaveBeenCalledTimes(2);
      expect(getSeedContentSpy).toHaveBeenCalledTimes(0);
      expect(getAllNotesSpy).toHaveBeenCalledTimes(0);

      // Cold empty DB returns [] without falling back to getSeedContent/getAllNotes.
      getNotesByTypeSpy.mockResolvedValue([]);
      expect(await loadPrebuiltDashboardSeeds()).toEqual([]);
      expect(await loadPrebuiltDashboardSlugs()).toEqual([]);
      expect(getSeedContentSpy).toHaveBeenCalledTimes(0);
      expect(getAllNotesSpy).toHaveBeenCalledTimes(0);
    } finally {
      getSeedContentSpy.mockRestore();
      getAllNotesSpy.mockRestore();
      getNotesByTypeSpy.mockRestore();
    }
  });
});




