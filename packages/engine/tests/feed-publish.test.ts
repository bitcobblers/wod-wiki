import { describe, expect, it } from 'vitest';
import {
  HttpFeedTree,
  MemoryFeedTree,
  QueryService,
  buildFeedRepositoryReadme,
  checkUnpublishedFeedChanges,
  cloneRemoteRecord,
  composeNoteMarkdown,
  csvToTelemetryBundle,
  decodeUtf8,
  derivePublicationVisibility,
  exportPortableFilesFromStorage,
  getNotePublicationSummary,
  ingestPortableFilesIntoStorage,
  isValidCloudUsername,
  normalizeCloudUsername,
  parseCloudHandlePath,
  parseNoteBundleFromJsonl,
  parseNoteMarkdown,
  parseQuery,
  previewRemoteNotebook,
  previewRemoteRecord,
  publishFeedFromStorage,
  qrInlineScript,
  reconcileNoteBlocks,
  recordPublishedFeedCheckpoint,
  renderFeedLandingHtml,
  resolveCloudFeedUrl,
  resolveCloudNotebookUrl,
  resolvePublishTargets,
  resolveSelfHostedFeedUrl,
  resolveSubscribeUrl,
  serializeNoteBundleToJsonl,
  setNotebookPublic,
  setSessionPublic,
  telemetryBundleToCsv,
  type Note,
  type Session,
} from '../src/index';
import type { IStorage, IReadOnlyStore, IReadWriteStore, IStorageTransaction, StoreName, StoreType } from '@bitcobblers/wod-wiki-storage';

class MapStore<T> implements IReadWriteStore<T> {
  private readonly rows = new Map<string, T>();
  constructor(private readonly keyOf: (v: T) => string) {}

  private keyStr(key: IDBValidKey): string {
    return Array.isArray(key) ? key.map(String).join('\u0000') : String(key);
  }

  async get(key: IDBValidKey): Promise<T | undefined> {
    return this.rows.get(this.keyStr(key));
  }
  async getMany(keys: IDBValidKey[]): Promise<(T | undefined)[]> {
    return keys.map((k) => this.rows.get(this.keyStr(k)));
  }
  async getAll(): Promise<T[]> {
    return [...this.rows.values()];
  }
  async getAllFromIndex(indexName: string, query?: IDBValidKey | IDBKeyRange): Promise<T[]> {
    if (query === undefined) return this.getAll();
    const target = String(query);
    return [...this.rows.values()].filter((row) => {
      const r = row as Record<string, unknown>;
      if (indexName === 'by-note') return r.noteId === target;
      if (indexName === 'by-result') return r.resultId === target;
      return false;
    });
  }
  async getAllFromIndexMany(indexName: string, keys: IDBValidKey[]): Promise<T[][]> {
    return Promise.all(keys.map((k) => this.getAllFromIndex(indexName, k)));
  }
  async count(): Promise<number> {
    return this.rows.size;
  }
  async countFromIndex(indexName: string, query?: IDBValidKey | IDBKeyRange): Promise<number> {
    return (await this.getAllFromIndex(indexName, query)).length;
  }
  async put(value: T, key?: IDBValidKey): Promise<IDBValidKey> {
    const k = key !== undefined ? this.keyStr(key) : this.keyOf(value);
    this.rows.set(k, value);
    return k;
  }
  async putMany(values: T[]): Promise<IDBValidKey[]> {
    return Promise.all(values.map((v) => this.put(v)));
  }
  async delete(key: IDBValidKey | IDBKeyRange): Promise<void> {
    this.rows.delete(this.keyStr(key as IDBValidKey));
  }
  async clear(): Promise<void> {
    this.rows.clear();
  }
}

