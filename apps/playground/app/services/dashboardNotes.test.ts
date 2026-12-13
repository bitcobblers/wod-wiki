import { describe, expect, it } from 'bun:test';

import type { INotePersistence } from '@/services/persistence';
import type { HistoryRecord } from '@/types/history';
import type {
  CreateNoteInput,
  GetNoteOptions,
  NoteLocator,
  NoteMutation,
  NoteQuery,
} from '@/services/persistence';
import { parseFrontmatter } from '@/lib/frontmatter';

import { createJournalNotes } from './journalNotes';
import { createDashboardNotes } from './dashboardNotes';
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
  it('creates a blank dashboard note (zero Weekly Trend, persisted slug) marked active', async () => {
    const { persistence, dashboards } = setup();

    const note = await dashboards.createDashboard('Road to Regionals');

    const stored = await persistence.getNote(note.id);
    const { meta } = parseFrontmatter(stored.rawContent);
    expect(meta['dashboard']).toBe('true');
    expect(meta['dashboard.active']).toBe('true');
    expect(meta['title']).toBe('Road to Regionals');
    expect(meta['slug']).toBe('road-to-regionals');
    expect(stored.slug).toBe('road-to-regionals');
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
    expect(stored.slug).toBe('pr-board');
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
      expect(stored.slug).toBe('spring-strength');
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
    expect(stored.slug).toBe('fran-tracker');
    expect(stored.rawContent).toContain('title: Latest Session Summary');
    expect(stored.rawContent).toContain('title: Extra Metric');
    expect(parseFrontmatter((await persistence.getNote(first.id)).rawContent).meta['dashboard.active']).toBeUndefined();
  });

  it('cloneDashboard supports atomic extraWidgets and persists slug', async () => {
    const { persistence, dashboards } = setup();
    const seedRaw = '---\ndashboard: true\ntitle: Recovery & Readiness\nslug: recovery-readiness\n---\n\n```query\ntitle: Base\nview: value\nquery: count:session{}\n```\n';
    const cloned = await dashboards.cloneDashboard('recovery-readiness', seedRaw, {
      title: 'Recovery & Readiness',
      extraWidgets: [{ title: 'Added Panel', type: 'timeseries', wql: 'sum:totalVolume{} by {week}' }],
    });

    const stored = await persistence.getNote(cloned.id);
    expect(stored.slug).toBe('recovery-readiness');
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
});

