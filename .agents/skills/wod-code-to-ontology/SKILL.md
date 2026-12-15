---
name: wod-code-to-ontology
description: 'Triggered whenever code changes affect GLOSSARY.md concepts, ADRs, VIEW_REGISTRY, ROUTE_PATTERNS, TEST_IDS, WebMCP tools, package boundaries, or E2E specs. Guides impact lookup via wod graph / wod_graph_query and git PR diff validation in sibling wod-wiki-ontology.'
license: MIT
---

# Code-to-Graph Alignment & PR Diff Gate (`wod-code-to-ontology`)

## When to Trigger

Load and follow this skill whenever you modify:
- `GLOSSARY.md`, `docs/adrs/**`, or core models (`packages/core/src/models/**`, `packages/engine/src/**`, `packages/wql/src/**`, `packages/lang/src/metrics/**`) -> `idea` / `code`
- `apps/playground/src/lib/routePatterns.ts`, `apps/playground/src/lib/viewRegistry.ts`, `apps/playground/src/lib/testIds.ts`, `apps/playground/app/agent/uiToolSpecs.ts`, or `packages/engine/src/agent/manifest.ts` -> `view`
- `e2e/specs/**`, `*.stories.tsx`, or test suites -> `test`
- `packages/*/package.json` exports or `apps/*/package.json` -> `code`

## Query Impact First

Use the CLI adapter or MCP `wod_graph_query` tool before editing or scoping tests:

```bash
bun run wod -- graph impact <changed-file-or-route-or-node-id> --json
bun run wod -- graph trace <nodeId> --hops 4 --json
bun run wod -- graph orphans --json
```

## Updating & Validating the Graph (`../wod-wiki-ontology`)

1. If adding/renaming a `GLOSSARY.md` concept, workflow, or view-to-idea mapping, update `graph/ideas.ts`, `graph/processes.ts`, or `graph/views.ts` in `../wod-wiki-ontology`.
2. Route, `TEST_IDS`, WebMCP tool, ADR, package export, story, and E2E spec updates are derived automatically from live `wod-wiki` registries (`viewRegistry.ts`, `routePatterns.ts`, `e2e/specs/**`, `package.json`) — no manual `.ttl` or `.trig` edits required.
3. Validate and inspect the deterministic diff against `main` via standard Git PR review:
   ```bash
   bun run --cwd ../wod-wiki-ontology graph:validate -- --dev-repo "$(pwd)"
   bun run --cwd ../wod-wiki-ontology graph:diff -- --dev-repo "$(pwd)"
   bun run --cwd ../wod-wiki-ontology test
   ```
4. Never commit generated dumps (`graph-index.json`, `index.html`) to `main`; CI publishes `index.html` + `< 200 KB` `graph-index.json` to the orphan `pages` branch.