function createTestStorage(): IStorage {
  const stores = new Map<string, MapStore<unknown>>();
  const keyFnFor = (name: StoreName): ((v: unknown) => string) => {
    if (name === 'block_revisions') {
      return (v) => {
        const r = v as { noteId: string; blockId: string; version: number };
        return `${r.noteId}\u0000${r.blockId}\u0000${r.version}`;
      };
    }
    if (name === 'meta') {
      return (v) => String((v as { key: string }).key);
    }
    if (name === 'efforts' || name === 'equipment') {
      return (v) => String((v as { slug: string }).slug);
    }
    return (v) => String((v as { id: string }).id);
  };
  const getStore = <K extends StoreName>(name: K): MapStore<StoreType<K>> => {
    let s = stores.get(name);
    if (!s) {
      s = new MapStore(keyFnFor(name));
      stores.set(name, s);
    }
    return s as MapStore<StoreType<K>>;
  };
  const txView: IStorageTransaction = {
    readonly: <K extends StoreName>(s: K): IReadOnlyStore<StoreType<K>> => getStore(s),
    readwrite: <K extends StoreName>(s: K): IReadWriteStore<StoreType<K>> => getStore(s),
  };
  return {
    readonly: (s) => getStore(s),
    readwrite: (s) => getStore(s),
    transaction: async (_stores, _mode, fn) => fn(txView),
    wipe: async () => {
      for (const s of stores.values()) await s.clear();
    },
    close: async () => {},
  };
}

