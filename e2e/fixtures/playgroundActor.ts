import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { test as base, expect, type Locator, type Page } from '@playwright/test';
import JSZip from 'jszip';
import {
  buildDomainWorld,
  resetTestingVocabulary,
  type DomainWorld,
  type DomainWorldInput,
  type TestPropertyNoteInput,
} from '../../packages/core/src/testing';
import type { PublicationVisibility } from '../../packages/core/src';
import type { IEffort } from '../../packages/lang/src';
import { DB_VERSION } from '@bitcobblers/wod-wiki-storage';
import { compileSeedRow, seedNoteIdSync } from '../../packages/tools/src/seedbuild/compiler';
import { TEST_IDS } from '../contracts/TestIdContract';
import {
  WOD_DB,
  deleteNoteByRouteId,
  getNoteContentByRouteId,
  seedCompletedSessions,
  seedJournalNote,
  seedNote,
} from '../helpers/wodwikiDb';
import { gotoFeedSurface, syncFeed, waitForFeedReady } from '../helpers/feedReadiness';
import { seedBundledEquipment } from '../helpers/seedEquipment';
import { seedBundledEfforts } from '../helpers/seedEfforts';
import { JournalEntryPage } from '../pages/JournalEntryPage';
import { EquipmentPage } from '../pages/EquipmentPage';
import { EffortsPage } from '../pages/EffortsPage';
import { WallClockPage } from '../pages/WallClockPage';
import { currentDocument, replaceDocument } from '../utils/noteEditor';
import { installFastClock } from '../utils/fastClock';
import { isIgnoredSpa404ConsoleMessage } from '../utils/console-filters';
import { createCastRig, type CastRig } from './castRig';
import { createStepRecorder } from './stepRecorder';

export interface SeedWorldResult {
  world: DomainWorld;
  noteId: string;
  noteIds: string[];
  sessionIds: string[];
}

export interface PeerFeedSpec {
  name?: string;
  notebookSlug: string;
  notebookLabel?: string;
  notes: Array<{
    slug: string;
    title: string;
    markdown: string;
    dateIso?: string;
  }>;
}

export interface ExportedFeedZipSummary {
  noteIds: string[];
  sessionIds: string[];
  files: string[];
}

export interface PlaygroundTestActor {
  readonly page: Page;
  /** Chromecast dual-surface rig (degrades gracefully without hardware). */
  readonly cast: CastRig;
  goto(path: string): Promise<void>;
  assertCleanConsole(): void;
  allowPageErrors(): void;
  /** Wrap `test.step(label, fn)` capturing numbered QA screenshots. */
  step<T>(label: string, fn: () => Promise<T> | T): Promise<T>;
  /** Capture a numbered QA screenshot without wrapping a step body. */
  captureStep(label: string): Promise<void>;

  readonly seed: {
    world(input: DomainWorldInput): Promise<SeedWorldResult>;
    journalNote(date: string, markdown: string, opts?: { title?: string }): Promise<void>;
    note(noteId: string, markdown: string, opts?: { type?: string; title?: string; journalDate?: string; sourceId?: string; sourcePath?: string }): Promise<void>;
    notebook(slug: string, opts?: { title?: string; description?: string; icon?: string; isPublic?: boolean }): Promise<string>;
    propertyOverride(input: TestPropertyNoteInput): Promise<void>;
    completedSessions(noteId: string, sessions: Array<{ id: string; createdAt: number; duration: number }>): Promise<void>;
    bundledEquipment(): Promise<void>;
    bundledEfforts(): Promise<void>;
    mockPeerFeed(baseUrl: string, spec: PeerFeedSpec): Promise<{ manifestUrl: string; noteIds: string[] }>;
  };

  readonly journal: {
    openStream(query?: string): Promise<void>;
    openDate(date: string): Promise<JournalEntryPage>;
    clearDate(date: string): Promise<void>;
    expectNotePersisted(routeId: string, expectedSubstring: string): Promise<void>;
  };

  readonly notebooks: {
    openLibrary(query?: string): Promise<void>;
    openNotebook(slug: string, target?: string): Promise<void>;
    create(name: string, description?: string): Promise<void>;
    rename(slug: string, newName: string): Promise<void>;
    delete(slug: string): Promise<void>;
    promoteNote(notebookIds: readonly string[]): Promise<void>;
    setNotebookPublic(slugOrId: string, isPublic: boolean): Promise<void>;
  };

  readonly properties: {
    openEffort(slug?: string): Promise<EffortsPage>;
    openEquipment(slug?: string): Promise<EquipmentPage>;
    openTags(category?: string, slug?: string): Promise<void>;
    saveScopedOverride(targetNotebookId: string): Promise<void>;
  };

  readonly editor: {
    openNote(noteId: string): Promise<void>;
    replaceDocument(markdown: string): Promise<void>;
    readDocument(): Promise<string>;
    typeLine(text: string): Promise<void>;
    readStoredContent(routeId: string): Promise<string | null>;
  };

  readonly runtime: {
    useFastClock(speedFactor?: number): Promise<void>;
    startWorkout(): Promise<void>;
    advance(steps?: number): Promise<void>;
    stopSession(): Promise<void>;
    wallClock(): WallClockPage;
  };

