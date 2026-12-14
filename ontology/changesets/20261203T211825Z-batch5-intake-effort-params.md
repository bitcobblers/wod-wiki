# Ontology Changeset: `20261203T211825Z-batch5-intake-effort-params`

- **Status**: `pending_approval`
- **Slug**: `batch5-intake-effort-params`
- **Author**: `serge`
- **Created**: `2026-12-03T21:18:25.889Z`
- **Base Ref**: `HEAD`

## Impact Analysis

16 changed file(s) impacting ontology/app/, ontology/bridge/, ontology/code/, ontology/qa/, ontology/workflow/

### Affected Ontology Modules
- `ontology/app/`
- `ontology/bridge/`
- `ontology/code/`
- `ontology/qa/`
- `ontology/workflow/`

### Affected Code Targets
- `apps/playground/src/lib/routes.ts`
- `apps/playground/src/lib/testIds.ts`
- `e2e/contracts/TestIdContract.ts`

### Affected E2E Specs
- `e2e/live-app/efforts-catalog-and-alias-lifecycle.e2e.ts`
- `e2e/live-app/markdown-and-zip-journal-intake.e2e.ts`
- `e2e/specs/journal/markdown-and-zip-journal-intake.md`
- `e2e/specs/properties/efforts-catalog-and-alias-lifecycle.md`

## Changed Files

- [M] `apps/playground/app/App.tsx` (`routes`)
- [M] `apps/playground/app/hooks/useJournalZipProcessor.ts` (`routes`)
- [M] `apps/playground/app/hooks/useZipProcessor.ts` (`routes`)
- [M] `apps/playground/app/lib/effort-routes.test.ts` (`routes`)
- [M] `apps/playground/app/pages/EffortDetailPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/JournalZipLoadPage.tsx` (`routes`)
- [M] `apps/playground/app/services/decodeZip.test.ts` (`routes`)
- [M] `apps/playground/app/services/decodeZip.ts` (`routes`)
- [M] `apps/playground/src/lib/routes.ts` (`routes`) — +symbols: EFFORT_DETAIL_TABS, EffortDetailTab, resolveEffortDetailTab
- [M] `apps/playground/src/lib/testIds.ts` (`test_ids`) — +testIds: effort-detail-resolved-panel, effort-detail-unsupported-tab-notice, journal-zip-error, journal-zip-upload
- [M] `e2e/live-app/efforts-catalog-and-alias-lifecycle.e2e.ts` (`e2e_specs`)
- [M] `e2e/live-app/markdown-and-zip-journal-intake.e2e.ts` (`e2e_specs`)
- [M] `e2e/specs/journal/markdown-and-zip-journal-intake.md` (`e2e_specs`)
- [M] `e2e/specs/properties/efforts-catalog-and-alias-lifecycle.md` (`e2e_specs`)
- [A] `apps/playground/app/pages/JournalZipLoadPage.test.tsx` (`routes`)
- [A] `apps/playground/app/pages/__tests__/EffortDetailPage.params.test.tsx` (`routes`)

## Proposed Triple Counts

- `:domain`: +0 / -0
- `:code`: +23 / -0
- `:bridge`: +4 / -0

## Approval & Apply Workflow

```bash
# 1. Review ontology/changesets/20261203T211825Z-batch5-intake-effort-params.trig and approve:
bun run ontology:changeset approve 20261203T211825Z-batch5-intake-effort-params

# 2. Apply approved changeset into canonical ontology/bridge:
bun run ontology:changeset apply 20261203T211825Z-batch5-intake-effort-params
```
