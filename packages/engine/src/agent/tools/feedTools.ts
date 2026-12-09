import { z } from 'zod';
import { notebookSlugFromId, toNotebookId } from '@bitcobblers/wod-wiki-core';
import {
  deleteFeedSourceHeadless,
  listFeedSubscriptionsHeadless,
  readFeedRegistryHeadless,
  subscribeFeedSourceHeadless,
  unsubscribeFeedSourceHeadless,
  type RetentionNote,
} from '../../feed/lifecycle';
import {
  exportPortableFilesFromStorage,
  ingestNotebookMetadataIndex,
  ingestPortableFilesIntoStorage,
} from '../../feed/ingestor';
import {
  checkUnpublishedFeedChanges,
  publishFeedFromStorage,
} from '../../feed/publisher';
import {
  FeedTreeError,
  HttpFeedTree,
  MemoryFeedTree,
  decodeUtf8,
  type FeedTreeReader,
} from '../../feed/tree';
import {
  SEED_SCHEMA,
  emptySeedMeta,
  feedIndexMetaKey,
  seedMetaKey,
  type FeedHeadManifest,
  type NotebookIndex,
  type NotebookIndexDelta,
  type SeedManifest,
  type SeedMetaRecord,
  type SeedRecordRef,
} from '../../seed/contract';
import {
  assertFeedHeadManifest,
  assertNotebookIndex,
  assertNotebookIndexDelta,
  assertNotebookIndexMeta,
  assertNotebookIndexPage,
  assertSeedManifest,
} from '../../seed/validation';
import { defineAgentTool, requireDestructiveConfirmation } from '../types';

interface FeedTreeArtifactSummary {
  schema: number;
  hasHead: boolean;
  hasDeltas: boolean;
  shardedIndexes: boolean;
}

function isTreeNotFoundError(err: unknown): boolean {
  return err instanceof FeedTreeError && err.code === 'not-found';
}

function deriveFeedIdFromUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    const segs = `${parsed.hostname}${parsed.pathname}`
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    return segs || 'custom';
  } catch {
    return 'custom';
  }
}

function mergeDeltaRecords(
  existing: readonly SeedRecordRef[],
  deltas: readonly NotebookIndexDelta[],
): SeedRecordRef[] {
  const byUuid = new Map<string, SeedRecordRef>();
  const order: string[] = [];
  for (const rec of existing) {
    if (!byUuid.has(rec.uuid)) order.push(rec.uuid);
    byUuid.set(rec.uuid, rec);
  }
  for (const delta of deltas) {
    for (const removedId of delta.remove) {
      byUuid.delete(removedId);
    }
    for (const up of delta.upsert) {
      if (!byUuid.has(up.uuid)) order.unshift(up.uuid);
      byUuid.set(up.uuid, up);
    }
  }
  const merged: SeedRecordRef[] = [];
  const seen = new Set<string>();
  for (const id of order) {
    if (seen.has(id)) continue;
    seen.add(id);
    const rec = byUuid.get(id);
    if (rec) merged.push(rec);
  }
  return merged;
}

async function inspectFeedTreeArtifacts(
  tree?: FeedTreeReader,
  reportHead?: FeedHeadManifest,
): Promise<FeedTreeArtifactSummary> {
  if (!tree && !reportHead) {
    return {
      schema: SEED_SCHEMA,
      hasHead: false,
      hasDeltas: false,
      shardedIndexes: false,
    };
  }

  let head: FeedHeadManifest | undefined = reportHead;
  if (!head && tree) {
    try {
      head = assertFeedHeadManifest(JSON.parse(decodeUtf8(await tree.read('head.json'))));
    } catch {
      head = undefined;
    }
  }

  let schema = head?.schema ?? SEED_SCHEMA;
  if (!head && tree) {
    try {
      const manifest = assertSeedManifest(JSON.parse(decodeUtf8(await tree.read('manifest.json'))));
      schema = manifest.schema;
    } catch {
      // No live manifest in tree yet
    }
  }

  const hasHead = Boolean(head);
  let hasDeltas = Boolean(
    head && Object.values(head.notebooks).some((nb) => Boolean(nb.latestDelta)),
  );
  let shardedIndexes = Boolean(
    head && Object.values(head.notebooks).some((nb) => (nb.pages ?? 0) > 0),
  );

  if (tree?.list) {
    if (!hasDeltas) {
      try {
        const deltaFiles = await tree.list('deltas');
        hasDeltas = deltaFiles.some((p) => p.endsWith('.json'));
      } catch {
        // Ignore missing deltas prefix
      }
    }
    if (!shardedIndexes) {
      try {
        const indexFiles = await tree.list('indexes');
        shardedIndexes = indexFiles.some((p) => p.endsWith('/meta.json'));
      } catch {
        // Ignore missing indexes prefix
      }
    }
  }

  return {
    schema,
    hasHead,
    hasDeltas,
    shardedIndexes,
  };
}

