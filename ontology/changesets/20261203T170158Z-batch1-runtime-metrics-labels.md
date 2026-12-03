# Ontology Changeset: `20261203T170158Z-batch1-runtime-metrics-labels`

- **Status**: `pending_approval`
- **Slug**: `batch1-runtime-metrics-labels`
- **Author**: `serge`
- **Created**: `2026-12-03T17:01:58.317Z`
- **Base Ref**: `HEAD`

## Impact Analysis

42 changed file(s) impacting ontology/app/, ontology/code/, ontology/core/, ontology/engine/, ontology/lang/metrics.ttl, ontology/wql/queries.ttl

### Affected Ontology Modules
- `ontology/app/`
- `ontology/code/`
- `ontology/core/`
- `ontology/engine/`
- `ontology/lang/metrics.ttl`
- `ontology/wql/queries.ttl`

### Affected Code Targets
- `apps/playground/src/components/atoms/VisualStateComponents.tsx`
- `apps/playground/src/components/organisms/workout/MinimalTimerSurface.test.tsx`
- `apps/playground/src/components/organisms/workout/timerPolarityVisuals.tsx`
- `apps/playground/src/lib/routes.ts`
- `e2e/regression/ww-093.e2e.ts`
- `packages/core/src/fields/effortLabels.ts`
- `packages/core/src/index.ts`
- `packages/core/src/models/OutputStatement.ts`
- `packages/core/src/types/results.ts`
- `packages/core/src/types/storage.ts`
- `packages/engine/src/index.ts`
- `packages/engine/tests/domain/regression/ww-093.regression.test.ts`
- `packages/lang/src/analytics/calc/atoms.ts`
- `packages/lang/src/analytics/calc/engine.ts`
- `packages/lang/src/analytics/calc/seeds.ts`
- `packages/lang/src/analytics/calc/types.ts`
- `packages/lang/src/conversion/toStoredOutputStatement.ts`
- `packages/lang/src/metrics/presentation/MetricPresentationPolicy.ts`
- `packages/lang/src/metrics/presentation/index.ts`
- `packages/lang/src/metrics/presentation/labelFormatting.ts`
- `packages/lang/src/parser/semantic-classifier.ts`
- `packages/lang/src/runtime/OutputEmitter.ts`
- `packages/lang/src/runtime/actions/stack/UpdateNextPreviewAction.ts`
- `packages/lang/src/runtime/behaviors/MetricPromotionBehavior.ts`
- `packages/lang/src/runtime/compiler/JitCompiler.ts`
- `packages/lang/src/runtime/compiler/strategies/components/GenericGroupStrategy.ts`
- `packages/lang/src/runtime/compiler/strategies/components/GenericLoopStrategy.ts`
- `packages/lang/src/runtime/projection/LiveSessionTelemetry.ts`
- `packages/lang/src/runtime/projection/SessionClockProjection.ts`
- `packages/lang/tests/analytics/engine.test.ts`
- `packages/lang/tests/parser/semantic-classifier.test.ts`
- `packages/lang/tests/runtime/GenericGroupStrategy.test.ts`
- `packages/lang/tests/runtime/LiveSessionTelemetry.test.ts`
- `packages/lang/tests/runtime/SessionClockProjection.test.ts`
- `packages/ui/src/widgets/OutputStatementsTable.tsx`
- `packages/ui/src/widgets/ResultsSpreadsheetGrid.tsx`
- `packages/ui/test/resultsExperience.test.tsx`
- `packages/wql/src/QueryService.ts`
- `packages/wql/src/derivation.ts`
- `packages/wql/src/selection.ts`
- `packages/wql/tests/rowsQuery.test.ts`
- `packages/wql/tests/selection.test.ts`

## Changed Files