describe('Engine FeedPublisher, VaultIngestor, Visibility & Distributed WQL Planes', () => {
  it('tracks Publication Visibility across Private, Published Note, and Published Note + Data, and detects unpublished changes', async () => {
    const storage = createTestStorage();
    const raw = '# Cindy\n\n```time\n20:00 AMRAP\n  5 Pull-ups\n  10 Push-ups\n  15 Air Squats\n```\n';
    const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
    const wodBlock = Object.values(blocks)[0]!;

    const note: Note = {
      id: '01950000-0000-7000-8000-000000000010',
      title: 'Cindy',
      rawContent: raw,
      sourceRevision: 1,
      blocks,
      date: Date.parse('2026-11-10T12:00:00Z'),
      createdAt: 1000,
      notebookId: 'notebook/benchmarks',
      seedOrigin: 'user',
    };
    await storage.readwrite('notes').put(note);
    await storage.readwrite('block_revisions').put({
      noteId: note.id,
      blockId: wodBlock.id,
      version: 1,
      kind: 'wod',
      rawContent: raw.slice(wodBlock.from, wodBlock.to),
      savedAt: 1000,
      dialect: 'time',
    });

    const s1: Session = {
      id: 'sess-private',
      noteId: note.id,
      blockId: wodBlock.id,
      blockVersion: 1,
      blockContentId: 'cid-cindy',
      status: 'completed',
      startTime: 2000,
      endTime: 3000,
      duration: 1000,
      completed: true,
      createdAt: 3000,
    };
    await storage.readwrite('sessions').put(s1);

    // 1. Default notebook is Private
    expect((await getNotePublicationSummary(storage, note.id)).visibility).toBe('Private');

    // 2. Mark notebook Public → Published Note (0 public sessions)
    await setNotebookPublic(storage, 'notebook/benchmarks', true);
    expect((await getNotePublicationSummary(storage, note.id)).visibility).toBe('Published Note');

    // 3. Opt in session → Published Note + Data
    await setSessionPublic(storage, s1.id, true);
    const visWithData = await getNotePublicationSummary(storage, note.id);
    expect(visWithData.visibility).toBe('Published Note + Data');
    expect(visWithData.publicSessions).toBe(1);

    // 4. Before first publish, dirty === true
    const preStatus = await checkUnpublishedFeedChanges(storage);
    expect(preStatus.dirty).toBe(true);
    expect(preStatus.publicNotebooks).toBe(1);
    expect(preStatus.publicSessions).toBe(1);

    // 5. Publish to MemoryFeedTree (simulating wod server /feed/)
    const serverTree = new MemoryFeedTree();
    const published = await publishFeedFromStorage(storage, serverTree, {
      layout: 'feed',
      name: 'Self-Hosted Test Feed',
    });
    expect(published.manifest.version).toBe(1);
    expect(published.manifest.readmePath).toBe('README.md');
    expect(published.totalNotes).toBe(1);
    expect(published.totalPublicSessions).toBe(1);
    const serverFiles = await serverTree.list();
    expect(serverFiles).toContain('README.md');
    const serverReadme = decodeUtf8(await serverTree.read('README.md'));
    expect(serverReadme).toContain('# Self-Hosted Test Feed');

    // 6. Immediately after publish, dirty === false
    const cleanStatus = await checkUnpublishedFeedChanges(storage, serverTree);
    expect(cleanStatus.dirty).toBe(false);

    // 7. Remote subscriber previews & clones Cindy via HttpFeedTree without full import
    const fakeFetch: typeof fetch = async (input) => {
      const url = new URL(String(input));
      const rel = url.pathname.replace(/^\/feed\//, '');
      try {
        const bytes = await serverTree.read(rel);
        const copy = new Uint8Array(bytes.byteLength);
        copy.set(bytes);
        return new Response(copy.buffer, { status: 200 });
      } catch {
        return new Response('not found', { status: 404 });
      }
    };
    const remoteReader = new HttpFeedTree('https://peer.example.com/feed/', fakeFetch);
    const nbIndex = await previewRemoteNotebook(remoteReader, 'indexes/notebooks/notebook.benchmarks.json');
    expect(nbIndex.records).toHaveLength(1);
    expect(nbIndex.records[0]!.title).toBe('Cindy');

    const previewedRow = await previewRemoteRecord(remoteReader, nbIndex.records[0]!);
    expect(previewedRow.telemetry?.sessions).toHaveLength(1);

    const subscriberStorage = createTestStorage();
    const cloned = await cloneRemoteRecord(subscriberStorage, remoteReader, {
      feedId: 'peer-feed',
      record: nbIndex.records[0]!,
      targetNotebookId: 'notebook/my-clones',
    });
    expect(cloned.title).toBe('Cindy');
    expect(cloned.notebookId).toBe('notebook/my-clones');
    expect(cloned.seedOrigin).toBe('user');
  });

  it('round-trips portable .md and .jsonl / .csv files across vaults and executes :feed{} and :notebook{type:notebook} WQL planes', async () => {
    const srcStorage = createTestStorage();
    const mdRaw = '# Helen\n\n```time\n(3)\n  400m Run\n  21 Kettlebell Swings\n  12 Pull-ups\n```\n';
    const blocks = reconcileNoteBlocks(mdRaw, { sourceRevision: 1 });
    const b = Object.values(blocks)[0]!;
    const noteId = '01950000-0000-7000-8000-000000000077';
    await srcStorage.readwrite('notes').put({
      id: noteId,
      title: 'Helen',
      rawContent: mdRaw,
      sourceRevision: 1,
      blocks,
      date: Date.parse('2026-08-01T12:00:00Z'),
      createdAt: 500,
      notebookId: 'notebook/girls',
      seedOrigin: 'user',
    });
    await srcStorage.readwrite('block_revisions').put({
      noteId,
      blockId: b.id,
      version: 1,
      kind: 'wod',
      rawContent: mdRaw.slice(b.from, b.to),
      savedAt: 500,
      dialect: 'time',
    });
    await srcStorage.readwrite('sessions').put({
      id: 'helen-s1',
      noteId,
      blockId: b.id,
      blockVersion: 1,
      blockContentId: 'cid-helen',
      status: 'completed',
      startTime: 1000,
      endTime: 1500,
      duration: 500,
      completed: true,
      createdAt: 1500,
      public: true,
    });

    const exported = await exportPortableFilesFromStorage(srcStorage, { telemetryFormat: 'both' });
    expect(exported.some((f) => f.path.endsWith('.md'))).toBe(true);
    expect(exported.some((f) => f.path.endsWith('.jsonl'))).toBe(true);
    expect(exported.some((f) => f.path.endsWith('.csv'))).toBe(true);

    const destStorage = createTestStorage();
    const report = await ingestPortableFilesIntoStorage(destStorage, exported);
    expect(report.errors).toEqual([]);
    expect(report.notesImported).toBe(1);
    expect(report.sessionsImported).toBe(1);

    // WQL :feed{} and :notebook{} container + remote preview planes
    const qs = new QueryService({
      feedCatalogStore: {
        getAllFeeds: async () => [
          {
            id: 'local',
            label: 'My Published Feed',
            url: 'https://me.example/feed/',
            tier: 'local',
            subscribed: true,
            installed: true,
            notebookCount: 1,
            itemCount: 1,
            unpublishedChanges: true,
          },
          {
            id: 'peer-kb',
            label: 'Peer Kettlebell Feed',
            url: 'https://peer.example/feed/',
            tier: 'imported',
            subscribed: false,
            installed: false,
            notebookCount: 1,
            itemCount: 12,
          },
        ],
        getAllNotebooks: async () => [
          {
            id: 'notebook/girls',
            feedId: 'local',
            feedLabel: 'Yours (Local)',
            chunkId: 'notebook.girls',
            slug: 'girls',
            label: 'Girls',
            count: 1,
            subscribed: true,
            installed: true,
            origin: 'user',
            public: true,
          },
          {
            id: 'peer-kb:notebook.snatch-cycle',
            feedId: 'peer-kb',
            feedLabel: 'Peer Kettlebell Feed',
            chunkId: 'notebook.snatch-cycle',
            slug: 'snatch-cycle',
            label: 'Snatch Cycle',
            count: 12,
            subscribed: false,
            installed: false,
            origin: 'feed',
          },
        ],
        getRemoteNotebookNotes: async (slug) =>
          slug === 'snatch-cycle'
            ? [
                {
                  id: 'remote:peer-kb:uuid-1',
                  title: 'Day 1 Snatch Test',
                  rawContent: '',
                  sourceRevision: 1,
                  blocks: {},
                  createdAt: 1000,
                  notebookId: 'notebook/snatch-cycle',
                  sourceId: 'notebook:snatch-cycle/day-1',
                  feedOrigin: 'feed',
                  feedSourceId: 'peer-kb',
                  seedOrigin: 'seed',
                },
              ]
            : [],
      },
    });

    const feedsRes = await qs.runFind(parseQuery(':feed{}') as never);
    expect(feedsRes.notes.map((n) => n.id)).toEqual(['feed/local', 'feed/peer-kb']);

    const defaultNotebooksRes = await qs.runFind(parseQuery(':notebook{}') as never);
    expect(defaultNotebooksRes.notes.map((n) => n.id)).toEqual(['notebook/girls']);

    const ownerUserNotebooksRes = await qs.runFind(parseQuery(':notebook{owner:user,published:true}') as never);
    expect(ownerUserNotebooksRes.notes.map((n) => n.id)).toEqual(['notebook/girls']);

    const subNotebooksRes = await qs.runFind(parseQuery(':notebook{subscribed:true}') as never);
    expect(subNotebooksRes.notes.map((n) => n.id)).toEqual([]);

    const unsubNotebooksRes = await qs.runFind(parseQuery(':notebook{subscribed:false}') as never);
    expect(unsubNotebooksRes.notes.map((n) => n.id)).toEqual(['feed-notebook/peer-kb/snatch-cycle']);

    const remotePreviewRes = await qs.runFind(
      parseQuery(':note{notebook:snatch-cycle,subscribed:true,false}') as never,
    );
    expect(remotePreviewRes.notes.map((n) => n.title)).toEqual(['Day 1 Snatch Test']);

    // Verify unused imports aren't stripped or broken
    expect(typeof composeNoteMarkdown).toBe('function');
    expect(typeof parseNoteMarkdown).toBe('function');
    expect(typeof serializeNoteBundleToJsonl).toBe('function');
    expect(typeof parseNoteBundleFromJsonl).toBe('function');
    expect(typeof telemetryBundleToCsv).toBe('function');
    expect(typeof csvToTelemetryBundle).toBe('function');
    expect(typeof derivePublicationVisibility).toBe('function');
  });

  it('generates a complete repository layout with step-by-step GitHub Pages README.md and tracks local export checkpoint', async () => {
    const storage = createTestStorage();
    const raw = '# Grace\n\n```time\n30 Clean & Jerks 135lb\n```\n';
    const blocks = reconcileNoteBlocks(raw, { sourceRevision: 1 });
    const wodBlock = Object.values(blocks)[0]!;

    const note: Note = {
      id: '01950000-0000-7000-8000-000000000099',
      title: 'Grace',
      rawContent: raw,
      sourceRevision: 1,
      blocks,
      date: Date.parse('2026-11-15T10:00:00Z'),
      createdAt: 1000,
      notebookId: 'notebook/benchmarks',
      seedOrigin: 'user',
    };
    await storage.readwrite('notes').put(note);
    await storage.readwrite('block_revisions').put({
      noteId: note.id,
      blockId: wodBlock.id,
      version: 1,
      kind: 'wod',
      rawContent: raw.slice(wodBlock.from, wodBlock.to),
      savedAt: 1000,
      dialect: 'time',
    });
    await setNotebookPublic(storage, 'notebook/benchmarks', true);

    const repoTree = new MemoryFeedTree();
    const report = await publishFeedFromStorage(storage, repoTree, {
      layout: 'repository',
      name: 'Coach Benchmarks',
      description: 'Weekly benchmark WODs for the gym.',
      repositoryUrl: 'https://github.com/coachalex/wod-benchmarks',
      recordCheckpoint: false,
    });

    const files = await repoTree.list();
    expect(files).toContain('README.md');
    expect(files).toContain('PUBLISHING.md');
    expect(files).toContain('package.json');
    expect(files).toContain('.github/workflows/publish-feed.yml');
    expect(files).toContain('dist/manifest.json');
    expect(files).toContain('dist/README.md');
    expect(files).toContain('dist/index.html');
    expect(report.manifest.readmePath).toBe('README.md');
    expect(files.some((f) => f.startsWith('markdown/notebooks/benchmarks/') && f.endsWith('.md'))).toBe(true);
    expect(files.some((f) => f.startsWith('dist/chunks/notebook.benchmarks.'))).toBe(true);

    const distReadme = decodeUtf8(await repoTree.read('dist/README.md'));
    expect(distReadme).toContain('# Coach Benchmarks');
    expect(distReadme).toContain('Weekly benchmark WODs for the gym.');
    expect(distReadme).toContain('## Notebooks');
    expect(distReadme).not.toContain('https://github.com/new');
    expect(distReadme).not.toContain('git remote add origin');

    const rootReadme = decodeUtf8(await repoTree.read('README.md'));
    expect(rootReadme).toContain('# Coach Benchmarks');
    expect(rootReadme).toContain('PUBLISHING.md');

    const publishingGuide = decodeUtf8(await repoTree.read('PUBLISHING.md'));
    expect(publishingGuide).toContain('# Coach Benchmarks');
    expect(publishingGuide).toContain('Weekly benchmark WODs for the gym.');
    expect(publishingGuide).toContain('https://github.com/new');
    expect(publishingGuide).toContain('git remote add origin https://github.com/coachalex/wod-benchmarks.git');
    expect(publishingGuide).toContain('.github/workflows/publish-feed.yml');
    expect(publishingGuide).toContain('dist/');
    expect(publishingGuide).toContain('https://coachalex.github.io/wod-benchmarks/');
    expect(publishingGuide).toContain('/subscribe?url=');
    expect(publishingGuide).toContain('Updating Your Feed Later');
    expect(publishingGuide).toContain('markdown/notebooks/benchmarks/');

    // Record local export checkpoint and confirm dirty-check tracks lastExportedAt + manifestSha256
    const exportedAt = '2026-12-04T15:30:00.000Z';
    await recordPublishedFeedCheckpoint(storage, report, {
      targetKind: 'github-zip',
      exportedAt,
    });
    const cleanStatus = await checkUnpublishedFeedChanges(storage);
    expect(cleanStatus.dirty).toBe(false);
    expect(cleanStatus.lastExportedAt).toBe(exportedAt);
    expect(cleanStatus.manifestSha256).toBe(report.manifestSha256);
    expect(cleanStatus.targetKind).toBe('github-zip');

    // Mutate note content -> dirty becomes true again
    await storage.readwrite('notes').put({
      ...note,
      rawContent: `${raw}\nRX 135/95lb\n`,
    });
    const dirtyStatus = await checkUnpublishedFeedChanges(storage);
    expect(dirtyStatus.dirty).toBe(true);
    expect(dirtyStatus.changes).toEqual([{ notebookId: 'notebook.benchmarks', status: 'modified' }]);

    // Direct helper works without repositoryUrl (falls back to placeholders)
    const fallbackReadme = buildFeedRepositoryReadme({ name: 'My Gym Feed' });
    expect(fallbackReadme).toContain('https://<your-github-username>.github.io/my-gym-feed/');
  });

  it('resolves three-plane PublishTarget URLs and validates namespace-safe @username cloud routes', () => {
    expect(normalizeCloudUsername('  @@Coach-Alex  ')).toBe('coach-alex');
    expect(isValidCloudUsername('coach-alex')).toBe(true);
    expect(isValidCloudUsername('@a1')).toBe(true);
    expect(isValidCloudUsername('a')).toBe(true);
    expect(isValidCloudUsername('-bad')).toBe(false);
    expect(isValidCloudUsername('bad-')).toBe(false);
    expect(isValidCloudUsername('has_underscore')).toBe(false);
    expect(isValidCloudUsername('api')).toBe(false);
    expect(isValidCloudUsername('feed')).toBe(false);
    expect(isValidCloudUsername('settings')).toBe(false);

    expect(resolveSelfHostedFeedUrl('http://localhost:3000/')).toBe('http://localhost:3000/feed/');
    expect(resolveCloudFeedUrl('https://wod.wiki/', '@Coach-Alex')).toBe(
      'https://wod.wiki/@coach-alex/feed/',
    );
    expect(resolveCloudNotebookUrl('https://wod.wiki', 'coach-alex', 'notebook/benchmarks')).toBe(
      'https://wod.wiki/@coach-alex/benchmarks',
    );
    expect(
      resolveSubscribeUrl('https://wod.wiki', 'https://wod.wiki/@coach-alex/feed/'),
    ).toBe('https://wod.wiki/subscribe?url=https%3A%2F%2Fwod.wiki%2F%40coach-alex%2Ffeed%2F');

    expect(() => resolveCloudFeedUrl('https://wod.wiki', 'api')).toThrow(/Invalid cloud username/);
    expect(() => resolveCloudNotebookUrl('https://wod.wiki', 'coach-alex', '../etc/passwd')).toThrow(
      /Invalid notebook slug/,
    );

    expect(parseCloudHandlePath('/@coach-alex/feed')).toEqual({
      username: 'coach-alex',
      kind: 'feed',
      assetPath: 'index.html',
    });
    expect(parseCloudHandlePath('/@coach-alex/feed/manifest.json')).toEqual({
      username: 'coach-alex',
      kind: 'feed',
      assetPath: 'manifest.json',
    });
    expect(parseCloudHandlePath('/@coach-alex/feed/chunks/notebook.bench.12345678.json')).toEqual({
      username: 'coach-alex',
      kind: 'feed',
      assetPath: 'chunks/notebook.bench.12345678.json',
    });
    expect(parseCloudHandlePath('/@coach-alex/benchmarks')).toEqual({
      username: 'coach-alex',
      kind: 'notebook',
      notebookSlug: 'benchmarks',
    });
    expect(parseCloudHandlePath('/@coach-alex/feed/../secret.txt')).toBeNull();
    expect(parseCloudHandlePath('/@api/feed/manifest.json')).toBeNull();
    expect(parseCloudHandlePath('/feed/manifest.json')).toBeNull();

    // Active target is always ordered first
    const cloudOrdered = resolvePublishTargets({
      activeKind: 'cloud',
      origin: 'https://wod.wiki',
      cloudUsername: 'coach-alex',
      hasApiBackend: true,
    });
    expect(cloudOrdered.map((t) => t.kind)).toEqual(['cloud', 'self-hosted', 'github-zip']);
    expect(cloudOrdered[0]?.available).toBe(true);
    expect(cloudOrdered[0]?.active).toBe(true);
    expect(cloudOrdered[0]?.feedUrl).toBe('https://wod.wiki/@coach-alex/feed/');

    const localOrdered = resolvePublishTargets({
      activeKind: 'github-zip',
      origin: 'https://wod.wiki',
      hasApiBackend: false,
    });
    expect(localOrdered.map((t) => t.kind)).toEqual(['github-zip', 'self-hosted', 'cloud']);
    expect(localOrdered[0]?.available).toBe(true);
    expect(localOrdered[1]?.available).toBe(false);
    expect(localOrdered[2]?.available).toBe(false);
  });

  it('hardens QR inline script: resolves feedReviewUrl, escapes aria-label, and degrades gracefully on oversized URLs', () => {
    const script = qrInlineScript('https://wod.wiki');
    const makeEl = (attrs: Record<string, string> = {}) => {
      const attrMap = new Map(Object.entries(attrs));
      return {
        innerHTML: '',
        textContent: '',
        getAttribute: (k: string) => attrMap.get(k) ?? null,
        setAttribute: (k: string, v: string) => {
          attrMap.set(k, v);
        },
      };
    };

    const feedLink = makeEl();
    const nbLink = makeEl({ 'data-subscribe-notebook': 'notebook.strength' });
    const feedQr = makeEl({ 'data-qr-label': 'QR for "Garage & Gym"' });
    const okNbQr = makeEl({
      'data-qr-notebook': 'notebook.strength',
      'data-qr-label': 'QR for Strength',
    });
    const tooLongNbQr = makeEl({
      'data-qr-notebook': `notebook.${'x'.repeat(2600)}`,
      'data-qr-label': 'Too Long',
    });

    const selectors: Record<string, Array<ReturnType<typeof makeEl>>> = {
      '[data-subscribe-feed]': [feedLink],
      '[data-subscribe-notebook]': [nbLink],
      '[data-qr-feed]': [feedQr],
      '[data-qr-notebook]': [tooLongNbQr, okNbQr],
    };

    const mockWindow: {
      location: { href: string };
      wodFeedLanding?: {
        feedUrl: () => string;
        feedReviewUrl: (nb?: string | null) => string;
        subscribeUrl: (nb?: string | null) => string;
        qrSvg: (text: string, ariaLabel?: string) => string;
        render: (root: unknown) => void;
      };
    } = {
      location: { href: 'https://coach.example.org/gym-feed/index.html' },
    };
    const mockDocument = {
      readyState: 'loading',
      addEventListener: () => {},
    };

    const runner = new Function('window', 'document', script);
    runner(mockWindow, mockDocument);

    const api = mockWindow.wodFeedLanding!;
    expect(api.feedUrl()).toBe('https://coach.example.org/gym-feed/');
    expect(api.feedReviewUrl(null)).toBe(
      'https://wod.wiki/feed?source=https%3A%2F%2Fcoach.example.org%2Fgym-feed%2F',
    );
    expect(api.feedReviewUrl('notebook.strength')).toBe(
      'https://wod.wiki/feed?source=https%3A%2F%2Fcoach.example.org%2Fgym-feed%2F&notebook=strength',
    );
    expect(api.subscribeUrl('notebook.strength')).toBe(
      'https://wod.wiki/subscribe?source=https%3A%2F%2Fcoach.example.org%2Fgym-feed%2F&notebook=strength',
    );

    const escapedSvg = api.qrSvg('https://wod.wiki/feed', 'QR "A & B" <test>');
    expect(escapedSvg).toContain('aria-label="QR &quot;A &amp; B&quot; &lt;test&gt;"');

    api.render({
      querySelectorAll: (sel: string) => selectors[sel] ?? [],
    });

    expect(feedLink.getAttribute('href')).toBe(
      'https://wod.wiki/feed?source=https%3A%2F%2Fcoach.example.org%2Fgym-feed%2F',
    );
    expect(nbLink.getAttribute('href')).toBe(
      'https://wod.wiki/feed?source=https%3A%2F%2Fcoach.example.org%2Fgym-feed%2F&notebook=strength',
    );
    expect(feedQr.innerHTML).toContain('aria-label="QR for &quot;Garage &amp; Gym&quot;"');
    expect(tooLongNbQr.textContent).toContain('QR unavailable');
    expect(okNbQr.innerHTML).toContain('aria-label="QR for Strength"');

    const html = renderFeedLandingHtml({
      manifest: {
        name: 'Garage & Gym',
        schema: 10,
        version: 1,
        builtAt: '2026-12-09T00:00:00.000Z',
        chunks: [],
      },
      totalMs: 10,
      passMs: { scan: 0, blockIndex: 0, parseGate: 0, blockEfforts: 0, write: 10 },
      fileCount: 0,
      notebooks: [{ id: 'notebook.strength', label: 'Strength', notes: [] }],
      appOrigin: 'https://wod.wiki',
    });
    expect(html).toContain('href="https://wod.wiki/feed"');
    expect(html).toContain('data-qr-label="QR code to subscribe to Garage &amp; Gym"');
    expect(html).toContain('data-qr-label="QR code to subscribe to Strength"');
    expect(html).toContain('data-copy-feed-url');
    expect(html).toContain('<div class="table-scroll">');
    expect(html).toContain('@media print');
    expect(html).not.toContain('<p class="subscribe-row">');
    // Whole-feed QR renders directly inside .qr-plate (not hidden inside <details class="qr">)
    expect(html).not.toContain('<details class="qr">');
    expect(html).toMatch(/<div class="qr-plate">\s*<div class="qr-slot" data-qr-feed/);
    // Mineral/Arctic Frost theme, landmarks, OG metadata, and Executable Fence brand mark
    expect(html).toContain('prefers-color-scheme: dark');
    expect(html).toContain('<meta name="color-scheme" content="light dark"');
    expect(html).toContain('<header class="site-header">');
    expect(html).toContain('<main class="page-main">');
    expect(html).toContain('<footer class="page-footer">');
    expect(html).toContain('property="og:title"');
    expect(html).toContain('property="og:description"');
    expect(html).toContain('#49698d');

    // Distilled scannable previews & collapsed technical drawer
    const manyNotes = Array.from({ length: 7 }, (_, i) => ({
      title: `Workout ${i + 1}`,
      path: `markdown/notebooks/strength/w${i + 1}.md`,
      date: Date.parse('2026-12-09'),
      recordPath: `records/w${i + 1}@v1.json`,
      content: '# Workout\n```time\n10 Burpees\n```',
    }));
    const distilledHtml = renderFeedLandingHtml({
      manifest: {
        name: 'Distilled Feed',
        readmePath: 'README.md',
        schema: 10,
        version: 1,
        versionLabel: 'v1',
        commit: '',
        builtAt: '2026-12-09T00:00:00.000Z',
        chunks: [
          {
            id: 'notebook.strength',
            path: 'chunks/notebook.strength.json',
            sha256: 'a'.repeat(64),
            bytes: 1024,
            count: 7,
          },
        ],
      },
      totalMs: 12,
      passMs: { scan: 0, blockIndex: 0, parseGate: 0, blockEfforts: 0, write: 12 },
      fileCount: 7,
      notebooks: [
        {
          id: 'notebook.strength',
          label: 'Strength',
          description: 'Barbell fundamentals.',
          notes: manyNotes,
        },
      ],
    });
    expect(distilledHtml).toContain('Barbell fundamentals.');
    expect(distilledHtml).toContain('<details class="more-notes');
    expect(distilledHtml).toContain('Show all 7 notes (2 more)');
    expect(distilledHtml).not.toContain('markdown/notebooks/strength/w1.md');
    expect(distilledHtml).not.toContain('<pre>');
    expect(distilledHtml).toContain('<details class="tech-drawer no-print">');
    expect(distilledHtml).not.toContain('1 <code>v1</code>');
    expect(distilledHtml).not.toContain('<dt>commit</dt>');
    expect(distilledHtml).not.toContain('Build report');
  });
});
