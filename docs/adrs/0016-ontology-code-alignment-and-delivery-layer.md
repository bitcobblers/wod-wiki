# ADR 0016: Unified 8-Layer Ontology Alignment, Zero-Dangling Graph Compiler & Delivery Control Plane

**Status:** Accepted
**Date:** 2026-12-21
**Extends:** [ADR 0013](./0013-linkml-seven-layer-ontology.md), [ADR 0014](./0014-markdown-scenario-expectations-and-qa-verification-alignment.md), [ADR 0015](./0015-principals-access-grants-and-scoped-storage.md)

## Context

An end-to-end audit of both the published ontology portal (`https://pages.golos.casa/wod-wiki/ontology/index.html`, `schemaVersion: 3.0`, 749 nodes / 2,014 edges) and the local in-repo ontology (`ontology/`, `packages/tools/src/graph/graphQuery.ts`) revealed three systemic failure modes blocking the ontology from acting as an active driver of Development, QA, and Delivery:

1. **Repeating & Colliding Elements**:
   - `ArchitectureData`, `WorkflowData`, and `ViewData` were declared twice in the unified `wod_ontology.yaml` import tree (once typed in their owning schemas, once untyped in `graph_index.yaml`), and `AppDataset` duplicated `note_segments` and `segments`.
   - The published graph emitted 8 canonical nouns twice in `L3 DOMAIN` (`domain:*` vs legacy `idea:*`: `Note`, `Notebook`, `Feed`, `Tag`, `Effort`, `Equipment`, `Metric`, `Principal`), two near-identical AI actors in `L2 WORKFLOW` (`actor:co-driver-agent` and `actor:co-driving-agent`), and leaked serialization envelopes (`CoreDataset`, `LangDataset`, `AppDataset`) as domain classes.
2. **Missing & Broken Code Connections**:
   - In the live published graph, 29 nodes floated at degree 0 — including **all 7 `qa-seam` nodes**, **all 13 `domain-enum` nodes**, **3 of 7 `HostSurface`s** (`cast-receiver`, `storybook-workbench`, `browser-webmcp`), and **3 ADRs** (`0007`, `0013`, `0014`) — while `consumes_boundary` had 0 edges and `deliveredOn` had only 2.
   - `ontology/data/architecture.yaml` still wired `hono-api` to non-existent `engine-server` (`@bitcobblers/wod-wiki-engine/server` moved to `@bitcobblers/wod-wiki-tools/server`), omitted `apps/*`, `depends_on_package`, and 9 of 15 ADRs, and duplicated `view:ViewSpec` ownership across `packages/ui` and `packages/workspace`.
   - `ontology/data/view_bindings.yaml` covered only 23 of 44 `VIEW_REGISTRY` views with 10 drifted route patterns, and `ontology/schemas/domain/` omitted 15+ canonical `GLOSSARY.md` / ADR-0009 / ADR-0015 domain models (`ScheduleItem`, `NotebookLink`, `ScopedPropertyOverride`, `ActorContext`, `AccessPolicy`, `ScopedStorage`, `MetricShakeOutQueue`, `SessionClockProjection`, etc.).
   - The local fallback compiler in `packages/tools/src/graph/graphQuery.ts` produced **84 / 117 dangling edges (71.8%)**, **198 / 223 isolated nodes (88.8%)**, and **0 `code` nodes** due to `view:view:*` double-prefixing, `domain:*` vs `app:/core:/lang:*` CURIE mismatches, and unparsed `view_bindings.yaml`/`e2e/specs/**`/`package.json` registries.
3. **Missing Dev, QA & Delivery Control Plane**:
   - The 7-layer spine (`patterns → workflow → domain → view → qa → architecture → code`) stopped at static source files and could not answer *"which quality gates, skills, DB migrations, CI jobs, dogfood suites, and deployment targets does this diff require?"*

## Decision

1. **Deduplicate & Enforce Single Canonical Identity**:
   - Remove duplicate container classes from `ontology/schemas/graph_index.yaml` and duplicate `segments` slot from `AppDataset`; exclude `tree_root` serialization containers (`*Dataset`, `*Data`) from compiled graph nodes.
   - Canonicalize entity IDs across both `wod graph` and `@bitcobblers/ontokit` so every domain class (`domain:<Class>`), actor (`workflow:actor:<id>`), view (`view:<routeKey>` — never `view:view:<routeKey>`), package (`arch:package:<dir>`), subpath (`code:subpath:<pkg>/<subpath>`), QA seam (`qa:seam:<seam>`), and journey (`qa:journey:<ID>`) has exactly one node ID.
   - Require **zero dangling edges** in the compiled graph (`packages/tools/tests/graphQuery.test.ts` asserts `danglingEdges === 0`).