- [M] `apps/playground/app/lib/entryMapper.ts` (`routes`)
- [M] `apps/playground/src/components/atoms/VisualStateComponents.tsx` (`other`)
- [M] `apps/playground/src/components/organisms/workout/MinimalTimerSurface.test.tsx` (`other`)
- [M] `apps/playground/src/components/organisms/workout/timerPolarityVisuals.tsx` (`other`)
- [M] `e2e/regression/ww-093.e2e.ts` (`other`)
- [M] `packages/core/src/index.ts` (`domain_model`)
- [M] `packages/core/src/models/OutputStatement.ts` (`domain_model`)
- [M] `packages/core/src/types/results.ts` (`domain_model`)
- [M] `packages/core/src/types/storage.ts` (`domain_model`)
- [M] `packages/engine/src/index.ts` (`engine`)
- [M] `packages/engine/tests/domain/regression/ww-093.regression.test.ts` (`other`)
- [M] `packages/lang/src/analytics/calc/atoms.ts` (`lang_metrics`) — +symbols: MIN_RATE_METRIC_DURATION_MS
- [M] `packages/lang/src/analytics/calc/engine.ts` (`lang_metrics`)
- [M] `packages/lang/src/analytics/calc/seeds.ts` (`lang_metrics`)
- [M] `packages/lang/src/analytics/calc/types.ts` (`lang_metrics`)
- [M] `packages/lang/src/conversion/toStoredOutputStatement.ts` (`lang_metrics`)
- [M] `packages/lang/src/metrics/presentation/MetricPresentationPolicy.ts` (`lang_metrics`)
- [M] `packages/lang/src/metrics/presentation/index.ts` (`lang_metrics`)
- [M] `packages/lang/src/metrics/presentation/labelFormatting.ts` (`lang_metrics`)
- [M] `packages/lang/src/parser/semantic-classifier.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/OutputEmitter.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/actions/stack/UpdateNextPreviewAction.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/behaviors/MetricPromotionBehavior.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/compiler/JitCompiler.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/compiler/strategies/components/GenericGroupStrategy.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/compiler/strategies/components/GenericLoopStrategy.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/projection/LiveSessionTelemetry.ts` (`lang_metrics`)
- [M] `packages/lang/src/runtime/projection/SessionClockProjection.ts` (`lang_metrics`)
- [M] `packages/lang/tests/analytics/engine.test.ts` (`other`)
- [M] `packages/lang/tests/parser/semantic-classifier.test.ts` (`other`)
- [M] `packages/lang/tests/runtime/GenericGroupStrategy.test.ts` (`other`)
- [M] `packages/lang/tests/runtime/LiveSessionTelemetry.test.ts` (`other`)
- [M] `packages/lang/tests/runtime/SessionClockProjection.test.ts` (`other`)
- [M] `packages/ui/src/widgets/OutputStatementsTable.tsx` (`other`)
- [M] `packages/ui/src/widgets/ResultsSpreadsheetGrid.tsx` (`other`)
- [M] `packages/ui/test/resultsExperience.test.tsx` (`other`)
- [M] `packages/wql/src/QueryService.ts` (`wql`) — +symbols: isStructuralContainerSegment; -symbols: isStructuralContainerEffort
- [M] `packages/wql/src/derivation.ts` (`wql`)
- [M] `packages/wql/src/selection.ts` (`wql`) — +symbols: SelectionContext
- [M] `packages/wql/tests/rowsQuery.test.ts` (`other`)
- [M] `packages/wql/tests/selection.test.ts` (`other`)
- [A] `packages/core/src/fields/effortLabels.ts` (`domain_model`) — +symbols: STRUCTURAL_CONTAINER_BLOCK_TYPES, extractEffortLabels, formatEffortLabel, isStructuralContainerBlockType, isStructuralContainerEffort, joinEffortLabels

## Proposed Triple Counts

- `:domain`: +9 / -0
- `:code`: +51 / -1
- `:bridge`: +9 / -0

## Approval & Apply Workflow

```bash
# 1. Review ontology/changesets/20261203T170158Z-batch1-runtime-metrics-labels.trig and approve:
bun run ontology:changeset approve 20261203T170158Z-batch1-runtime-metrics-labels

# 2. Apply approved changeset into canonical ontology/bridge:
bun run ontology:changeset apply 20261203T170158Z-batch1-runtime-metrics-labels
```
