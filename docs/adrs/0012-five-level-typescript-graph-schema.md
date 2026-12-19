# ADR 0012: Five-Level TypeScript Graph Schema & Registry-Derived Index

**Status:** Superseded by [ADR 0013](./0013-linkml-seven-layer-ontology.md) (the 7-layer LinkML ontology supersedes the 5-level layer model and the sibling-repo split; the View registry, zero-dump policy, and CLI/MCP query surface carry forward)
**Date:** 2026-12-15
**Supersedes:** [ADR 0007](./0007-python-uv-ontology-validation.md), [ADR 0008](./0008-system-meta-ontology-and-slice-kinds.md)

## Context

The previous RDF/Turtle/TriG + SHACL + `sys:` 4-kind Meta-Ontology stack (`wod-wiki-ontology`) accumulated:

1. Dual RDF parsers (2,295 LOC TypeScript `system-loader.ts` plus 883 LOC Python `validate.sh` via `uv` + `rdflib` + `pyshacl`), where Stage 2 SHACL skipped live `generated/*.ttl` graphs.
2. Fragmented domain concepts (`Note` scattered across 11 `.ttl` files), unnormalized `owl:equivalentClass` aliases (`Query` vs `WQLQuery`), 168 mirrored `qa:StoryTest` clones, and a single-adapter UFO/OTTR `Global` slice.
3. Missing UI `View` modeling (`wod:Page` database records conflated with routes, zero `Workflow → Route/Tool/Code` edges, and 51 orphaned routes).
4. Over 21 MB of drifted multi-format generated dumps (`bundle-code.json`, `unified.trig`, `code-graph.ttl`, `ontology-types.ts` with 0 imports) plus a 4-step `.trig` changeset ceremony and a 4,200+ LOC dual-engine HTML viewer whose unit tests never ran the shipped inline JS.
5. No CLI or MCP graph-query surface inside `wod-wiki`.

## Decision

1. **Five-Level TypeScript Graph Schema (`Idea → Process → View → Test → Code`)**:
   - Replace Turtle, TriG, SHACL, UFO patterns, and Python/`uv` validation with one TypeScript Graph Schema & Invariant module in sibling `wod-wiki-ontology` (`src/schema/`), validating live compiled graphs in one pass.
   - Consolidate domain concepts around `GLOSSARY.md` (`graph/ideas.ts`) with one canonical ID per concept and zero helper-function leaks, and collapse mirrored QA/code tests into one `Test` level spanning Tiers 1–3.
2. **First-Class `View` Registry (`apps/playground/src/lib/viewRegistry.ts`)**:
   - Model `View` as a first-class level in `wod-wiki` binding 100% of canonical `ROUTE_PATTERNS`, owning `screenModule` paths, `TEST_IDS` prefixes, and mounted `WebMcpTool`s, enforced by unit tests.
3. **Single Registry-Derived `< 200 KB` Graph Index**:
   - Delete checked-in generated dumps from `main` across both `wod-wiki` and `wod-wiki-ontology`.
   - Derive one compact `graph-index.json` (`< 200 KB`) on demand from live registries (`GLOSSARY.md`, `docs/adrs/`, `viewRegistry.ts`, `routePatterns.ts`, `testIds.ts`, `uiToolSpecs.ts`, `manifest.ts`, `e2e/specs/**`, `package.json`), with module-level `Code` nodes only and Tier 1 tests aggregated by suite.
   - Publish only `index.html` and `graph-index.json` to an orphan `pages` branch for `pages.golos.casa`.
4. **One Deep Graph Query Engine Behind CLI & MCP Adapters**:
   - Expose multi-hop traversal, file/route impact analysis, and orphan checks via `wod graph` (`packages/tools/src/cli/graphCommands.ts`) and read-only MCP tool `wod_graph_query` (`packages/tools/src/mcp/createWodMcpServer.ts`).
5. **Git PR Diff Gate & Single-Codebase Viewer**:
   - Replace the `.trig` changeset ceremony with standard Git PR review over deterministic graph diffs (`graph:diff`) and build the optional Explorer (`index.html`) from a single bundled TypeScript codebase.

## Consequences

- Zero Python/`uv` dependency, zero RDF/SHACL boilerplate, and zero multi-megabyte generated snapshots in git.
- Agents query live 5-level impact paths directly via `wod graph --json`, `wod_graph_query` (MCP), or `query_ontology_index` in `ontologist-factory`.