const feedManageInputSchema = z.strictObject({
  action: z
    .enum([
      'list',
      'status',
      'publish',
      'sync',
      'clear-cache',
      'import-bundle',
      'subscribe',
      'unsubscribe',
      'delete',
    ])
    .describe('Feed or portability operation to run.'),
  sourceId: z
    .string()
    .min(1)
    .optional()
    .describe(
      'Target Feed source ID when action is "subscribe", "unsubscribe", "delete", "sync", or "clear-cache".',
    ),
  notebookIds: z
    .array(z.string().min(1))
    .optional()
    .describe('Optional subset of Notebook IDs when action="subscribe" or "sync".'),
  url: z
    .string()
    .min(1)
    .optional()
    .describe('Feed base/manifest URL when action="subscribe" or "sync".'),
  confirmId: z
    .string()
    .optional()
    .describe('Confirmation token (must match sourceId) for non-interactive unsubscribe/delete calls.'),
  notebookSlug: z.string().optional().describe('Optional Notebook slug filter when publishing.'),
  name: z.string().optional().describe('Optional Feed display name when publishing or subscribing.'),
  description: z.string().optional().describe('Optional Feed description when publishing.'),
  promoteGlobalOverrides: z
    .boolean()
    .optional()
    .describe('Opt-in flag when publishing a Notebook to promote referenced Global Overrides from notebook/custom into the published bundle (default false).'),
  files: z
    .array(
      z.strictObject({
        path: z.string().min(1),
        content: z.string(),
      }),
    )
    .optional()
    .describe('Portable `.md` / `.jsonl` / `.csv` files when action="import-bundle".'),
});

