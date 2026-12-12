---
name: wod-ontology-to-code
description: 'Triggered whenever canonical ontology schemas in serge/wod-wiki-ontology change or an ontology changeset is applied. Guides agents through aligning wod-wiki TypeScript types/validators, package subpath boundaries, workflows, TEST_IDS, WebMCP tools, and packages/lang metrics with the 4-kind sys: System Meta-Ontology.'
license: MIT
---

# Ontology-to-Code Alignment (`wod-ontology-to-code`)

WOD Wiki's canonical 4-kind `sys:` ontology lives in sibling repository **`serge/wod-wiki-ontology`** (`../wod-wiki-ontology` locally, `https://git.golos.casa/serge/wod-wiki-ontology`, live Explorer `https://pages.golos.casa/serge/wod-wiki-ontology/`). QA/dogfooding vocabularies and journeys stay synchronized with **`serge/wod-wiki-qa`** (`../wod-wiki-qa`).

## When to Trigger

Load and follow this skill whenever:
- Any schema or changeset in `serge/wod-wiki-ontology` (`ontology/system/`, `patterns/`, `workflow/`, `core/`, `lang/`, `qa/`, `architecture/`, `bridge/`, `shapes/`) is modified.
- `factory/ontologist-factory` files an impact ticket into `serge/wod-wiki`.
- You are reviewing drift reported by `bun run --cwd ../wod-wiki-ontology ontology:scan`.

## 4-Kind `sys:` System Meta-Ontology Overview

`../wod-wiki-ontology/ontology/system/registry.ttl` is the single source of truth:
- **`Meta` (`:system`)**: Slice registry, `sys:NodeKind`s, `sys:GraphBridge`s, `sys:LinkContract`s.
- **`Global` (`:patterns`)**: UFO stereotypes & OTTR design patterns.
- **`Local` (`:workflow`, `:domain`, `:qa`, `:architecture`)**: Bounded slices connected by explicit `sys:GraphBridge` rules.
- **`Generated` (`:code`)**: Build-derived files, symbols, routes, `TEST_IDS`, WebMCP tools, and stories indexed from `serge/wod-wiki` via `bun run --cwd ../wod-wiki-ontology ontology:build`.

## Alignment Workflow

1. **Inspect ontology state & regenerate types / drift report from `../wod-wiki-ontology`**:
   ```bash
   bun run --cwd ../wod-wiki-ontology ontology:validate
   bun run --cwd ../wod-wiki-ontology ontology:scan -- --dev-repo "$(pwd)"
   bun run --cwd ../wod-wiki-ontology ontology:query -- --slice list
   bun run --cwd ../wod-wiki-ontology ontology:query -- --chains
   ```
   Verify `wod-wiki` parity gates locally after edits:
   - `bun run check:test-ids`
   - `bun run check:agent-parity`
   - `bun scripts/check-e2e-specs.ts`

2. **Align Domain Models & Validators (`../wod-wiki-ontology/ontology/core/`, `ontology/shapes/`)**:
   - Update TypeScript domain interfaces and runtime models in `packages/core/src/models/**` to match `:domain` (`wod:`) classes, properties, and UFO stereotypes.

3. **Align Architecture & Subpath Boundaries (`../wod-wiki-ontology/ontology/architecture/`)**:
   - Keep `packages/*/package.json` `exports` subpaths and `docs/adrs/*.md` aligned with `arch:WorkspacePackage`, `arch:SubpathBoundary`, `arch:HostSurface`, `arch:StorageAdapter`, and `arch:ArchitectureDecision`.

4. **Align Language Metrics & Dialects (`../wod-wiki-ontology/ontology/lang/`)**:
   - Update metric definitions, origins, and unit compatibility rules in `packages/lang/src/metrics/**` and `packages/lang/src/dialects/**`, and verify with `bun run test:package`.

5. **Align `TEST_IDS`, Routes, & WebMCP Tools (`../wod-wiki-ontology/ontology/code/`, `ontology/app/`)**:
   - Update `TEST_IDS` (`apps/playground/src/lib/testIds.ts`, `e2e/contracts/TestIdContract.ts`), routes (`apps/playground/src/lib/routePatterns.ts`), and WebMCP tools (`packages/engine/src/agent/manifest.ts`, `apps/playground/app/agent/uiToolSpecs.ts`).
   - Run `bun run sync:agent-manifest && bun run check:agent-parity`.

6. **Align Workflows & QA Journeys (`../wod-wiki-ontology/ontology/workflow/`, `ontology/qa/`)**:
   - Update `e2e/specs/**` and `e2e/live-app/**` when `wf:Workflow`, `qa:Journey`, or 5-beat chains change, keeping journey IDs aligned with `serge/wod-wiki-qa` (`../wod-wiki-qa/assets/domains.md`).