  readonly wql: {
    openExplorer(query?: string): Promise<void>;
    openDashboard(slug: string): Promise<void>;
    queryStream(route: string, wql: string): Promise<void>;
    fillStreamQueryBar(wql: string): Promise<void>;
    openScopeMap(): Promise<void>;
    closeScopeMap(): Promise<void>;
    openCommandPalette(): Promise<Locator>;
    setStreamLayout(route: string, layout: 'cards' | 'feed' | 'rows' | 'agenda' | 'planner'): Promise<void>;
    expectStreamContains(text: string): Promise<void>;
    expectStreamExcludes(text: string): Promise<void>;
  };

  readonly feeds: {
    waitForReady(): Promise<void>;
    openFeeds(): Promise<void>;
    syncNow(feedId: string): Promise<void>;
    openPromotionPopover(): Promise<void>;
    closePromotionPopover(): Promise<void>;
    setSessionPublic(sessionId: string, isPublic: boolean): Promise<void>;
    expectPublicationVisibility(expected: PublicationVisibility): Promise<void>;
    exportPortable(format: 'feed-repo-zip'): Promise<ExportedFeedZipSummary>;
  };
}

async function ensureAppOriginReady(page: Page): Promise<void> {
  if (page.url() === 'about:blank' || !page.url().startsWith('http')) {
    await gotoFeedSurface(page, '/');
  } else {
    await waitForFeedReady(page);
  }
}

async function waitForMainReady(page: Page, timeout = 20_000): Promise<void> {
  await expect(page.locator('main').first()).toHaveAttribute('data-agent-status', 'ready', { timeout });
}

async function waitForRouteReady(page: Page, pathnamePattern: RegExp, timeout = 20_000): Promise<void> {
  await expect(page).toHaveURL((url) => pathnamePattern.test(url.pathname), { timeout });
  await expect
    .poll(
      async () => {
        const raw = await page.locator('#agent-view-state').textContent().catch(() => null);
        if (!raw) return null;
        try {
          const parsed = JSON.parse(raw) as { status?: string; route?: { pathname?: string } };
          if (parsed.status !== 'ready') return null;
          return parsed.route?.pathname ?? null;
        } catch {
          return null;
        }
      },
      {
        timeout,
        message: `Expected #agent-view-state to commit route matching ${pathnamePattern} with status "ready"`,
      },
    )
    .toMatch(pathnamePattern);
  await waitForMainReady(page, timeout);
}

