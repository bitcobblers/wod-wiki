# Ontology Changeset: `20261203T203813Z-batch4-catalog-tags-equipment-search`

- **Status**: `pending_approval`
- **Slug**: `batch4-catalog-tags-equipment-search`
- **Author**: `serge`
- **Created**: `2026-12-03T20:38:13.842Z`
- **Base Ref**: `HEAD`

## Impact Analysis

37 changed file(s) impacting ontology/app/, ontology/bridge/, ontology/code/, ontology/core/, ontology/engine/, ontology/qa/, ontology/workflow/, ontology/wql/queries.ttl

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
- `apps/playground/src/lib/routes.ts`
- `apps/playground/src/services/db/IndexedDBEffortStorage.ts`
- `apps/playground/src/services/db/IndexedDBEquipmentStorage.ts`
- `apps/playground/src/services/db/mergeCustomOverrides.test.ts`
- `apps/playground/src/services/db/mergeCustomOverrides.ts`
- `apps/playground/src/services/effortRegistry.ts`
- `apps/playground/src/services/equipmentRegistry.ts`
- `apps/playground/src/services/storage/StorageService.ts`
- `apps/playground/src/services/storage/TagTypeStorage.test.ts`
- `packages/engine/src/agent/manifest.ts`
- `packages/engine/src/exchange.ts`
- `packages/engine/src/seed/runtime.ts`
- `packages/engine/tests/agent/agentTools.test.ts`
- `packages/engine/tests/exchange.test.ts`
- `packages/engine/tests/seed/user-data-survival.test.ts`
- `packages/tools/src/cli/agentCommands.ts`
- `packages/tools/src/cli/runner.ts`
- `packages/tools/tests/mcpAndCliParity.test.ts`
- `packages/ui/test/frontmatter-preview.test.ts`
- `packages/wql/src/QueryService.ts`
- `packages/wql/src/vocabulary.ts`
- `packages/wql/src/wql.ts`
- `packages/wql/tests/aggregateFilterKeys.test.ts`
- `packages/wql/tests/language.test.ts`
- `packages/wql/tests/planes.test.ts`
- `packages/wql/tests/targetCapabilities.test.ts`

### Affected E2E Specs
- `e2e/live-app/equipment-catalog-and-backlinks.e2e.ts`
- `e2e/live-app/scoped-property-override-sheets.e2e.ts`
- `e2e/live-app/tags-management.e2e.ts`
- `e2e/specs/properties/equipment-catalog-and-backlinks.md`
- `e2e/specs/properties/scoped-property-override-sheets.md`
- `e2e/specs/properties/tags-management.md`

## Changed Files

- [M] `apps/playground/app/components/organisms/EntityPeekDrawer.tsx` (`routes`)
- [M] `apps/playground/app/hooks/usePropertyNote.ts` (`routes`)
- [M] `apps/playground/app/pages/TagsPage.test.tsx` (`routes`)
- [M] `apps/playground/app/views/stream/QueriableStreamView.test.tsx` (`routes`)
- [M] `apps/playground/public/.well-known/agent-capabilities.json` (`other`)
- [M] `apps/playground/public/llms-full.txt` (`other`)
- [M] `apps/playground/src/services/db/IndexedDBEffortStorage.ts` (`other`)
- [M] `apps/playground/src/services/db/IndexedDBEquipmentStorage.ts` (`other`)
- [M] `apps/playground/src/services/db/mergeCustomOverrides.ts` (`other`)
- [M] `apps/playground/src/services/effortRegistry.ts` (`other`)
- [M] `apps/playground/src/services/equipmentRegistry.ts` (`other`)
- [M] `apps/playground/src/services/storage/StorageService.ts` (`other`)
- [M] `apps/playground/src/services/storage/TagTypeStorage.test.ts` (`other`)
- [M] `e2e/live-app/equipment-catalog-and-backlinks.e2e.ts` (`e2e_specs`)
- [M] `e2e/live-app/scoped-property-override-sheets.e2e.ts` (`e2e_specs`)
- [M] `e2e/live-app/tags-management.e2e.ts` (`e2e_specs`)
- [M] `e2e/specs/properties/equipment-catalog-and-backlinks.md` (`e2e_specs`)
- [M] `e2e/specs/properties/scoped-property-override-sheets.md` (`e2e_specs`)
- [M] `e2e/specs/properties/tags-management.md` (`e2e_specs`)
- [M] `packages/engine/src/agent/tools/catalogTools.ts` (`webmcp_tools`)
- [M] `packages/engine/src/exchange.ts` (`engine`)
- [M] `packages/engine/src/seed/runtime.ts` (`engine`)
- [M] `packages/engine/tests/agent/agentTools.test.ts` (`other`)
- [M] `packages/engine/tests/exchange.test.ts` (`other`)
- [M] `packages/engine/tests/seed/user-data-survival.test.ts` (`other`)
- [M] `packages/tools/src/cli/agentCommands.ts` (`other`)
- [M] `packages/tools/src/cli/runner.ts` (`other`)
- [M] `packages/tools/tests/mcpAndCliParity.test.ts` (`other`)
- [M] `packages/ui/test/frontmatter-preview.test.ts` (`other`)
- [M] `packages/wql/src/QueryService.ts` (`wql`)
- [M] `packages/wql/src/vocabulary.ts` (`wql`) — +symbols: WQL_TYPED_TAG_KEYS
- [M] `packages/wql/src/wql.ts` (`wql`)
- [M] `packages/wql/tests/aggregateFilterKeys.test.ts` (`other`)
- [M] `packages/wql/tests/language.test.ts` (`other`)
- [M] `packages/wql/tests/planes.test.ts` (`other`)
- [M] `packages/wql/tests/targetCapabilities.test.ts` (`other`)
- [A] `apps/playground/src/services/db/mergeCustomOverrides.test.ts` (`other`)

## Proposed Triple Counts

- `:domain`: +1 / -0
- `:code`: +38 / -0
- `:bridge`: +7 / -0

## Approval & Apply Workflow

```bash
# 1. Review ontology/changesets/20261203T203813Z-batch4-catalog-tags-equipment-search.trig and approve:
bun run ontology:changeset approve 20261203T203813Z-batch4-catalog-tags-equipment-search

# 2. Apply approved changeset into canonical ontology/bridge:
bun run ontology:changeset apply 20261203T203813Z-batch4-catalog-tags-equipment-search
```
