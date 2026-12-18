# ADR 0013: Canonical 7-Layer LinkML Ontology

**Status:** Accepted
**Date:** 2026-12-18
**Supersedes:** [ADR 0012](./0012-five-level-typescript-graph-schema.md)
(with respect to the graph schema's layer model and its sibling-repo split; the
`View` registry, zero-dump policy, and CLI/MCP query surface of ADR-0012 carry
forward unchanged)

## Context

ADR-0012 replaced the collapsed RDF/Turtle/TriG + SHACL + `sys:` meta-ontology
stack with a five-level TypeScript graph schema (`Idea → Process → View →
Test → Code`) living in a sibling repository (`wod-wiki-ontology`). That move
correctly killed the dual-parser ceremony and the multi-megabyte generated
dumps, but it traded away too much:

1. **Domain models lost their home.** The rescued ontology from pre-collapse
   commit `d9c4699f0` (record-vs-occurrence split, QUDT unit bindings, closed
   enums, taxonomy resolutions from issues #1026/#1031, distributed-notes-v10
   lazy-body concepts) had no schema representation inside `wod-wiki`; the
   five-level spine carried only glossary-derived `idea` nodes.
2. **The QA pyramid lost its seams.** The 7-seam contract model
   (`T0-contract` … `T3-journey`) and the Hermes 5-beat causal chains
   (`Seed → Enter → Sense → Drive → Prove`) existed only as node-kind strings.
3. **The sibling-repo split caused drift.** `wod graph` needed `execFileSync`
   into `../wod-wiki-ontology` to rebuild an index, and the graph could not be
   rebuilt from a clean checkout.
4. **Consumers wanted typed artifacts.** `wod-wiki/qa` needs Pydantic models;
   the docs site needs per-class documentation pages and ER diagrams.
5. **No validation gate.** Constraints (regex patterns, closed enums,
   cardinalities, minimums) had no executable negative-proof fixtures.

## Decision

1. **Author the ontology as modular LinkML YAML in-repo under `ontology/`** —
   seven navigable layers declared as `subsets:` in the root manifest
   [`ontology/schemas/wod_ontology.yaml`](../../ontology/schemas/wod_ontology.yaml),
   in canonical `layerOrder`:
   `patterns` (Global) → `workflow` (Local) → `domain` (Local) → `view`
   (Local) → `qa` (Local) → `architecture` (Local) → `code` (Generated).
2. **Rescue 100% of the pre-collapse semantics** from `d9c4699f0` as LinkML
   classes/slots/enums with `annotations:` (`ufo_stereotype`,
   `implemented_by`, `governed_by_adrs`, `glossary_term`) on every Domain
   Class and Enum, including the resolved taxonomy questions (QUDT
   `unit:NUM`, `wblk-`/`bc-` `BlockContentHash` normalization, NoteKind
   #1026 presentation-only enum, Collection disjointness #1031, `session:`
   canonical field-source prefix, and the `allow_historical_missing_target`
   ghost-node contract).
3. **Keep the ADR-0012 wins**: the first-class `View` registry
   (`apps/playground/src/lib/viewRegistry.ts`) is mirrored 1:1 by
   `schemas/view.yaml`; generated dumps stay out of git; the `code` layer
   remains build-derived and targetable only through declared `LinkContract`s.
4. **One validation gate, one toolchain**: `bash ontology/validate.sh` uses
   `uv run --with linkml` to (a) exercise `gen-json-schema`, `gen-typescript`,
   `gen-pydantic`, and `gen-erdiagram` into a cleaned-up `mktemp` scratch dir,
   (b) `linkml-validate` curated `data/*.yaml` and `examples/valid/*.yaml`
   (must pass), and (c) `linkml-validate` `examples/invalid/*.yaml` (must
   fail — constraint proof).
5. **Upgrade `wod graph` to the 7-layer spine with zero breaking changes**:
   `schemaVersion: '3.0'` (`patterns, workflow, domain, view, qa,
   architecture, code`), with `schemaVersion: '2.0'` indexes and the legacy
   level aliases (`idea → domain`, `process → workflow`, `test → qa`)
   accepted indefinitely so existing callers never break; the loader falls
   back to compiling the index directly from `ontology/schemas/*.yaml`,
   `ontology/data/*.yaml`, and `viewRegistry.ts` when no cached
   `graph-index.json` is present.
6. **Cross-repo consumers compile from the same source of truth**:
   `wod-wiki/ontology` publishes `/` + `/docs/` (`gen-doc`) + `/diagrams/`
   (`gen-erdiagram`); `wod-wiki/qa` consumes `gen-pydantic
   ontology/schemas/qa.yaml`.

## Consequences

- The full rescued ontology lives in `wod-wiki` — one clone is enough to
  author, validate, and query the semantic graph; no sibling checkout.
- Constraints are executable: the invalid-example fixtures fail CI the moment
  a constraint regresses ("constraints gone soft").
- `wod graph --json`, `wod_graph_query` (MCP), skills, and agents speak the
  same 7-layer vocabulary as the docs site and the QA repo.
- Generated artifacts (`graph-index.json`, Pydantic/TS/JSON-Schema outputs)
  remain ephemeral build outputs, never committed.
