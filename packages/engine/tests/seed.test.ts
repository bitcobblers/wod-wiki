import { describe, expect, it } from 'vitest';
import {
  SEED_SCHEMA,
  assertFeedHeadManifest,
  assertNotebookIndex,
  assertNotebookIndexDelta,
  assertNotebookIndexMeta,
  assertNotebookIndexPage,
  assertSeedManifest,
  assertSeedRecordRef,
  isSupportedSeedSchema,
  type FeedHeadManifest,
  type NotebookIndex,
  type NotebookIndexDelta,
  type NotebookIndexMeta,
  type NotebookIndexPage,
  type NotebookIndexSummary,
  type SeedManifest,
  type SeedRecordRef,
} from '../src/index';

describe('Seed validation & two-tier index contract', () => {
  const validSummary: NotebookIndexSummary = {
    notebookId: 'notebook.test',
    label: 'Test Notebook',
    category: 'test',
    indexPath: 'indexes/notebooks/notebook.test.json',
    version: 3,
    commit: '0123456789abcdef0123456789abcdef01234567',
    updatedAt: '2026-01-01T00:00:00.000Z',
    builtAt: '2026-01-01T00:00:00.000Z',
    sha256: 'a'.repeat(64),
    bytes: 1234,
    count: 2,
  };

  it('validates a lightweight SeedManifest with NotebookIndexSummary entries', () => {
    const manifest: SeedManifest = {
      schema: SEED_SCHEMA,
      version: 1,
      builtAt: new Date(1).toISOString(),
      chunks: [
        { id: 'notebook.test', path: 'chunks/test.12345678.json', sha256: 'b'.repeat(64), bytes: 50, count: 2 },
      ],
      notebooks: [validSummary],
    };

    const validated = assertSeedManifest(manifest);
    expect(validated.notebooks?.[0].notebookId).toBe('notebook.test');
    expect(validated.notebooks?.[0].version).toBe(3);
  });

  it('rejects SeedManifest when notebooks contain inline records', () => {
    const invalidManifest = {
      schema: SEED_SCHEMA,
      version: 1,
      builtAt: new Date(1).toISOString(),
      chunks: [
        { id: 'notebook.test', path: 'chunks/test.12345678.json', sha256: 'b'.repeat(64), bytes: 50, count: 2 },
      ],
      notebooks: [
        {
          ...validSummary,
          records: [{ uuid: 'u1', path: 'p1', recordPath: 'rp1', commit: 'c1', version: 1, sha256: 's1' }],
        },
      ],
    };

    expect(() => assertSeedManifest(invalidManifest)).toThrow(/records/i);
  });

  it('assertNotebookIndex validates full NotebookIndex with records', () => {
    const fullIndex: NotebookIndex = {
      ...validSummary,
      records: [
        {
          uuid: '11111111-1111-1111-1111-111111111111',
          path: 'markdown/notebooks/test/workout.md',
          recordPath: 'markdown/notebooks/test/workout.json',
          commit: '0123456789abcdef0123456789abcdef01234567',
          version: 2,
          sha256: 'c'.repeat(64),
          title: 'Workout 1',
        },
      ],
    };

    const validated = assertNotebookIndex(fullIndex);
    expect(validated.notebookId).toBe('notebook.test');
    expect(validated.records).toHaveLength(1);
    expect(validated.records[0].uuid).toBe('11111111-1111-1111-1111-111111111111');
  });

  it('assertNotebookIndex rejects missing records', () => {
    expect(() => assertNotebookIndex(validSummary)).toThrow(/records/i);
  });

  it('bumps SEED_SCHEMA to 10 while maintaining schema 9 & 10 backward compatibility', () => {
    expect(SEED_SCHEMA).toBe(10);
    expect(isSupportedSeedSchema(9)).toBe(true);
    expect(isSupportedSeedSchema(10)).toBe(true);
    expect(isSupportedSeedSchema(8)).toBe(false);

    const v9Manifest: SeedManifest = {
      schema: 9,
      version: 1,
      builtAt: new Date(1).toISOString(),
      chunks: [
        { id: 'notebook.test', path: 'chunks/test.12345678.json', sha256: 'b'.repeat(64), bytes: 50, count: 2 },
      ],
    };
    expect(assertSeedManifest(v9Manifest).schema).toBe(9);

    expect(() =>
      assertSeedManifest({
        ...v9Manifest,
        schema: 8,
      }),
    ).toThrow(/Incompatible seed schema/i);
  });

  it('validates additive SeedRecordRef metadata (type, tags, efforts, equipment, statements, versions)', () => {
    const richRecord: SeedRecordRef = {
      uuid: '11111111-1111-1111-1111-111111111111',
      path: 'markdown/notebooks/test/fran.md',
      recordPath: 'records/11111111-1111-1111-1111-111111111111@v2.json',
      commit: '0123456789abcdef',
      version: 2,
      sha256: 'a'.repeat(64),
      title: 'Fran',
      date: Date.parse('2026-01-01T00:00:00.000Z'),
      type: 'note',
      tags: ['benchmark', 'girl'],
      efforts: ['thruster', 'pull-up'],
      equipment: ['barbell', 'pull-up-bar'],
      statements: [
        {
          blockId: 'wod-1',
          effort: 'thruster',
          equipment: ['barbell'],
          metrics: [{ type: 'rep', value: 45 }, { type: 'resistance', value: 95, unit: 'lb' }],
          rounds: 3,
          timer: 'for-time',
        },
      ],
      versions: [
        {
          version: 1,
          commit: '1111111',
          sha256: 'b'.repeat(64),
          recordPath: 'records/11111111-1111-1111-1111-111111111111@v1.json',
          savedAt: 1700000000000,
        },
        {
          version: 2,
          commit: '2222222',
          sha256: 'a'.repeat(64),
          recordPath: 'records/11111111-1111-1111-1111-111111111111@v2.json',
          savedAt: 1700000100000,
        },
      ],
    };

    const validated = assertSeedRecordRef(richRecord);
    expect(validated.type).toBe('note');
    expect(validated.statements).toHaveLength(1);
    expect(validated.versions).toHaveLength(2);

    expect(() =>
      assertSeedRecordRef({
        ...richRecord,
        versions: [{ version: 1, sha256: 'b'.repeat(64), recordPath: '../escape.json' }],
      }),
    ).toThrow(/record version ref/i);

    expect(() =>
      assertSeedRecordRef({
        ...richRecord,
        statements: [{ blockId: 'wod-1', rounds: -1 }],
      }),
    ).toThrow(/statement summary/i);
  });

  it('validates 4-tier incremental sync contracts (head, index meta, index page, delta)', () => {
    const head: FeedHeadManifest = {
      schema: SEED_SCHEMA,
      feedVersion: 42,
      manifestSha256: 'a'.repeat(64),
      builtAt: '2026-12-01T00:00:00.000Z',
      capabilities: ['dynamic-delta'],
      notebooks: {
        benchmarks: {
          slug: 'benchmarks',
          notebookId: 'notebook/benchmarks',
          version: 7,
          indexSha256: 'b'.repeat(64),
          overridesSha256: 'c'.repeat(64),
          count: 120,
          pages: 2,
          latestDelta: 'deltas/benchmarks/v7.json',
          deltaFloor: 3,
          updatedAt: '2026-12-01T00:00:00.000Z',
        },
      },
    };
    expect(assertFeedHeadManifest(head).notebooks.benchmarks.pages).toBe(2);
    expect(() =>
      assertFeedHeadManifest({ ...head, schema: 8 }),
    ).toThrow(/Incompatible feed head schema/i);
    expect(() =>
      assertFeedHeadManifest({
        ...head,
        notebooks: {
          benchmarks: { ...head.notebooks.benchmarks, latestDelta: '../bad.json' },
        },
      }),
    ).toThrow(/digest/i);

    const meta: NotebookIndexMeta = {
      notebookId: 'notebook/benchmarks',
      slug: 'benchmarks',
      version: 7,
      indexSha256: 'b'.repeat(64),
      overridesSha256: 'c'.repeat(64),
      count: 120,
      pages: [
        { page: 0, path: 'indexes/benchmarks/p0.11111111.json', sha256: '1'.repeat(64), count: 100, bytes: 12000 },
        { page: 1, path: 'indexes/benchmarks/p1.22222222.json', sha256: '2'.repeat(64), count: 20, bytes: 2400 },
      ],
      overrides: [
        { kind: 'effort', slug: 'thruster', label: 'Thruster', rawContent: '# Thruster' },
      ],
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    expect(assertNotebookIndexMeta(meta).pages).toHaveLength(2);
    expect(() =>
      assertNotebookIndexMeta({
        ...meta,
        pages: [meta.pages[0]!, meta.pages[0]!],
      }),
    ).toThrow(/page ref/i);

    const record: SeedRecordRef = {
      uuid: '11111111-1111-1111-1111-111111111111',
      path: 'markdown/notebooks/benchmarks/fran.md',
      recordPath: 'records/11111111-1111-1111-1111-111111111111@v7.json',
      commit: 'abc1234',
      version: 7,
      sha256: 'd'.repeat(64),
      type: 'note',
      title: 'Fran',
    };
    const page: NotebookIndexPage = {
      notebookId: 'notebook/benchmarks',
      page: 0,
      sha256: '1'.repeat(64),
      records: [record],
    };
    expect(assertNotebookIndexPage(page).records).toHaveLength(1);

    const delta: NotebookIndexDelta = {
      notebookId: 'notebook/benchmarks',
      fromVersion: 6,
      toVersion: 7,
      builtAt: '2026-12-01T00:00:00.000Z',
      upsert: [record],
      remove: ['22222222-2222-2222-2222-222222222222'],
      overrides: [{ kind: 'tag', slug: 'girl', label: 'Girl', rawContent: '# Girl' }],
    };
    expect(assertNotebookIndexDelta(delta).toVersion).toBe(7);
    expect(() =>
      assertNotebookIndexDelta({ ...delta, toVersion: 5 }),
    ).toThrow(/shape validation/i);
    expect(() =>
      assertNotebookIndexDelta({ ...delta, remove: [''] }),
    ).toThrow(/remove id/i);
  });
});
