# WOD Wiki Canonical 8-Layer LinkML Ontology

The semantic spine and Dev/QA/Delivery control plane of WOD Wiki, authored
cleanly in **modular [LinkML](https://linkml.io/) YAML** under
[`schemas/`](schemas/). See
[ADR-0013](../docs/adrs/0013-linkml-seven-layer-ontology.md),
[ADR-0014](../docs/adrs/0014-markdown-scenario-expectations-and-qa-verification-alignment.md),
and [ADR-0016](../docs/adrs/0016-ontology-code-alignment-and-delivery-layer.md).

## The 8-Layer Spine

Canonical `layerOrder` (declared as LinkML `subsets:` in the root manifest
[`schemas/wod_ontology.yaml`](schemas/wod_ontology.yaml)):

| # | Subset | Kind | Module | Contents |
|---|--------|------|--------|----------|
| 1 | `patterns` | Global | [`schemas/patterns.yaml`](schemas/patterns.yaml) | `UfoStereotypeEnum` (kind, relator, phase, role, event, perdurant, mode, quantity, information_object) + pattern mixins (`RecordVsOccurrencePattern`, `RelatorJunctionPattern`, `DerivedProjectionPattern`, `FiveBeatJourneyPattern`) |
| 2 | `workflow` | Local | [`schemas/workflow.yaml`](schemas/workflow.yaml) | `Actor`, `Workflow` (`workflow_area`, `performed_by`, `enables_workflow`, `orchestrates_class`, `uses_view`, `delivered_on_surface`, `verified_by_suite`, `governed_by_decision`) |
| 3 | `domain` | Local | [`schemas/domain/core.yaml`](schemas/domain/core.yaml), [`lang_engine.yaml`](schemas/domain/lang_engine.yaml), [`app_wql.yaml`](schemas/domain/app_wql.yaml) | Record-vs-occurrence split (`SessionRun` vs `SessionRecord`), efforts/metrics/QUDT units, `MetricShakeOutQueue`, notes/segments/pages/schedules/notebooks/overrides/feeds, `Principal`/`AccessGrant`/`ScopedStorage`, WQL queries & dashboards |
| 4 | `view` | Local | [`schemas/view.yaml`](schemas/view.yaml) | `ViewAreaEnum` + `ViewSpec` 1:1 with all 44 views in [`apps/playground/src/lib/viewRegistry.ts`](../apps/playground/src/lib/viewRegistry.ts) |
| 5 | `qa` | Local | [`schemas/qa.yaml`](schemas/qa.yaml) | 7-seam pyramid (`T0-contract` … `T3-journey`), 5-beat `BeatEnum` (`Seed→Enter→Sense→Drive→Prove`), suites/journeys/scenarios/expectations/runs/issues — `gen-pydantic` ready for `wod-wiki/qa` |
| 6 | `architecture` | Local | [`schemas/architecture_code.yaml`](schemas/architecture_code.yaml) | `WorkspacePackage`, `SubpathBoundary`, 7 `HostSurface`s, 4 `StorageAdapter`s, `ArchitectureDecision` (ADRs 0001–0016), `LinkContract`s |
| 7 | `code` | Generated | [`schemas/architecture_code.yaml`](schemas/architecture_code.yaml) | SCIP-style `CodeFile`, `CodeSymbol`, `CodeRoute`, `TestIdPrefix`, `WebMcpTool`, `CodeStory` — build-derived, never committed |
| 8 | `delivery` | Local | [`schemas/delivery.yaml`](schemas/delivery.yaml) | `CiWorkflow`, `CiJob`, `QualityGate`, `BuildArtifact`, `DeploymentTarget`, `PromotionGate`, `AgentSkill`, `SchemaMigration` — drives local gates, CI, skills, and promotion |

Cross-layer edges are declared as slots with curated instance data in
[`data/`](data/), and the compiled wire format is defined in
[`schemas/graph_index.yaml`](schemas/graph_index.yaml) (`schemaVersion: 3.0`,
`layers`, `bridges` with `forward_label`/`inverse_label`, `link_contracts`
with `allow_historical_missing_target`, `nodes`, `edges`, `stats`).

## Directory Layout

```text
ontology/
  schemas/                  Modular LinkML YAML (all hand-authored)
    wod_ontology.yaml       Root manifest: 7-layer subsets + imports
    patterns.yaml           UFO stereotypes & pattern mixins (layer 1)
    workflow.yaml           Actors & workflows (layer 2)
    domain/                 Unified domain model (layer 3)
      core.yaml             Sessions, events, typed fields
      lang_engine.yaml      Efforts, metrics/QUDT, statements, runtime verbs
      app_wql.yaml          Notes, pages, taxonomy, library, WQL
    view.yaml               ViewSpec registry mirror (layer 4)
    qa.yaml                 7-seam QA pyramid & 5-beat journeys (layer 5)
    architecture_code.yaml  Packages/surfaces/adapters/ADRs + code entities (layers 6-7)
    delivery.yaml           CI workflows/jobs, quality gates, artifacts, targets, skills, migrations (layer 8)
    graph_index.yaml        Compiled GraphIndex wire schema (v3.0)
  data/                     Curated instances (validated)
    architecture.yaml       7 host surfaces, 4 storage adapters, packages/apps, ADRs 0001-0016
    workflows.yaml          Canonical actors & workflows across all areas
    view_bindings.yaml      Domain bindings for all 44 canonical VIEW_REGISTRY views
    delivery.yaml           CI jobs, quality gates, build artifacts, deploy targets, promotion gates, skills, migrations
  examples/
    valid/                  MUST pass linkml-validate
    invalid/                MUST FAIL linkml-validate (constraint proof)
  validate.sh               Three-stage validation gate (uv + linkml)
```

## Validate

```bash
bash ontology/validate.sh
```

Uses `uv run --with linkml` (ephemeral env, no committed venv):

1. **Generator gate** — `gen-json-schema`, `gen-typescript`, `gen-pydantic`,
   `gen-erdiagram` all compile from the manifest into a `mktemp -d` scratch
   dir cleaned up on exit. **Generated artifacts are never committed.**
2. **Positive gate** — `linkml-validate` on `ontology/data/*.yaml` and
   `ontology/examples/valid/*.yaml` (assert exit 0).
3. **Negative gate** — `linkml-validate` on `ontology/examples/invalid/*.yaml`
   (assert non-zero exit, so constraints are proven active — the rescued
   `status`/`grain`/`beat`/`seam` closed enums, `journey_id` and `page_date`
   regex patterns, and 1-based index minimums must reject bad data).

## Consumers

- **`wod-wiki/ontology` (docs site)** — compiles/publishes `/` and `/docs/`
  via `gen-doc`, `/diagrams/` via `gen-erdiagram`, both rendered from
  [`schemas/`](schemas/). Every Domain Class and Enum carries `annotations:`
  (`ufo_stereotype`, `implemented_by`, `governed_by_adrs`, `glossary_term`)
  so the published site renders each as a walkable node in the `:domain`
  layer.
- **`wod-wiki/qa`** — consumes [`schemas/qa.yaml`](schemas/qa.yaml) via
  `gen-pydantic` (`uv run --with linkml gen-pydantic ontology/schemas/qa.yaml`);
  the Pydantic models align 1:1 with the QA repo's `VerificationSuite`,
  `Journey`, `QaStep`, `QaRun`, `QaIssue`, `FindingRecord`,
  `DogfoodMissionPlan`, `TestPlan`, `WorkerResult`.
- **`wod graph` CLI / `wod_graph_query` MCP** — `packages/tools` compiles the
  7-layer `GraphIndex` on demand from [`schemas/`](schemas/),
  [`data/`](data/), and [`viewRegistry.ts`](../apps/playground/src/lib/viewRegistry.ts)
  when no cached `graph-index.json` exists (see
  [`packages/tools/src/graph/graphQuery.ts`](../packages/tools/src/graph/graphQuery.ts)).

## Design Rules (Rescued Taxonomy Resolutions)

1. **Schema (meaning) and curated data (instances) are separate layers.**
2. **Zero generated dumps in git.** The `code` layer is `Generated` — compiled
   on demand; the only committed YAML is hand-authored.
3. **UFO stereotypes & Record-vs-Occurrence split.** Every class carries a
   `ufo_stereotype` annotation. Archival records (`SessionRecord`,
   `EventRecord`, `NoteRevision`) are `«informationObject»`s distinct from
   perdurant `«event»` occurrences (`SessionRun`, `WorkoutEvent`).
4. **QUDT units.** `unit:NUM` is the canonical count unit; elapsed accepts
   `unit:SEC` (display) and `unit:MilliSEC` (storage precision).
5. **Block content hash (`wblk-` vs `bc-`).** `BlockContentHash` is a
   content-hash join that must normalize before cross-path joins — never an
   occurrence identity.
6. **NoteKind (#1026).** Closed presentation-only enum; `note` is the
   presentation-only default. Never permission, placement, or provenance.
7. **Collection membership (#1031).** Disjoint `StaticCollection` (corpus
   directory + `has_collection_item`) vs `QueryCollectionPage`
   (`backed_by_query`).
8. **Field source prefix (`result:` → `session:`).** `session:` canonical;
   `result:` retained as legacy alias in `FieldSourceRecord.source_record_id`.
9. **Historical provenance (`allow_historical_missing_target`).** `root_cause`
   and spec-file links tolerate deleted code targets as non-fatal drift,
   rendered as unresolved ghost nodes.
