# Ontology Changeset: `20261209T225336Z-distributed-notes-v10`

- **Status**: `applied`
- **Slug**: `distributed-notes-v10`
- **Author**: `serge`
- **Created**: `2026-12-09T22:53:36.575Z`
- **Base Ref**: `d246d5d4e~1`

## Impact Analysis

71 changed file(s) impacting ontology/app/, ontology/bridge/, ontology/code/, ontology/core/, ontology/engine/, ontology/qa/, ontology/workflow/, ontology/wql/queries.ttl

### Affected Ontology Modules
- `ontology/app/`
- `ontology/bridge/`
- `ontology/code/`
- `ontology/core/`
- `ontology/engine/`
- `ontology/qa/`
- `ontology/workflow/`
- `ontology/wql/queries.ttl`

### Affected Code Targets
- `apps/playground/app/agent/uiToolSpecs.ts`
- `apps/playground/public/.well-known/agent-capabilities.json`
- `apps/playground/public/llms-full.txt`
- `apps/playground/src/components/organisms/feed/PublishFeedDialog.test.tsx`
- `apps/playground/src/components/organisms/feed/PublishFeedDialog.tsx`
- `apps/playground/src/lib/routes.ts`
- `apps/playground/src/lib/testIds.ts`
- `apps/playground/src/services/NotebookService.ts`
- `apps/playground/src/services/feed/FeedImportStorage.ts`
- `apps/playground/src/services/feed/feedCatalog.ts`
- `apps/playground/src/services/feed/feedIncrementalSync.test.ts`
- `apps/playground/src/services/feed/feedProvenance.test.ts`
- `apps/playground/src/services/feed/feedSync.test.ts`
- `apps/playground/src/services/feed/feedSync.ts`
- `apps/playground/src/services/feed/feedSync.worker.ts`
- `apps/playground/src/services/feed/feedSyncCore.ts`
- `apps/playground/src/services/feed/lazySyncQueue.test.ts`
- `apps/playground/src/services/feed/lazySyncQueue.ts`
- `apps/storybook/src/DistributedNotesLazySync.stories.tsx`
- `apps/storybook/src/SessionResultsPage.stories.tsx`
- `e2e/contracts/TestIdContract.ts`
- `packages/core/src/types/notebook.ts`
- `packages/core/src/types/storage.ts`
- `packages/core/tests/ownership-and-publication.test.ts`
- `packages/engine/src/agent/manifest.ts`
- `packages/engine/src/feed/ingestor.ts`
- `packages/engine/src/feed/lifecycle.ts`
- `packages/engine/src/feed/publisher.ts`
- `packages/engine/src/seed/contract.ts`
- `packages/engine/src/seed/runtime.ts`
- `packages/engine/src/seed/validation.ts`
- `packages/engine/tests/agent/lazyFeedAndVersionsParity.test.ts`
- `packages/engine/tests/engine-reexports.test.ts`
- `packages/engine/tests/feed/incremental-feed-and-ingestion.test.ts`
- `packages/engine/tests/seed.test.ts`
- `packages/tools/src/cli/agentCommands.ts`
- `packages/tools/src/cli/publish.ts`
- `packages/tools/src/seedbuild/compiler.ts`
- `packages/tools/src/server/app.ts`
- `packages/tools/tests/mcpAndCliParity.test.ts`
- `packages/tools/tests/seed-build.test.ts`
- `packages/tools/tests/server-feed-publish.test.ts`
- `packages/wql/src/QueryService.ts`
- `packages/wql/src/capabilities.ts`
- `packages/wql/src/grammar/wql.grammar`
- `packages/wql/src/grammar/wql.parser.terms.ts`
- `packages/wql/src/grammar/wql.parser.ts`
- `packages/wql/src/paramRef.ts`
- `packages/wql/src/serialize.ts`
- `packages/wql/src/stores.ts`
- `packages/wql/src/wql.ts`
- `packages/wql/src/wqlSuffix.ts`
- `packages/wql/tests/metadataFullSync.test.ts`

### Affected E2E Specs
- `e2e/live-app/metadata-full-lazy-sync-and-versioning.e2e.ts`
- `e2e/specs/feeds/metadata-full-lazy-sync-and-versioning.md`

## Changed Files

