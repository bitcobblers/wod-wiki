---
name: wod-ontology-to-code
description: 'Triggered when the 5-level TypeScript graph in sibling wod-wiki-ontology changes. Guides agents through aligning domain models, VIEW_REGISTRY, ROUTE_PATTERNS, TEST_IDS, WebMCP tools, package boundaries, and Tier 1-3 tests.'
license: MIT
---

# Graph-to-Code Alignment (`wod-ontology-to-code`)

## When to Trigger

Load and follow this skill whenever:
- Any curated graph file (`graph/ideas.ts`, `graph/processes.ts`, `graph/views.ts`) or schema rule in sibling `../wod-wiki-ontology` is modified.
- You are reviewing an impact report from `wod graph impact` or `ontologist-factory`.

## Five-Level Spine (`Idea → Process → View → Test → Code`)

See [ADR 0012](../../docs/adrs/0012-five-level-typescript-graph-schema.md):
1. **`idea`**: `GLOSSARY.md` domain concepts and `docs/adrs/*.md` architectural decisions.
2. **`process`**: End-to-end user/agent workflows and actors.
3. **`view`**: First-class UI screens binding `ROUTE_PATTERNS`, `VIEW_REGISTRY` (`apps/playground/src/lib/viewRegistry.ts`), `TEST_IDS`, and WebMCP tools.
4. **`test`**: Unified Tiers 1–3 (`packages/*/tests`, `*.stories.tsx`, `e2e/specs/**`).
5. **`code`**: Workspace packages, subpath boundaries (`package.json` `exports`), and owning modules.

## Alignment Workflow

1. **Query the graph & validate parity**:
   ```bash
   bun run wod -- graph stats --json
   bun run wod -- graph trace idea:note --hops 4 --json
   bun run --cwd ../wod-wiki-ontology graph:validate -- --dev-repo "$(pwd)"
   ```
   Verify local parity gates:
   - `bun run check:test-ids`
   - `bun run check:agent-parity`
   - `bun scripts/check-e2e-specs.ts`

2. **Align Domain Models (`idea` → `code`)**:
   - Keep `packages/core/src/models/**`, `packages/engine/src/**`, `packages/wql/src/**`, and `packages/lang/src/metrics/**` aligned with `GLOSSARY.md` and `graph/ideas.ts`.

3. **Align `View` Registry (`view`)**:
   - Keep `apps/playground/src/lib/routePatterns.ts`, `apps/playground/src/lib/viewRegistry.ts`, `apps/playground/src/lib/testIds.ts`, `packages/engine/src/agent/manifest.ts`, and `apps/playground/app/agent/uiToolSpecs.ts` in 1:1 parity (`apps/playground/src/lib/viewRegistry.test.ts` enforces this).

4. **Align Tests (`test`)**:
   - Keep Tier 1 suites, Tier 2 Storybook stories (`*.stories.tsx`), and Tier 3 E2E Markdown specs (`e2e/specs/**`) wired to canonical views and owning code packages.