2. **Add Layer 8 (`delivery`) — Dev, QA & Delivery Control Plane**:
   - Introduce modular LinkML schema [`ontology/schemas/delivery.yaml`](../../ontology/schemas/delivery.yaml) and curated manifest [`ontology/data/delivery.yaml`](../../ontology/data/delivery.yaml) as Layer 8 of `wod_ontology.yaml` (`patterns → workflow → domain → view → qa → architecture → code → delivery`), validated by positive and negative fixtures in `ontology/validate.sh`.
   - Model 8 operational node classes:
     - `CiWorkflow` & `CiJob` (`.github/workflows/*` DAGs, `depends_on_job`, `executes_gate`, `runs_seam`, `produces_artifact`, `deploys_to`)
     - `QualityGate` (`scripts/check-*.ts`, `lint`, `typecheck`, `ontology/validate.sh`, `blocking_mode`, `enforces_seam`, `guards_package`)
     - `BuildArtifact` (`packages-dist`, `cli-web-assets`, `playground-spa-dist`, `cast-receiver-dist`, `storybook-static`, `seed-corpus-bundle`, `ontology-portal-bundle`)
     - `DeploymentTarget` (`wod.wiki`, npm registry, S3 previews, `serge/wod-wiki-qa`, `pages.golos.casa`, local `wod server`, Laboratory Cast TV)
     - `PromotionGate` (`pr-to-gitea-qa`, `gitea-qa-to-prod`)
     - `AgentSkill` (`skills/*/SKILL.md` triggered by ontology layer and enforced by gates)
     - `SchemaMigration` (`DB_VERSION` V17, V35, V37 linking domain classes to `T1b-storage` conformance and governing ADRs)
   - Keep `schemaVersion: '3.0'` and all legacy ADR-0012 (`idea`, `process`, `test`) and ADR-0013 7-layer callers 100% backward compatible.

3. **Close Code-to-Ontology Gaps & Upgrade `graphQuery.ts`**:
   - Add missing `GLOSSARY.md` / ADR-0009 / ADR-0015 domain models to `ontology/schemas/domain/*.yaml`.
   - Sync 100% of `VIEW_REGISTRY` (44 views) into `ontology/data/view_bindings.yaml`, all 8 `packages/*` + 3 `apps/*` + 16 ADRs into `ontology/data/architecture.yaml`, and all 26 E2E journeys into `ontology/data/workflows.yaml`.
   - Upgrade `buildGraphIndexFromSources()` in `packages/tools/src/graph/graphQuery.ts` to derive live edges across `ontology/schemas/**`, `ontology/data/**`, `VIEW_REGISTRY`/`ROUTE_PATTERNS`, `packages/*/package.json` + `apps/*/package.json` (real `exports` & workspace deps), and `e2e/specs/**/*.md` (journeys + ADR-0014 scenarios), plus wire `domain-enum → domain-class` and `qa-seam` bridges so `wod graph impact <path>` returns impacted views, tests, quality gates, agent skills, and deployment targets directly from a clean checkout.

4. **Explorer Portal UX Alignment (`@bitcobblers/ontokit` / `pages.golos.casa/wod-wiki/ontology/`)**:
   - Downstream portal updates MUST align with WOD Wiki's *Geological Field Notebook* (`DESIGN.md`: Mineral light / Arctic Frost dark, Geist Sans + JetBrains Mono, `tabular-nums`, `12px` label floor, WCAG AA `>= 4.5:1` contrast, `44×44px` mobile hit targets), default to the interactive `META` constellation rather than a 749-card OntoUML dump, fix selection reset / `#g=v2` hash persistence / mobile bottom-sheet inspector, strip Markdown fences before Mermaid rendering in `/diagrams/`, render inline links in `/docs/`, and resolve `403 Forbidden` on `/artifacts/*.py` and `/artifacts/*.ts`.

## Domain models

```yaml
model: DeliveryControlPlane
source: ontology/schemas/delivery.yaml
data: ontology/data/delivery.yaml
entities:
  - CiWorkflow
  - CiJob
  - QualityGate
  - BuildArtifact
  - DeploymentTarget
  - PromotionGate
  - AgentSkill
  - SchemaMigration
depends_on: [WorkspacePackage, HostSurface, QaSeamEnum, ArchitectureDecision]
lifecycle:
  produced_by: [ontology/data/delivery.yaml, .github/workflows/*, scripts/check-*.ts, skills/*/SKILL.md]
  consumed_by: [wod graph impact, wod_graph_query MCP, @bitcobblers/ontokit portal, CI/QA readiness gates]
```

## Consequences

- `wod graph impact <file-or-route>` works deterministically from a clean local checkout with **0 dangling edges**, surfacing impacted domain models, views, Tier 1–3 tests, `QualityGate`s, `AgentSkill`s, and `DeploymentTarget`s.
- All 7 `qa-seam`s, all `domain-enum`s, all 7 `HostSurface`s, and all 16 ADRs participate in graph traversal rather than floating as isolated orphans.
- Downstream `@bitcobblers/ontokit` portal builds consume the deduplicated LinkML schemas and curated `delivery.yaml` directly to render both architectural topology and live Dev/QA/Delivery impact paths.