- [M] `apps/playground/app/pages/DataSection.tsx` (`routes`)
- [M] `apps/playground/app/pages/FeedDetailPage.test.tsx` (`routes`)
- [M] `apps/playground/app/pages/FeedDetailPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/NoteByIdPage.host.test.tsx` (`routes`)
- [M] `apps/playground/app/pages/NoteByIdPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/NotebookItemPage.host.test.tsx` (`routes`)
- [M] `apps/playground/app/pages/NotebookItemPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/SessionResultsPage.test.tsx` (`routes`)
- [M] `apps/playground/app/pages/SessionResultsPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/SettingsPage.test.tsx` (`routes`)
- [M] `apps/playground/app/pages/shared/noteContextLinks.test.ts` (`routes`)
- [M] `apps/playground/app/pages/shared/noteContextLinks.tsx` (`routes`) — +symbols: ChangedSinceRunBanner, IndexedSummaryData, IndexedSummaryMetricLine, LazyBodyCandidate, OfflineIndexedSummaryCard, loadIndexedSummaryMetadata, needsLazyBodyHydration, revisionLinks, versionedProvenanceLink
- [M] `apps/playground/app/tour/TourJumpSection.test.tsx` (`routes`)
- [M] `apps/playground/app/views/notebook-gallery/notebookGalleryModel.test.ts` (`routes`)
- [M] `apps/playground/app/views/notebook-gallery/notebookGalleryModel.ts` (`routes`) — +symbols: buildNotebookCatalog, resolveNotebookAvailabilityLabel
- [M] `apps/playground/app/views/stream/QueriableStreamView.test.tsx` (`routes`)
- [M] `apps/playground/app/views/stream/QueriableStreamView.tsx` (`routes`) — +symbols: isSubscribedIndexedNoteEntry
- [M] `apps/playground/public/.well-known/agent-capabilities.json` (`other`)
- [M] `apps/playground/public/llms-full.txt` (`other`)
- [M] `apps/playground/src/components/organisms/feed/PublishFeedDialog.test.tsx` (`other`)
- [M] `apps/playground/src/components/organisms/feed/PublishFeedDialog.tsx` (`other`)
- [M] `apps/playground/src/lib/testIds.ts` (`test_ids`) — +testIds: changed-since-run-inspect-btn, changed-since-run-latest-link, changed-since-run-pill, changed-since-run-snapshot-panel, clear-lazy-cache-btn, clear-lazy-cache-cancel-btn, clear-lazy-cache-confirm-btn, clear-lazy-cache-status, feed-notebook-availability-badge, lazy-body-pill, offline-indexed-summary, publish-feed-artifacts-summary, queue-lazy-sync-btn, retry-lazy-body-btn
- [M] `apps/playground/src/services/NotebookService.ts` (`other`)
- [M] `apps/playground/src/services/feed/FeedImportStorage.ts` (`other`) — +symbols: ingestNotebookMetadataRecords, removeFeedRecordsByUuidsInStorage
- [M] `apps/playground/src/services/feed/feedCatalog.ts` (`other`) — +symbols: OfflineIndexedOutlineContext, OfflineIndexedRecordError, isOfflineIndexedRecordError
- [A] `apps/playground/src/services/feed/feedIncrementalSync.test.ts` (`other`)
- [M] `apps/playground/src/services/feed/feedProvenance.test.ts` (`other`)
- [M] `apps/playground/src/services/feed/feedSync.test.ts` (`other`)
- [M] `apps/playground/src/services/feed/feedSync.ts` (`other`) — +symbols: hydrateLazyWorkoutViaWorker
- [M] `apps/playground/src/services/feed/feedSync.worker.ts` (`other`) — +symbols: FeedMainToWorker, FeedWorkerDeps, P0HydrateMessage, PRIORITY_LANE_ORDER, PRIORITY_RANK, PriorityLaneScheduler, RunMessage, ScheduledSyncTask, SyncPriorityLane, WorkerSourceSpec, createFeedWorkerMessageHandler, resolveSourcePriority
- [M] `apps/playground/src/services/feed/feedSyncCore.ts` (`other`) — +symbols: feedHeadMetaKey
- [A] `apps/playground/src/services/feed/lazySyncQueue.test.ts` (`other`)
- [A] `apps/playground/src/services/feed/lazySyncQueue.ts` (`other`) — +symbols: DrainLazyBodySyncQueueOptions, DrainLazyBodySyncQueueResult, EnqueueLazyBodySyncInput, LAZY_SYNC_QUEUE_META_KEY, LazyBodySyncEntry, LazySyncQueueStorageOptions, drainLazyBodySyncQueue, enqueueLazyBodySync, installOnlineLazySyncDrain, listQueuedLazyBodySyncs, removeQueuedLazyBodySync, resetLazySyncQueueForTest
- [A] `apps/storybook/src/DistributedNotesLazySync.stories.tsx` (`other`) — +symbols: ChangedSinceRunSnapshotInspection, ClearLazyBodyCacheFlow, FeedNotebookAvailabilityBadges, OfflineIndexedSummaryRecovery, OfflineIndexedSummaryStaleVersion, SubscribedLazyNoteStreamBadge
- [M] `apps/storybook/src/SessionResultsPage.stories.tsx` (`other`) — +symbols: ChangedSinceRunOnSessionResults
- [A] `e2e/live-app/metadata-full-lazy-sync-and-versioning.e2e.ts` (`e2e_specs`)
- [A] `e2e/specs/feeds/metadata-full-lazy-sync-and-versioning.md` (`e2e_specs`)
- [M] `packages/core/src/types/notebook.ts` (`domain_model`) — +symbols: HIDDEN_SYSTEM_NOTEBOOK_SLUGS, isHiddenSystemNotebook
- [M] `packages/core/src/types/storage.ts` (`domain_model`) — +symbols: NoteKind, PROPERTY_NOTE_KINDS, PropertyNoteKind, SYSTEM_CONTENT_NOTE_KINDS, SystemContentNoteKind, SystemNoteKind, USER_STREAM_NOTE_KINDS, UserStreamNoteKind, isPropertyNoteKind, isSystemNoteKind, isUserStreamNoteKind
- [M] `packages/core/tests/ownership-and-publication.test.ts` (`other`)
- [M] `packages/engine/src/agent/tools/feedTools.ts` (`webmcp_tools`)
- [M] `packages/engine/src/agent/tools/noteTools.ts` (`webmcp_tools`)
- [M] `packages/engine/src/agent/tools/notebookTools.ts` (`webmcp_tools`)
- [M] `packages/engine/src/feed/ingestor.ts` (`engine`) — +symbols: DEFAULT_METADATA_INGEST_BATCH_SIZE, IngestNotebookMetadataIndexInput, IngestNotebookMetadataIndexResult, ingestNotebookMetadataIndex
- [M] `packages/engine/src/feed/lifecycle.ts` (`engine`) — +symbols: AdvanceFeedNoteVersionInput, AdvanceFeedNoteVersionResult, RetentionNote, advanceFeedNoteRevision, advanceFeedNoteRevisionInTx, reconcileRemovedFeedNoteIdsInTx
- [M] `packages/engine/src/feed/publisher.ts` (`engine`) — +symbols: DEFAULT_INDEX_PAGE_SIZE, extractStatementSummaries, extractTagsForSeedRecord, sortSeedRecordsNewestFirst
- [M] `packages/engine/src/seed/contract.ts` (`engine`) — +symbols: FeedHeadCapability, FeedHeadManifest, FeedHeadNotebookDigest, NotebookIndexDelta, NotebookIndexMeta, NotebookIndexPage, NotebookIndexPageRef, SEED_SCHEMA, SUPPORTED_SEED_SCHEMAS, SeedMetricValue, SeedRecordVersionRef, SeedStatementSummary, isSupportedSeedSchema
- [M] `packages/engine/src/seed/runtime.ts` (`engine`)
- [M] `packages/engine/src/seed/validation.ts` (`engine`) — +symbols: assertFeedHeadManifest, assertNotebookIndexDelta, assertNotebookIndexMeta, assertNotebookIndexPage, assertSeedRecordRef
- [A] `packages/engine/tests/agent/lazyFeedAndVersionsParity.test.ts` (`other`)
- [M] `packages/engine/tests/engine-reexports.test.ts` (`other`)
- [A] `packages/engine/tests/feed/incremental-feed-and-ingestion.test.ts` (`other`)
- [M] `packages/engine/tests/seed.test.ts` (`other`)
- [M] `packages/tools/src/cli/agentCommands.ts` (`other`)
- [M] `packages/tools/src/cli/publish.ts` (`other`) — +symbols: PublishNotebookArtifacts
- [M] `packages/tools/src/seedbuild/compiler.ts` (`other`)
- [M] `packages/tools/src/server/app.ts` (`other`)
- [M] `packages/tools/tests/mcpAndCliParity.test.ts` (`other`)
- [M] `packages/tools/tests/seed-build.test.ts` (`other`)
- [M] `packages/tools/tests/server-feed-publish.test.ts` (`other`)
- [M] `packages/wql/src/QueryService.ts` (`wql`)
- [M] `packages/wql/src/capabilities.ts` (`wql`) — +symbols: supportsWqlComparisonFilter
- [M] `packages/wql/src/grammar/wql.grammar` (`wql`)
- [M] `packages/wql/src/grammar/wql.parser.terms.ts` (`wql`)
- [M] `packages/wql/src/grammar/wql.parser.ts` (`wql`)
- [M] `packages/wql/src/paramRef.ts` (`wql`)
- [M] `packages/wql/src/serialize.ts` (`wql`)
- [M] `packages/wql/src/stores.ts` (`wql`)
- [M] `packages/wql/src/wql.ts` (`wql`) — +symbols: parseComparisonThreshold
- [M] `packages/wql/src/wqlSuffix.ts` (`wql`)
- [A] `packages/wql/tests/metadataFullSync.test.ts` (`other`)

## Proposed Triple Counts

- `:domain`: +14 / -0
- `:code`: +183 / -0
- `:bridge`: +16 / -0

## Approval & Apply Workflow

```bash
# 1. Review ontology/changesets/20261209T225336Z-distributed-notes-v10.trig and approve:
bun run ontology:changeset approve 20261209T225336Z-distributed-notes-v10

# 2. Apply approved changeset into canonical ontology/bridge:
bun run ontology:changeset apply 20261209T225336Z-distributed-notes-v10
```