export const test = base.extend<{ app: PlaygroundTestActor }>({
  app: async ({ page }, use, testInfo) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    let pageErrorsAllowed = false;
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() !== 'error') return;
      if (isIgnoredSpa404ConsoleMessage(msg.text(), msg.location()?.url)) return;
      consoleErrors.push(msg.text());
    });

    const isColdBoot =
      testInfo.title.includes('@cold-boot') ||
      testInfo.titlePath.some((segment) => segment.includes('@cold-boot'));

    try {
      const e2eHead = readFileSync(testInfo.file, 'utf8').slice(0, 256);
      const specMatch = e2eHead.match(/^\/\/\s*spec:\s*(\S+)/m);
      if (specMatch) {
        const specText = readFileSync(specMatch[1], 'utf8').slice(0, 1024);
        const idMatch = specText.match(/^#\s+([A-Z]+-\d+)\s+[—-]/m);
        if (idMatch) {
          const targetBase = process.env.TARGET_URL || testInfo.project.use.baseURL || 'https://main.preview.wod.wiki';
          let ontologyBase = 'https://wod.wiki/ontology';
          const previewMatch = targetBase.match(/^https?:\/\/([a-z0-9-]+)\.preview\.wod\.wiki/i);
          if (previewMatch) ontologyBase = `https://${previewMatch[1]}.preview.wod.wiki/ontology`;
          testInfo.annotations.push({
            type: 'ontology',
            description: `${ontologyBase}/#/journey/${encodeURIComponent(idMatch[1])}`,
          });
        }
      }
    } catch {
      // Non-fatal: spec annotation is best-effort
    }

    if (!isColdBoot) {
      await page.addInitScript(() => {
        window.localStorage.setItem('wodwiki.profileInitialized.v1', 'true');
      });
    }

    const cast = createCastRig(page);
    const stepRecorder = createStepRecorder({ page, testInfo, cast });

    const actor: PlaygroundTestActor = {
      page,
      cast,

      async goto(path: string): Promise<void> {
        await gotoFeedSurface(page, path);
        await expect(page.locator('body')).toHaveAttribute('data-app-hydrated', 'true', { timeout: 20_000 });
      },

      async step<T>(label: string, fn: () => Promise<T> | T): Promise<T> {
        return stepRecorder.step(label, fn);
      },

      async captureStep(label: string): Promise<void> {
        await stepRecorder.captureStep(label);
      },

      assertCleanConsole(): void {
        expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
        expect(consoleErrors, `Console errors:\n${consoleErrors.join('\n')}`).toEqual([]);
      },

      allowPageErrors(): void {
        pageErrorsAllowed = true;
      },

      seed: {
        async world(input: DomainWorldInput): Promise<SeedWorldResult> {
          await ensureAppOriginReady(page);
          resetTestingVocabulary();
          const world = buildDomainWorld(input);
          const explicitIds = new Set(world.notes.map((n) => n.id));
          const notebooksToWrite = world.notebooks.filter((nb) => !explicitIds.has(nb.id));
          const bundledEfforts = (input.propertyNotes ?? [])
            .filter((p) => p.kind === 'effort' && !p.asOverride && (!p.notebookId || p.notebookId === 'notebook/defaults'))
            .map((p) => ({
              id: p.id ?? `effort-${p.slug}`,
              slug: p.slug,
              label: p.label,
              aliases: p.aliases ?? [],
              baseAttributes: { met: 5.0, ...(p.baseAttributes ?? {}) } as IEffort['baseAttributes'],
              registrySource: 'bundled' as const,
              sourceId: 'core',
              ...(p.body ? { body: p.body } : {}),
            }));
          const bundledEquipment = (input.propertyNotes ?? [])
            .filter((p) => p.kind === 'equipment' && !p.asOverride && (!p.notebookId || p.notebookId === 'notebook/defaults'))
            .map((p) => ({
              id: p.id ?? `equipment-${p.slug}`,
              slug: p.slug,
              label: p.label,
              aliases: p.aliases ?? [],
              registrySource: 'bundled' as const,
              sourceId: 'core',
              ...(p.body ? { body: p.body } : {}),
            }));

          await page.evaluate(
            async ({ dbName, version, payload }) => {
              const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const req = indexedDB.open(dbName);
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
              });
              try {
                if (db.version !== version) {
                  throw new Error(`Expected IndexedDB v${version}, found v${db.version}`);
                }
                const storeNames = [
                  'notes',
                  'block_revisions',
                  'block_index',
                  'block_efforts',
                  'block_equipment',
                  'tags',
                  'note_tags',
                  'notebook_links',
                  'property_overrides',
                  'efforts',
                  'equipment',
                  'page',
                  'page_notes',
                  'sessions',
                  'events',
                ].filter((name) => db.objectStoreNames.contains(name));

                await new Promise<void>((resolve, reject) => {
                  const tx = db.transaction(storeNames, 'readwrite');
                  const txError = (ev: Event): unknown =>
                    tx.error ?? ((ev.target as IDBRequest | null)?.error ?? new Error('IndexedDB transaction failed'));
                  tx.oncomplete = () => resolve();
                  tx.onerror = (ev) => reject(txError(ev));
                  tx.onabort = (ev) => reject(txError(ev));

                  const getKey = (req: IDBRequest<IDBValidKey | undefined>): Promise<IDBValidKey | undefined> =>
                    new Promise((res) => {
                      req.onsuccess = () => res(req.result);
                      req.onerror = (ev) => { ev.preventDefault(); res(undefined); };
                    });

                  /** Drop rows that would violate a unique secondary index before `.put`. */
                  const putUniqueSafe = async <T extends { id: IDBValidKey }>(storeName: string, row: T): Promise<void> => {
                    const store = tx.objectStore(storeName);
                    const fields = row as unknown as Record<string, unknown>;
                    const conflicts: Array<[string, IDBValidKey]> = [];
                    if (storeName === 'page') {
                      if (fields.date !== undefined) conflicts.push(['by-date', fields.date as string]);
                      if (fields.slug !== undefined) conflicts.push(['by-slug', fields.slug as string]);
                    } else if (storeName === 'page_notes') {
                      conflicts.push(['by-page-note', [fields.pageId as string, fields.noteId as string]]);
                    } else if (storeName === 'tags') {
                      conflicts.push(['by-label', fields.label as string]);
                    } else if (storeName === 'note_tags') {
                      conflicts.push(['by-note-tag', [fields.noteId as string, fields.tagId as string]]);
                    } else if (storeName === 'notebook_links') {
                      conflicts.push(['by-notebook-target', [fields.notebookId as string, fields.targetKind as string, fields.targetId as string]]);
                    }
                    for (const [indexName, key] of conflicts) {
                      const existingKey = await getKey(store.index(indexName).getKey(key));
                      if (existingKey === undefined || existingKey === row.id) continue;
                      if (storeName === 'page' && tx.objectStoreNames.contains('page_notes')) {
                        // Remap the existing page's page_notes onto the incoming page id.
                        const links = await new Promise<{ id: string }[]>((res) => {
                          const req = tx.objectStore('page_notes').index('by-page').getAll(existingKey);
                          req.onsuccess = () => res(req.result);
                          req.onerror = (ev) => { ev.preventDefault(); res([]); };
                        });
                        for (const link of links) {
                          tx.objectStore('page_notes').delete(link.id);
                          tx.objectStore('page_notes').put({ ...link, pageId: row.id as string });
                        }
                      }
                      store.delete(existingKey);
                    }
                    store.put(row);
                  };

                  const seedRows = async (): Promise<void> => {
                    for (const nb of payload.notebooksToWrite) tx.objectStore('notes').put(nb);
                    for (const note of payload.world.notes) tx.objectStore('notes').put(note);
                    for (const rev of payload.world.revisions) tx.objectStore('block_revisions').put(rev);
                    for (const row of payload.world.blockIndex) tx.objectStore('block_index').put(row);
                    for (const row of payload.world.blockEfforts) tx.objectStore('block_efforts').put(row);
                    if (db.objectStoreNames.contains('block_equipment')) {
                      for (const row of payload.world.blockEquipment) tx.objectStore('block_equipment').put(row);
                    }
                    for (const tag of payload.world.tags) await putUniqueSafe('tags', tag);
                    for (const nt of payload.world.noteTags) await putUniqueSafe('note_tags', nt);
                    if (db.objectStoreNames.contains('notebook_links')) {
                      for (const link of payload.world.notebookLinks) await putUniqueSafe('notebook_links', link);
                    }
                    if (db.objectStoreNames.contains('property_overrides')) {
                      for (const ov of payload.world.propertyOverrides) tx.objectStore('property_overrides').put(ov);
                    }
                    for (const eff of payload.bundledEfforts) tx.objectStore('efforts').put(eff);
                    for (const eq of payload.bundledEquipment) tx.objectStore('equipment').put(eq);
                    for (const pg of payload.world.pages) await putUniqueSafe('page', pg);
                    for (const pn of payload.world.pageNotes) await putUniqueSafe('page_notes', pn);
                    for (const sess of payload.world.sessions) tx.objectStore('sessions').put(sess);
                    for (const ev of payload.world.events) tx.objectStore('events').put(ev);
                  };
                  void seedRows();
                });
                const bc = new BroadcastChannel('wodwiki.seed');
                bc.postMessage({ type: 'seed-imported', sourceId: 'test-actor' });
                bc.close();
              } finally {
                db.close();
              }
            },
            {
              dbName: WOD_DB,
              version: DB_VERSION,
              payload: { world, notebooksToWrite, bundledEfforts, bundledEquipment },
            },
          );

          const noteIds = world.notes.map((n) => n.id);
          return {
            world,
            noteId: noteIds[0] ?? '',
            noteIds,
            sessionIds: world.sessions.map((s) => s.id),
          };
        },

        async journalNote(date: string, markdown: string, opts?: { title?: string }): Promise<void> {
          await ensureAppOriginReady(page);
          await seedJournalNote(page, date, markdown, opts);
        },

        async note(noteId: string, markdown: string, opts): Promise<void> {
          await ensureAppOriginReady(page);
          await seedNote(page, noteId, markdown, opts);
        },

        async notebook(slug: string, opts): Promise<string> {
          await ensureAppOriginReady(page);
          const cleanSlug = slug.replace(/^notebook\//, '');
          const notebookId = `notebook/${cleanSlug}`;
          const title = opts?.title ?? cleanSlug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
          const desc = opts?.description ?? `${title} workouts`;
          const icon = opts?.icon ?? '🏋️';
          const isPublic = opts?.isPublic ?? false;

          await page.evaluate(
            async ({ dbName, notebookId: nbId, title: nbTitle, desc: nbDesc, icon: nbIcon, isPublic: pub }) => {
              const db = await new Promise<IDBDatabase>((resolve, reject) => {
                const req = indexedDB.open(dbName);
                req.onsuccess = () => resolve(req.result);
                req.onerror = () => reject(req.error);
              });
              try {
                await new Promise<void>((resolve, reject) => {
                  const tx = db.transaction(['notes'], 'readwrite');
                  tx.objectStore('notes').put({
                    id: nbId,
                    notebookId: nbId,
                    title: nbTitle,
                    rawContent: `---\ndescription: ${JSON.stringify(nbDesc)}\nicon: ${JSON.stringify(nbIcon)}\n---\n\n# ${nbTitle}\n`,
                    sourceRevision: 1,
                    blocks: {},
                    createdAt: Date.now(),
                    seedOrigin: 'user',
                    public: pub,
                  });
                  tx.oncomplete = () => resolve();
                  tx.onerror = (ev) =>
                    reject(tx.error ?? ((ev.target as IDBRequest | null)?.error ?? new Error('IndexedDB transaction failed')));
                });
              } finally {
                db.close();
              }
            },
            { dbName: WOD_DB, notebookId, title, desc, icon, isPublic },
          );
          return notebookId;
        },

        async propertyOverride(input: TestPropertyNoteInput): Promise<void> {
          await actor.seed.world({ propertyNotes: [{ ...input, asOverride: true }] });
        },

        async completedSessions(noteId: string, sessions): Promise<void> {
          await ensureAppOriginReady(page);
          await seedCompletedSessions(page, noteId, sessions);
        },

        async bundledEquipment(): Promise<void> {
          await ensureAppOriginReady(page);
          await seedBundledEquipment(page);
        },

        async bundledEfforts(): Promise<void> {
          await ensureAppOriginReady(page);
          await seedBundledEfforts(page);
        },

        async mockPeerFeed(baseUrl: string, spec: PeerFeedSpec) {
          const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
          const rows = [];
          const recordMap = new Map<string, string>();
          const indexRecords = [];
          const noteIds: string[] = [];

          for (const item of spec.notes) {
            const relPath = `markdown/notebooks/${spec.notebookSlug}/${item.slug}.md`;
            const createdAt = Date.parse(item.dateIso ?? '2026-11-01T12:00:00Z');
            const row = compileSeedRow(relPath, item.markdown, {
              noteTitle: item.title,
              routeId: `${spec.notebookSlug}/${item.slug}`,
              sourceId: `notebook:${spec.notebookSlug}/${item.slug}`,
              createdAt,
            });
            const uuid = seedNoteIdSync(relPath);
            row.uuid = uuid;
            row.commit = 'abc1234';
            row.version = 1;
            rows.push(row);
            noteIds.push(uuid);

            const recordJson = JSON.stringify(row, null, 2);
            const recordSha = createHash('sha256').update(recordJson).digest('hex');
            const recordRelPath = relPath.replace(/\.md$/, '.json');
            recordMap.set(recordRelPath, recordJson);
            indexRecords.push({
              uuid,
              path: relPath,
              recordPath: recordRelPath,
              commit: 'abc1234',
              version: 1,
              sha256: recordSha,
              title: item.title,
              date: createdAt,
            });
          }

          const chunkJson = JSON.stringify(rows);
          const chunkSha = createHash('sha256').update(chunkJson).digest('hex');
          const chunkId = `notebook.${spec.notebookSlug}`;
          const chunkPath = `chunks/${chunkId}.${chunkSha.slice(0, 8)}.json`;
          const indexPath = `indexes/notebooks/${chunkId}.json`;
          const summary = {
            notebookId: chunkId,
            label: spec.notebookLabel ?? spec.notebookSlug,
            category: spec.notebookSlug,
            indexPath,
            version: 1,
            commit: 'abc1234',
            builtAt: '2026-11-10T00:00:00.000Z',
            sha256: chunkSha,
            bytes: Buffer.byteLength(chunkJson),
            count: rows.length,
          };
          const notebookIndexJson = JSON.stringify({ ...summary, records: indexRecords });
          const manifestJson = JSON.stringify({
            name: spec.name ?? `Peer ${spec.notebookSlug} Feed`,
            description: `Peer feed for ${spec.notebookSlug}`,
            schema: 9,
            version: 1,
            builtAt: '2026-11-10T00:00:00.000Z',
            chunks: [{ id: chunkId, path: chunkPath, sha256: chunkSha, bytes: Buffer.byteLength(chunkJson), count: rows.length }],
            notebooks: [summary],
          });

          await page.context().route(`${normalizedBase}**`, async (route) => {
            const url = route.request().url();
            const rel = url.slice(normalizedBase.length).split('?')[0] ?? '';
            if (rel === 'manifest.json') {
              await route.fulfill({ status: 200, contentType: 'application/json', body: manifestJson });
              return;
            }
            if (rel === indexPath) {
              await route.fulfill({ status: 200, contentType: 'application/json', body: notebookIndexJson });
              return;
            }
            if (rel === chunkPath) {
              await route.fulfill({ status: 200, contentType: 'application/json', body: chunkJson });
              return;
            }
            const rec = recordMap.get(rel);
            if (rec) {
              await route.fulfill({ status: 200, contentType: 'application/json', body: rec });
              return;
            }
            await route.fulfill({ status: 404, body: 'Not found' });
          });

          return { manifestUrl: `${normalizedBase}manifest.json`, noteIds };
        },
      },

      journal: {
        async openStream(query?: string): Promise<void> {
          const url = query ? `/journal?q=${encodeURIComponent(query)}` : '/journal';
          await gotoFeedSurface(page, url);
        },

        async openDate(date: string): Promise<JournalEntryPage> {
          const jp = new JournalEntryPage(page);
          await jp.goto(date);
          return jp;
        },

        async clearDate(date: string): Promise<void> {
          await ensureAppOriginReady(page);
          await deleteNoteByRouteId(page, `journal/${date}`);
        },

        async expectNotePersisted(routeId: string, expectedSubstring: string): Promise<void> {
          const jp = new JournalEntryPage(page);
          await jp.awaitNotePersisted(routeId, expectedSubstring);
        },
      },

      notebooks: {
        async openLibrary(query?: string): Promise<void> {
          const url = query ? `/notebooks?q=${encodeURIComponent(query)}` : '/notebooks';
          await gotoFeedSurface(page, url);
          await waitForMainReady(page);
        },

        async openNotebook(slug: string, target?: string): Promise<void> {
          const clean = slug.replace(/^notebook\//, '');
          const path = target ? `/notebook/${clean}/${target}` : `/notebook/${clean}`;
          await gotoFeedSurface(page, path);
        },

        async create(name: string, description?: string): Promise<void> {
          await waitForMainReady(page);
          await clickStreamAdd(page);
          const dialog = page.locator('[role="dialog"]');
          await dialog.getByPlaceholder('e.g., Morning Routines').fill(name);
          if (description) {
            const descInput = dialog.locator('textarea, input[name="description"]').first();
            if ((await descInput.count()) > 0) await descInput.fill(description);
          }
          await dialog.getByRole('button', { name: 'Create' }).click();
          await waitForRouteReady(page, /^\/notebook\//);
        },

        async rename(slug: string, newName: string): Promise<void> {
          const clean = slug.replace(/^notebook\//, '');
          const editBtn = page.getByTestId(`notebook-edit-${clean}`);
          if (!(await editBtn.isVisible().catch(() => false))) {
            const row = page
              .getByTestId('library-row-notebook')
              .filter({ has: page.locator(`a[href="/notebook/${clean}"]`) })
              .first();
            await row.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW).click();
          }
          await editBtn.click();
          const dialog = page.locator('[role="dialog"]');
          await dialog.getByPlaceholder('e.g., Morning Routines').fill(newName);
          await dialog.getByRole('button', { name: 'Save' }).click();
          await expect(page.getByTestId(TEST_IDS.STREAM_VIEW)).toContainText(newName);
        },

        async delete(slug: string): Promise<void> {
          const clean = slug.replace(/^notebook\//, '');
          const deleteBtn = page.getByTestId(`notebook-delete-${clean}`);
          if (!(await deleteBtn.isVisible().catch(() => false))) {
            const row = page
              .getByTestId('library-row-notebook')
              .filter({ has: page.locator(`a[href="/notebook/${clean}"]`) })
              .first();
            await row.getByTestId(TEST_IDS.LIBRARY_ROW_OVERFLOW).click();
          }
          await deleteBtn.click();
          await page.getByTestId(`notebook-delete-confirm-${clean}`).click();
        },

        async promoteNote(notebookIds: readonly string[]): Promise<void> {
          await actor.feeds.openPromotionPopover();
          const popover = page.getByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER);
          for (const rawId of notebookIds) {
            const nbId = rawId.startsWith('notebook/') ? rawId : `notebook/${rawId}`;
            const chip = popover.getByTestId(`promotion-notebook-chip-${nbId}`);
            await chip.locator('button').first().click();
          }
        },

        async setNotebookPublic(slugOrId: string, isPublic: boolean): Promise<void> {
          await actor.feeds.openPromotionPopover();
          const popover = page.getByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER);
          const slug = slugOrId.replace(/^notebook\//, '');
          const specific = popover.getByTestId(`publication-notebook-public-toggle-${slug}`);
          const toggle =
            (await specific.count()) > 0
              ? specific
              : popover.getByTestId(TEST_IDS.PUBLICATION_NOTEBOOK_PUBLIC_TOGGLE);
          if ((await toggle.isChecked()) !== isPublic) {
            await toggle.click();
          }
        },
      },

      properties: {
        async openEffort(slug?: string): Promise<EffortsPage> {
          const path = slug ? `/effort/${slug}` : '/efforts';
          await gotoFeedSurface(page, path);
          return new EffortsPage(page);
        },

        async openEquipment(slug?: string): Promise<EquipmentPage> {
          const path = slug ? `/equipment/${slug}` : '/equipment';
          await gotoFeedSurface(page, path);
          return new EquipmentPage(page);
        },

        async openTags(category?: string, slug?: string): Promise<void> {
          const path = category && slug ? `/t/${category}/${slug}` : category ? `/t/${category}` : '/tags';
          await gotoFeedSurface(page, path);
        },

        async saveScopedOverride(targetNotebookId: string): Promise<void> {
          const sheet = page.getByTestId(TEST_IDS.PROPERTY_OVERRIDE_SHEET);
          await expect(sheet).toBeVisible();
          const normalizedTarget = targetNotebookId.startsWith('notebook/')
            ? targetNotebookId
            : `notebook/${targetNotebookId}`;
          await sheet.getByTestId(`override-target-${normalizedTarget}`).click();
          await expect(sheet).toBeHidden();
        },
      },

      editor: {
        async openNote(noteId: string): Promise<void> {
          await gotoFeedSurface(page, `/note/${noteId}`);
        },

        async replaceDocument(markdown: string): Promise<void> {
          await replaceDocument(page, markdown);
        },

        async readDocument(): Promise<string> {
          return currentDocument(page);
        },

        async typeLine(text: string): Promise<void> {
          const cm = page.locator('.cm-content[contenteditable="true"]').first();
          await cm.click();
          await page.keyboard.press(process.platform === 'darwin' ? 'Meta+ArrowDown' : 'Control+End');
          await page.keyboard.press('Enter');
          await page.keyboard.type(text);
          await page.keyboard.press('Enter');
        },

        async readStoredContent(routeId: string): Promise<string | null> {
          return getNoteContentByRouteId(page, routeId);
        },
      },

      runtime: {
        async useFastClock(speedFactor = 20): Promise<void> {
          await installFastClock(page, speedFactor);
        },

        async startWorkout(): Promise<void> {
          const startBtn = page
            .locator(`[data-testid="${TEST_IDS.EDITOR_START_WORKOUT}"], button[aria-label*="Run" i], button:has-text("Run")`)
            .first();
          await startBtn.click();
        },

        async advance(steps = 1): Promise<void> {
          for (let i = 0; i < steps; i++) {
            const nextBtn = page
              .locator(`[data-testid="${TEST_IDS.TIMER_NEXT_BLOCK}"], [data-testid="${TEST_IDS.TRACKER_NEXT_BUTTON}"]`)
              .first();
            await nextBtn.click();
          }
        },

        async stopSession(): Promise<void> {
          await page.getByTestId(TEST_IDS.TIMER_STOP_SESSION).first().click();
          const confirm = page.getByTestId(TEST_IDS.CLOCK_STOP_CONFIRM_ACCEPT);
          if ((await confirm.count()) > 0 && (await confirm.isVisible())) {
            await confirm.click();
          }
        },

        wallClock(): WallClockPage {
          return new WallClockPage(page);
        },
      },

      wql: {
        async openExplorer(query?: string): Promise<void> {
          const path = query ? `/dashboards?q=${encodeURIComponent(query)}` : '/dashboards';
          await gotoFeedSurface(page, path);
        },

        async openDashboard(slug: string): Promise<void> {
          await gotoFeedSurface(page, `/dashboard/${slug}`);
        },

        async queryStream(route: string, wql: string): Promise<void> {
          await gotoFeedSurface(page, `${route}?q=${encodeURIComponent(wql)}`);
          await waitForMainReady(page);
        },

        async fillStreamQueryBar(wql: string): Promise<void> {
          const bar = page.getByTestId(TEST_IDS.STREAM_QUERY_BAR);
          await expect(bar).toBeVisible();
          const editor = bar.getByLabel('WQL', { exact: true });
          if (!(await editor.isVisible())) {
            await bar.getByTestId(TEST_IDS.WQL_SCOPE_TOGGLE).click();
            await expect(editor).toBeVisible();
          }
          await editor.fill(wql);
          await editor.press('Enter');
        },

        async openScopeMap(): Promise<void> {
          const bar = page.getByTestId(TEST_IDS.STREAM_QUERY_BAR);
          const toggle = bar.getByTestId(TEST_IDS.WQL_SCOPE_TOGGLE);
          // Focusing first settles `focus-within:flex-wrap` before click coordinates are computed.
          await toggle.focus();
          await toggle.click();
          await expect(bar.getByTestId(TEST_IDS.WQL_SCOPE_MAP)).toBeVisible();
        },

        async closeScopeMap(): Promise<void> {
          const bar = page.getByTestId(TEST_IDS.STREAM_QUERY_BAR);
          await bar.getByTestId(TEST_IDS.WQL_SCOPE_CLOSE).click();
          await expect(bar.getByTestId(TEST_IDS.WQL_SCOPE_MAP)).toBeHidden();
        },

        async openCommandPalette(): Promise<Locator> {
          await page.keyboard.press('ControlOrMeta+k');
          const dialog = page.getByRole('dialog', { name: 'Command Palette' });
          await expect(dialog).toBeVisible();
          return dialog;
        },

        async setStreamLayout(route: string, layout): Promise<void> {
          await page.addInitScript(
            ({ key, mode }) => {
              window.localStorage.setItem(
                key,
                JSON.stringify({ level: 'note', layout: mode, visibleFields: ['title', 'excerpt', 'date'] }),
              );
            },
            { key: `wodwiki.viewSettings.v1${route}`, mode: layout },
          );
        },

        async expectStreamContains(text: string): Promise<void> {
          await waitForMainReady(page);
          await expect(page.getByTestId(TEST_IDS.STREAM_VIEW)).toContainText(text);
        },

        async expectStreamExcludes(text: string): Promise<void> {
          await waitForMainReady(page);
          await expect(page.getByTestId(TEST_IDS.STREAM_VIEW)).not.toContainText(text);
        },
      },

      feeds: {
        async waitForReady(): Promise<void> {
          await waitForFeedReady(page);
        },

        async openFeeds(): Promise<void> {
          await gotoFeedSurface(page, '/feeds');
        },

        async syncNow(feedId: string): Promise<void> {
          await syncFeed(page, feedId);
        },

        async openPromotionPopover(): Promise<void> {
          const popover = page.getByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER);
          if (!(await popover.isVisible())) {
            await page.getByTestId(TEST_IDS.PUBLICATION_PILL).first().click();
            await expect(popover).toBeVisible();
          }
        },

        async closePromotionPopover(): Promise<void> {
          const popover = page.getByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER);
          if (await popover.isVisible()) {
            await page.keyboard.press('Escape');
          }
        },

        async setSessionPublic(sessionId: string, isPublic: boolean): Promise<void> {
          await actor.feeds.openPromotionPopover();
          const popover = page.getByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER);
          const toggle = popover.getByTestId(`publication-session-toggle-${sessionId}`);
          if ((await toggle.isChecked()) !== isPublic) {
            await toggle.click();
          }
        },

        async expectPublicationVisibility(expected: PublicationVisibility): Promise<void> {
          const pill = page.getByTestId(TEST_IDS.PUBLICATION_PILL).first();
          await expect(pill).toHaveAttribute('data-visibility', expected);
        },

        async exportPortable(_format: 'feed-repo-zip'): Promise<ExportedFeedZipSummary> {
          await actor.feeds.openPromotionPopover();
          const popover = page.getByTestId(TEST_IDS.PUBLICATION_PILL_POPOVER);
          const downloadPromise = page.waitForEvent('download');
          await popover.getByTestId(TEST_IDS.PUBLICATION_EXPORT_REPO_ZIP_BTN).click();
          const download = await downloadPromise;
          const archivePath = await download.path();
          if (!archivePath) throw new Error('Playwright download path unavailable');
          const zipBytes = readFileSync(archivePath);
          const zip = await JSZip.loadAsync(zipBytes);
          const files = Object.keys(zip.files).filter((name) => !zip.files[name]!.dir);
          const noteIds: string[] = [];
          const sessionIds: string[] = [];

          for (const fileName of files) {
            if (fileName.startsWith('dist/chunks/notebook.') && fileName.endsWith('.json')) {
              const raw = await zip.file(fileName)!.async('string');
              const rows = JSON.parse(raw) as Array<{ uuid?: string; path?: string }>;
              for (const row of rows) {
                if (row.uuid) noteIds.push(row.uuid);
              }
            }
            if (fileName.endsWith('.jsonl')) {
              const raw = await zip.file(fileName)!.async('string');
              for (const line of raw.split(/\r?\n/)) {
                if (!line.trim()) continue;
                const parsed = JSON.parse(line) as { id?: string; kind?: string; record?: { id?: string }; session?: { id?: string } };
                const sid = parsed.session?.id ?? (parsed.kind === 'session' ? (parsed.id ?? parsed.record?.id) : undefined);
                if (sid && !sessionIds.includes(sid)) sessionIds.push(sid);
              }
            }
          }

          return { noteIds, sessionIds, files };
        },
      },
    };

    // eslint-disable-next-line react-hooks/rules-of-hooks
    await use(actor);

    stepRecorder.attachManifest();

    if (!pageErrorsAllowed) {
      expect(pageErrors, `Uncaught page errors:\n${pageErrors.join('\n')}`).toEqual([]);
    }
  },
});

