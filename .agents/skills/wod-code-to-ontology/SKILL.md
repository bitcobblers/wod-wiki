---
name: wod-code-to-ontology
description: 'Triggered whenever code changes affect domain models, metrics, package exports/ADRs, workflows, TEST_IDS, WebMCP tools, routes, or E2E specs. Guides agents to sync and propose gated ontology changesets in sibling repo serge/wod-wiki-ontology (../wod-wiki-ontology), respect the 4-kind sys: Meta-Ontology boundaries, and coordinate with serge/wod-wiki-qa.'
license: MIT
---

# Code-to-Ontology Gated Changeset (`wod-code-to-ontology`)

WOD Wiki's canonical ontology now lives in standalone sibling repository **`serge/wod-wiki-ontology`** (`https://git.golos.casa/serge/wod-wiki-ontology`, local sibling checkout `../wod-wiki-ontology`, live Explorer at `https://pages.golos.casa/serge/wod-wiki-ontology/`), owned by `factory/ontologist-factory`.

## When to Trigger

Load and follow this skill whenever you modify code in:
- Domain models (`packages/core/src/models/**`, `packages/engine/src/**`, `packages/wql/src/**`) -> `:domain`
- Language metrics & dialects (`packages/lang/src/metrics/**`) -> `:domain`
- Package boundaries, exports, & ADRs (`packages/*/package.json`, `apps/*/package.json`, `docs/adrs/**`) -> `:architecture`
- Product workflows & user journeys (`e2e/specs/**`, `e2e/live-app/**`) -> `:workflow` & `:qa` (also coordinate with `serge/wod-wiki-qa`)
- `TEST_IDS` (`apps/playground/src/lib/testIds.ts`, `e2e/contracts/TestIdContract.ts`) -> `:code` (generated)
- WebMCP / MCP tools (`packages/engine/src/agent/manifest.ts`, `apps/playground/app/agent/uiToolSpecs.ts`) -> `:code` (generated)
- Routes (`apps/playground/src/lib/routePatterns.ts`, `apps/playground/app/**`) -> `:code` (generated)

## 4-Kind `sys:` System Meta-Ontology Rules

In `../wod-wiki-ontology/ontology/system/registry.ttl`, four behavioral `sys:OntologyKind`s govern changes:
1. **`Meta` (`:system`)**: Declares registered Sub-Ontologies, `sys:NodeKind`s, `sys:GraphBridge`s, and `sys:LinkContract`s.
2. **`Global` (`:patterns`)**: Cross-cutting UFO/OTTR stereotypes globally referenceable outbound from any slice.
3. **`Local` (`:workflow`, `:domain`, `:qa`, `:architecture`)**: Bounded-context slices. Any cross-graph edge between two `Local` slices MUST match an explicit `sys:GraphBridge`.
4. **`Generated` (`:code`)**: Build-derived artifact graph (`ontology/generated/code-graph.ttl`). Targetable exclusively via `sys:LinkContract` properties (`code:linksToFile`, `code:linksToSymbol`, `code:linksToRoute`, `code:linksToTestId`, `code:linksToTool`, `code:linksToStory`) or `rdfs:subPropertyOf*` specializations.

### Golden Rules
- **Never mutate canonical ontology silently**: Always propose and approve changes in `serge/wod-wiki-ontology` via `../wod-wiki-ontology/scripts/ontology/changeset.ts` (or open an issue in `serge/wod-wiki-ontology` so `factory/ontologist-factory` curates it).
- **Never commit `:code` clones into `ontology/bridge/`**: `code:File`, `code:Symbol`, `code:TestId`, `code:Route`, `code:WebMcpTool`, and `code:Story` belong strictly to `ontology/generated/code-graph.ttl` rebuilt via `bun run --cwd ../wod-wiki-ontology ontology:build`.

## Workflow (in sibling `../wod-wiki-ontology`)

1. **Scan for Drift & Propose a Changeset (`propose`)**:
   ```bash
   bun run --cwd ../wod-wiki-ontology ontology:scan -- --dev-repo "$(pwd)"
   bun run --cwd ../wod-wiki-ontology ontology:changeset propose --dev-repo "$(pwd)" --base main --slug <short-name>
   ```
   This inspects the `wod-wiki` git diff and writes `ontology/changesets/<timestamp>-<slug>.{trig,md}` inside `../wod-wiki-ontology/`.

2. **Review the Proposed `.trig` & Impact Report**:
   - Confirm new symbols map to the right slice (`:domain`, `:architecture`, `:workflow`, `:qa`, or `:bridge`), and check whether any `Local <-> Local` predicate needs a `sys:GraphBridge`.
   - List pending changesets with:
     ```bash
     bun run --cwd ../wod-wiki-ontology ontology:changeset list --status pending_approval
     ```

3. **Approve & Apply in `../wod-wiki-ontology`**:
   ```bash
   bun run --cwd ../wod-wiki-ontology ontology:changeset approve <id> --by <reviewer>
   bun run --cwd ../wod-wiki-ontology ontology:changeset apply <id> --skip-sync
   bun run --cwd ../wod-wiki-ontology ontology:build -- --dev-repo "$(pwd)"
   bun run --cwd ../wod-wiki-ontology ontology:validate -- --require-generated
   bun run --cwd ../wod-wiki-ontology ontology:viewer
   ```

4. **Escalate via Gitea Issue (Remote / Automated)**:
   If working without a local `../wod-wiki-ontology` checkout, open an issue on `https://git.golos.casa/serge/wod-wiki-ontology` describing the `wod-wiki` commit/PR so `factory/ontologist-factory` scans both `serge/wod-wiki` and `serge/wod-wiki-qa` and opens a curated ontology PR.