export const wodFeedManageTool = defineAgentTool({
  name: 'wod_feed_manage',
  title: 'Manage Feeds & Portability',
  description:
    'Inspect installed Seed/Feed sources (`list`), check unpublished public Notebook changes (`status`), compile and publish public Notebooks (`publish`), run incremental metadata-full sync against a feed URL (`sync`), clear cached lazy feed note bodies (`clear-cache`), import portable Markdown + JSONL/CSV files (`import-bundle`), or subscribe/unsubscribe/delete a Feed source.',
  tier: 1,
  domain: 'feed',
  annotations: {
    title: 'Manage Feeds',
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: feedManageInputSchema,
  cliEquivalent: 'wod feed <list|status|publish|sync|clear-cache|subscribe|unsubscribe|delete> --json',
  async execute(args, ctx) {
    if (args.action === 'list') {
      const metaRows = await ctx.storage.readonly('meta').getAll();
      const subscriptions = await listFeedSubscriptionsHeadless(ctx.storage);
      const installedFeeds: Array<{
        sourceId: string;
        seedVersion?: number;
        builtAt?: string;
        importedAt?: number;
        chunkCount: number;
        subscribed?: boolean;
        offlinePolicy?: 'index-only' | 'offline-full';
        offlineNotebookIds?: string[];
        autoSync?: boolean;
      }> = [];
      for (const row of metaRows) {
        const obj = row as {
          key?: unknown;
          seedVersion?: number;
          builtAt?: string;
          importedAt?: number;
          chunks?: Record<string, unknown>;
        };
        if (typeof obj.key === 'string' && obj.key.startsWith('seed:') && obj.key !== seedMetaKey('user')) {
          const sourceId = obj.key.slice('seed:'.length);
          const sub = subscriptions[sourceId];
          installedFeeds.push({
            sourceId,
            seedVersion: obj.seedVersion,
            builtAt: obj.builtAt,
            importedAt: obj.importedAt,
            chunkCount: Object.keys(obj.chunks ?? {}).length,
            subscribed: sub?.subscribed ?? true,
            offlinePolicy: sub?.offlinePolicy ?? (sourceId === 'core' ? 'offline-full' : 'index-only'),
            offlineNotebookIds: sub?.offlineNotebookIds ?? [],
            autoSync: sub?.autoSync ?? (sourceId === 'core'),
          });
        }
      }
      return {
        action: 'list' as const,
        installedCount: installedFeeds.length,
        feeds: installedFeeds,
        subscriptions,
      };
    }

    if (args.action === 'subscribe') {
      if (!args.sourceId) {
        throw new Error('Provide `sourceId` when action="subscribe".');
      }
      const res = ctx.feedLifecycle?.subscribe
        ? await ctx.feedLifecycle.subscribe(args.sourceId, {
            notebookIds: args.notebookIds,
            url: args.url,
            name: args.name,
          })
        : await subscribeFeedSourceHeadless(ctx.storage, args.sourceId, {
            notebookIds: args.notebookIds,
            url: args.url,
            name: args.name,
          });
      await ctx.onMutated?.(['meta', 'notes']);
      return {
        action: 'subscribe' as const,
        ...res,
      };
    }

    if (args.action === 'unsubscribe') {
      if (!args.sourceId) {
        throw new Error('Provide `sourceId` when action="unsubscribe".');
      }
      if (args.sourceId === 'core') {
        throw new Error('Core feed cannot be unsubscribed.');
      }
      await requireDestructiveConfirmation(
        ctx,
        {
          action: 'wod_feed_manage:unsubscribe',
          targetId: args.sourceId,
          summary: `Unsubscribe from feed '${args.sourceId}' and purge its imported notes`,
        },
        args.confirmId,
      );
      const res = ctx.feedLifecycle?.unsubscribe
        ? await ctx.feedLifecycle.unsubscribe(args.sourceId)
        : await unsubscribeFeedSourceHeadless(ctx.storage, args.sourceId);
      await ctx.onMutated?.([
        'meta',
        'notes',
        'tags',
        'note_tags',
        'block_index',
        'block_efforts',
        'block_equipment',
        'page_notes',
        'efforts',
        'equipment',
        'property_overrides',
      ]);
      return {
        action: 'unsubscribe' as const,
        ...res,
      };
    }

    if (args.action === 'delete') {
      if (!args.sourceId) {
        throw new Error('Provide `sourceId` when action="delete".');
      }
      if (args.sourceId === 'core') {
        throw new Error('Core feed cannot be deleted.');
      }
      await requireDestructiveConfirmation(
        ctx,
        {
          action: 'wod_feed_manage:delete',
          targetId: args.sourceId,
          summary: `Delete feed source '${args.sourceId}' and purge all of its imported notes`,
        },
        args.confirmId,
      );
      const res = ctx.feedLifecycle?.delete
        ? await ctx.feedLifecycle.delete(args.sourceId)
        : await deleteFeedSourceHeadless(ctx.storage, args.sourceId);
      await ctx.onMutated?.([
        'meta',
        'notes',
        'tags',
        'note_tags',
        'block_index',
        'block_efforts',
        'block_equipment',
        'page_notes',
        'efforts',
        'equipment',
        'property_overrides',
      ]);
      return {
        action: 'delete' as const,
        ...res,
      };
    }

    if (args.action === 'status') {
      const [status, artifacts] = await Promise.all([
        checkUnpublishedFeedChanges(ctx.storage, ctx.feedTree),
        inspectFeedTreeArtifacts(ctx.feedTree),
      ]);
      return {
        action: 'status' as const,
        ...status,
        ...artifacts,
      };
    }

    if (args.action === 'publish') {
      const tree = ctx.feedTree ?? new MemoryFeedTree();
      const report = await publishFeedFromStorage(ctx.storage, tree, {
        layout: 'feed',
        notebookSlug: args.notebookSlug,
        name: args.name,
        description: args.description,
        ...(args.promoteGlobalOverrides ? { promoteGlobalOverrides: true } : {}),
      });
      const artifacts = await inspectFeedTreeArtifacts(tree, report.head);
      await ctx.onMutated?.(['meta', 'property_overrides']);
      return {
        action: 'publish' as const,
        ...artifacts,
        schema: report.manifest.schema,
        notebooks: report.notebooks,
        totalNotes: report.totalNotes,
        totalPublicSessions: report.totalPublicSessions,
        manifestVersion: report.manifest.version,
        manifestSha256: report.manifestSha256,
      };
    }

    if (args.action === 'clear-cache') {
      const filterSourceId = args.sourceId?.trim() || undefined;
      const { clearedCount, preservedPinnedCount } = await ctx.storage.transaction(
        ['notes'],
        'readwrite',
        async (tx) => {
          const notesStore = tx.readwrite('notes');
          const allNotes = (await notesStore.getAll()) as RetentionNote[];
          let cleared = 0;
          let preserved = 0;
          for (const note of allNotes) {
            const isUserOwned =
              note.seedOrigin !== 'seed' &&
              note.feedOrigin !== 'feed' &&
              !note.retention;
            if (isUserOwned || note.seedOrigin === 'user') continue;
            if (filterSourceId && note.feedSourceId !== filterSourceId) continue;

            if (note.retention === 'schedule-pinned' || note.retention === 'session-pinned') {
              preserved++;
              continue;
            }
            if (note.retention === 'cached') {
              const resetNote: RetentionNote = {
                ...note,
                retention: 'indexed',
                rawContent: '',
                blocks: {},
                sourceRevision: (note.sourceRevision ?? 0) + 1,
              };
              delete resetNote.bodyVersion;
              await notesStore.put(resetNote);
              cleared++;
            }
          }
          return { clearedCount: cleared, preservedPinnedCount: preserved };
        },
      );
      if (clearedCount > 0) {
        await ctx.onMutated?.(['notes']);
      }
      return {
        action: 'clear-cache' as const,
        clearedCount,
        preservedPinnedCount,
      };
    }

    if (args.action === 'sync') {
      const [subscriptions, registry] = await Promise.all([
        listFeedSubscriptionsHeadless(ctx.storage),
        readFeedRegistryHeadless(ctx.storage),
      ]);
      const requestedSourceId = args.sourceId?.trim() || undefined;
      const sub = requestedSourceId ? subscriptions[requestedSourceId] : undefined;
      const reg = requestedSourceId
        ? registry.customFeeds.find((f) => f.id === requestedSourceId)
        : undefined;
      const feedUrl = args.url?.trim() || sub?.url || reg?.url;
      if (!feedUrl) {
        throw new Error(
          'Provide `url` (or a `sourceId` with a configured feed URL) when action="sync".',
        );
      }
      const feedId =
        requestedSourceId ||
        registry.customFeeds.find((f) => f.url === feedUrl)?.id ||
        deriveFeedIdFromUrl(feedUrl);

      const requestedNbIds = args.notebookIds?.length
        ? args.notebookIds
        : sub?.notebookIds?.length
          ? sub.notebookIds
          : undefined;
      const requestedNbSet = requestedNbIds
        ? new Set(requestedNbIds.map((id) => toNotebookId(id)))
        : undefined;

      const tree = new HttpFeedTree(feedUrl);
      let head: FeedHeadManifest | undefined;
      let manifest: SeedManifest | undefined;
      try {
        head = assertFeedHeadManifest(await tree.readJson<unknown>('head.json'));
      } catch (err) {
        if (!isTreeNotFoundError(err)) throw err;
        manifest = assertSeedManifest(await tree.readJson<unknown>('manifest.json'));
      }

      const now = Date.now();
      let syncedNotebooks = 0;
      let indexedNotes = 0;
      const syncedSlugs: string[] = [];

      if (head) {
        const supportsDynamicDelta = Boolean(head.capabilities?.includes('dynamic-delta'));
        for (const [slug, digest] of Object.entries(head.notebooks)) {
          const canonicalNbId = toNotebookId(digest.notebookId || slug);
          if (requestedNbSet && !requestedNbSet.has(canonicalNbId)) continue;

          const idxKey = feedIndexMetaKey(feedId, canonicalNbId);
          const storedMeta = (await ctx.storage.readonly('meta').get(idxKey)) as
            | { index?: NotebookIndex }
            | undefined;
          const cached = storedMeta?.index;
          if (
            cached &&
            cached.version >= digest.version &&
            (!digest.indexSha256 || cached.sha256 === digest.indexSha256)
          ) {
            continue;
          }

          let appliedViaDelta = false;
          if (
            cached &&
            digest.deltaFloor !== undefined &&
            cached.version >= digest.deltaFloor &&
            digest.version > cached.version
          ) {
            try {
              const deltas: NotebookIndexDelta[] = [];
              if (supportsDynamicDelta) {
                deltas.push(
                  assertNotebookIndexDelta(
                    await tree.readJson<unknown>(`deltas/${slug}?since=${cached.version}`),
                  ),
                );
              } else if (cached.version + 1 === digest.version && digest.latestDelta) {
                deltas.push(
                  assertNotebookIndexDelta(await tree.readJson<unknown>(digest.latestDelta)),
                );
              } else {
                for (let v = cached.version + 1; v <= digest.version; v++) {
                  deltas.push(
                    assertNotebookIndexDelta(
                      await tree.readJson<unknown>(`deltas/${slug}/v${v}.json`),
                    ),
                  );
                }
              }

              let latestOverrides = cached.overrides;
              for (const delta of deltas) {
                const res = await ingestNotebookMetadataIndex(ctx.storage, {
                  feedId,
                  notebookId: canonicalNbId,
                  records: delta.upsert,
                  ...(delta.remove.length > 0 ? { remove: delta.remove } : {}),
                  ...(delta.overrides !== undefined ? { overrides: delta.overrides } : {}),
                  importedAt: now,
                });
                indexedNotes += res.upsertedNotes + res.updatedNotes;
                if (delta.overrides !== undefined) {
                  latestOverrides = delta.overrides;
                }
              }

              const nextIndex: NotebookIndex = {
                ...cached,
                version: digest.version,
                sha256: digest.indexSha256,
                count: digest.count,
                builtAt: digest.updatedAt ?? head.builtAt,
                records: mergeDeltaRecords(cached.records, deltas),
                ...(latestOverrides !== undefined ? { overrides: latestOverrides } : {}),
              };
              await ctx.storage.transaction(['meta'], 'readwrite', async (tx) => {
                await tx.readwrite('meta').put({
                  key: idxKey,
                  feedId,
                  notebookId: canonicalNbId,
                  index: nextIndex,
                  updatedAt: now,
                });
              });
              appliedViaDelta = true;
            } catch (deltaErr) {
              if (!isTreeNotFoundError(deltaErr)) throw deltaErr;
            }
          }

          if (!appliedViaDelta) {
            let nbIndex: NotebookIndex | undefined;
            try {
              const shardedMeta = assertNotebookIndexMeta(
                await tree.readJson<unknown>(`indexes/${slug}/meta.json`),
              );
              const sortedPages = [...shardedMeta.pages].sort((a, b) => a.page - b.page);
              const allRecords: SeedRecordRef[] = [];
              for (const pageRef of sortedPages) {
                const page = assertNotebookIndexPage(
                  await tree.readJson<unknown>(pageRef.path),
                );
                allRecords.push(...page.records);
              }
              const res = await ingestNotebookMetadataIndex(ctx.storage, {
                feedId,
                notebookId: canonicalNbId,
                records: allRecords,
                liveUuids: new Set(allRecords.map((r) => r.uuid)),
                ...(shardedMeta.overrides !== undefined
                  ? { overrides: shardedMeta.overrides }
                  : {}),
                importedAt: now,
              });
              indexedNotes += res.upsertedNotes + res.updatedNotes;
              nbIndex = {
                notebookId: `notebook.${slug}`,
                label: slug,
                indexPath: `indexes/${slug}/meta.json`,
                version: shardedMeta.version,
                commit: '',
                builtAt: shardedMeta.updatedAt ?? digest.updatedAt ?? head.builtAt,
                sha256: shardedMeta.indexSha256,
                bytes: 0,
                count: shardedMeta.count,
                records: allRecords,
                ...(shardedMeta.overrides ? { overrides: shardedMeta.overrides } : {}),
              };
            } catch (metaErr) {
              if (!isTreeNotFoundError(metaErr)) throw metaErr;
              nbIndex = assertNotebookIndex(
                await tree.readJson<unknown>(`indexes/notebooks/notebook.${slug}.json`),
              );
              const res = await ingestNotebookMetadataIndex(ctx.storage, {
                feedId,
                notebookId: canonicalNbId,
                records: nbIndex.records,
                liveUuids: new Set(nbIndex.records.map((r) => r.uuid)),
                ...(nbIndex.overrides !== undefined ? { overrides: nbIndex.overrides } : {}),
                importedAt: now,
              });
              indexedNotes += res.upsertedNotes + res.updatedNotes;
            }

            await ctx.storage.transaction(['meta'], 'readwrite', async (tx) => {
              await tx.readwrite('meta').put({
                key: idxKey,
                feedId,
                notebookId: canonicalNbId,
                index: nbIndex,
                updatedAt: now,
              });
            });
          }

          syncedNotebooks++;
          syncedSlugs.push(slug);
        }
      } else if (manifest) {
        for (const nb of manifest.notebooks ?? []) {
          const slug = notebookSlugFromId(nb.notebookId).replace(/^notebook\./, '');
          const canonicalNbId = toNotebookId(slug);
          if (requestedNbSet && !requestedNbSet.has(canonicalNbId)) continue;

          const idxKey = feedIndexMetaKey(feedId, canonicalNbId);
          const storedMeta = (await ctx.storage.readonly('meta').get(idxKey)) as
            | { index?: NotebookIndex }
            | undefined;
          const cached = storedMeta?.index;
          if (
            cached &&
            cached.version >= nb.version &&
            (!nb.sha256 || cached.sha256 === nb.sha256)
          ) {
            continue;
          }

          const nbIndex = assertNotebookIndex(await tree.readJson<unknown>(nb.indexPath));
          const res = await ingestNotebookMetadataIndex(ctx.storage, {
            feedId,
            notebookId: canonicalNbId,
            records: nbIndex.records,
            liveUuids: new Set(nbIndex.records.map((r) => r.uuid)),
            ...(nbIndex.overrides !== undefined ? { overrides: nbIndex.overrides } : {}),
            importedAt: now,
          });
          indexedNotes += res.upsertedNotes + res.updatedNotes;

          await ctx.storage.transaction(['meta'], 'readwrite', async (tx) => {
            await tx.readwrite('meta').put({
              key: idxKey,
              feedId,
              notebookId: canonicalNbId,
              index: nbIndex,
              updatedAt: now,
            });
          });

          syncedNotebooks++;
          syncedSlugs.push(slug);
        }
      }

      const feedVersion = head?.feedVersion ?? manifest?.version ?? 1;
      const builtAt = head?.builtAt ?? manifest?.builtAt ?? new Date(now).toISOString();
      const schema = head?.schema ?? manifest?.schema ?? SEED_SCHEMA;

      await ctx.storage.transaction(['meta'], 'readwrite', async (tx) => {
        const metaStore = tx.readwrite('meta');
        const cpKey = seedMetaKey(feedId);
        const existingCp = (await metaStore.get(cpKey)) as SeedMetaRecord | undefined;
        const baseCp = existingCp ?? emptySeedMeta(cpKey);
        await metaStore.put({
          ...baseCp,
          schema,
          seedVersion: feedVersion,
          builtAt,
          importedAt: now,
        } as unknown as Record<string, unknown>);
      });

      if (syncedNotebooks > 0) {
        await ctx.onMutated?.([
          'notes',
          'note_revisions',
          'block_index',
          'block_efforts',
          'block_equipment',
          'tags',
          'note_tags',
          'property_overrides',
          'meta',
        ]);
      }

      return {
        action: 'sync' as const,
        feedId,
        url: feedUrl,
        schema,
        syncedNotebooks,
        indexedNotes,
        notebooks: syncedSlugs,
      };
    }

    // import-bundle
    if (!args.files || args.files.length === 0) {
      throw new Error('Provide non-empty `files` array when action="import-bundle".');
    }
    const report = await ingestPortableFilesIntoStorage(ctx.storage, args.files, {
      defaultNotebookId: args.notebookSlug,
    });
    await ctx.onMutated?.([
      'notes',
      'block_revisions',
      'block_index',
      'tags',
      'note_tags',
      'sessions',
      'events',
    ]);
    return {
      action: 'import-bundle' as const,
      ...report,
    };
  },
});

const exportBundleInputSchema = z.strictObject({
  noteIds: z
    .array(z.string())
    .optional()
    .describe('Optional Note IDs to export (defaults to all user-owned Notes).'),
  telemetryFormat: z
    .enum(['jsonl', 'csv', 'both'])
    .optional()
    .describe('Format for companion Session/Event telemetry files (default "jsonl").'),
});

export const wodExportBundleTool = defineAgentTool({
  name: 'wod_export_bundle',
  title: 'Export Portable Markdown & Telemetry Bundle',
  description:
    'Export user Notes and attached Session telemetry directly as structured `{ path, content }` strings (Markdown + JSONL/CSV) without triggering synthetic browser file downloads.',
  tier: 0,
  domain: 'feed',
  annotations: {
    title: 'Export Portable Bundle',
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: exportBundleInputSchema,
  cliEquivalent: 'wod export note <id> -o -',
  async execute(args, ctx) {
    const files = await exportPortableFilesFromStorage(ctx.storage, {
      noteIds: args.noteIds,
      telemetryFormat: args.telemetryFormat ?? 'jsonl',
    });
    return {
      fileCount: files.length,
      files,
    };
  },
});

const resetStorageInputSchema = z.strictObject({
  confirmToken: z
    .string()
    .optional()
    .describe('For non-interactive MCP/CLI calls, pass confirmToken="WIPE_STORAGE" to confirm wiping user storage.'),
});

export const wodResetStorageTool = defineAgentTool({
  name: 'wod_reset_storage',
  title: 'Wipe Storage Data',
  description:
    'Wipe user Notes, Sessions, Events, and Notebook data from the active storage backend (Tier 2 destructive — requires explicit user confirmation).',
  tier: 2,
  domain: 'system',
  annotations: {
    title: 'Wipe Storage Data',
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: true,
    openWorldHint: false,
  },
  inputSchema: resetStorageInputSchema,
  cliEquivalent: 'wod reset --yes WIPE_STORAGE --json',
  async execute(args, ctx) {
    await requireDestructiveConfirmation(
      ctx,
      {
        action: 'wod_reset_storage',
        targetId: 'WIPE_STORAGE',
        summary: 'Wipe all user Notes, Sessions, and telemetry from WOD Wiki storage',
      },
      args.confirmToken,
    );
    await ctx.storage.wipe();
    await ctx.onMutated?.(['notes', 'sessions', 'events', 'page', 'page_notes', 'notebook_links']);
    return { wiped: true };
  },
});

export const FEED_AGENT_TOOLS = [
  wodFeedManageTool,
  wodExportBundleTool,
  wodResetStorageTool,
] as const;