export async function clickStreamAdd(page: Page): Promise<void> {
  const viewTrigger = page.getByTestId(TEST_IDS.STREAM_VIEW_POPOVER_TRIGGER);
  if (await viewTrigger.isVisible().catch(() => false)) {
    await viewTrigger.click();
    const addBtn = page.getByTestId(TEST_IDS.STREAM_VIEW_ADD_ACTION);
    await expect(addBtn).toBeVisible({ timeout: 5_000 });
    await addBtn.click();
    return;
  }
  const mobileCta = page
    .locator(
      `[data-testid="${TEST_IDS.NOTEBOOKS_CREATE_BUTTON}"], [data-testid="${TEST_IDS.EFFORTS_CREATE_BTN}"], [data-testid="${TEST_IDS.NEW_ENTRY_PRIMARY}"]`,
    )
    .first();
  await expect(mobileCta).toBeVisible({ timeout: 10_000 });
  await mobileCta.click();
}

export async function openL3Surface(page: Page): Promise<Locator> {
  const inlineRail = page.getByTestId(TEST_IDS.L3_INLINE_RAIL);
  const desktopTrigger = page.getByTestId('l3-drawer-trigger');
  const mobileOverflow = page.getByTestId(TEST_IDS.ACTIONS_OVERFLOW);

  // Wait for an L3 surface or trigger to mount after client-side navigation/hydration
  // before falling back to document body.
  await inlineRail
    .or(desktopTrigger)
    .or(mobileOverflow)
    .first()
    .waitFor({ state: 'visible', timeout: 10_000 })
    .catch(() => {});

  if (await inlineRail.isVisible().catch(() => false)) {
    return inlineRail;
  }
  if (await desktopTrigger.isVisible().catch(() => false)) {
    const drawer = page.getByTestId(TEST_IDS.L3_RIGHT_DRAWER);
    if (!(await drawer.isVisible().catch(() => false))) {
      await desktopTrigger.click();
    }
    await expect(drawer).toBeVisible({ timeout: 5_000 });
    return drawer;
  }
  if (await mobileOverflow.isVisible().catch(() => false)) {
    const sheet = page.getByTestId(TEST_IDS.ACTIONS_SHEET_L3);
    if (!(await sheet.isVisible().catch(() => false))) {
      await mobileOverflow.click();
    }
    await expect(sheet).toBeVisible({ timeout: 5_000 });
    return sheet;
  }
  return page.locator('body');
}

export async function openL3Action(page: Page, locator: Locator): Promise<void> {
  if (await locator.isVisible().catch(() => false)) return;
  const surface = await openL3Surface(page);
  if (await locator.isVisible().catch(() => false)) return;
  let guard = 10;
  while (guard-- > 0) {
    const nextClosed = surface.locator('details:not([open]) > summary').first();
    if (!(await nextClosed.isVisible().catch(() => false))) break;
    await nextClosed.click();
    if (await locator.isVisible().catch(() => false)) return;
  }
}

export { expect, TEST_IDS };
