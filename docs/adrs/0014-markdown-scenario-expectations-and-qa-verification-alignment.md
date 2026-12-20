# ADR 0014: Markdown Scenario Expectations & QA Verification Alignment

**Status:** Accepted
**Date:** 2026-12-20
**Extends:** [ADR 0013](./0013-linkml-seven-layer-ontology.md)
(with respect to the `qa` layer; the 7-layer spine, zero-dump policy, and the
`bash ontology/validate.sh` gate carry forward unchanged)

## Context

`e2e/specs/<domain>/<journey>.md` already captures rich business scenarios and
`- expect:` outcome bullets in Markdown, but the 7-layer ontology compiler only
indexes the H1 journey ID and the 4 frontmatter keys (`domain`, `specFile`,
`priority`, `routes`). Three seams stay broken:

1. **Scenarios are invisible.** `### Scenario N: <title>` bodies compile to
   nothing; `verifies_class` stays unpopulated on every Journey node.
2. **JUnit cannot join.** Playwright JUnit XML testcase names have no
   deterministic key back to the individual Markdown expectations they prove,
   so `wod-wiki/qa` rollups cannot attribute a failure to a software
   expectation.
3. **Dogfood findings cannot join.** `findings.jsonl` observations have no
   scenario-grain anchor.

## Decision

1. **Keep `e2e/specs/<domain>/<journey>.md` as the single Markdown authoring
   language for QA expectations.** No parallel YAML/JSON expectation store.
2. **Extend frontmatter with optional ontology-alignment fields**: `workflows`
   (alias `processes`), `concepts` (alias `ideas`), `adrs`, `webMcpTools`, and
   `oracle` (`playwright | dogfood | both`). All list fields use bracketed
   YAML array syntax and are validated by
   [`scripts/check-e2e-specs.ts`](../../scripts/check-e2e-specs.ts).
3. **Introduce stable Scenario IDs** `### <JOURNEY>.<NN> — <Title>` (e.g.
   `### JRN-02.01 — ...`) as first-class `QaScenario` nodes (`kind:
   'tier3-scenario'`, ID `test:scenario:<JOURNEY>.<NN>`) linked via
   `has_scenario` from `test:journey:<JOURNEY>`. An optional scenario metadata
   blockquote line carries beat/views/concepts:
   `> beat: Prove · views: [/day/:date] · concepts: [idea:storage-adapter]`.
4. **Support optional typed expectation tags** `- expect [<category>]: <text>`
   where `<category>` ∈ `{functional, persistence, ui, latency, a11y, parity,
   console}`. Omitting `[<category>]` defaults to `functional` for incremental
   adoption — all 25 existing specs keep validating unchanged.
5. **Use `[<JOURNEY>.<NN>]` prefixes in Playwright `test('[JRN-02.01] ...')`
   titles** as the deterministic join key between Markdown expectations,
   Playwright JUnit XML, dogfood `findings.jsonl`, and the 7-layer
   `graph-index.json`. The spec-lint gate enforces the join bidirectionally:
   every canonical Markdown scenario ID must appear in a `test(...)` title of
   its paired `specFile`, and every `[<JOURNEY>.<NN>]` token in a `specFile`
   must exist as a Markdown scenario heading.
6. **Extend [`ontology/schemas/qa.yaml`](../../ontology/schemas/qa.yaml)** with
   `ExpectationCategoryEnum`, `OracleKindEnum`, `QaExpectation`, and
   `QaScenario` (plus `Journey.oracle`, `Journey.verifies_workflow`,
   `Journey.verifies_class`, `Journey.governed_by_adrs`,
   `Journey.has_scenario`), proven by positive/negative fixtures under
   `bash ontology/validate.sh`.

```yaml
# Level-1 excerpt (ADR-0014 canonical form)
---
domain: journal
specFile: e2e/live-app/daily-note-authoring-and-persistence.e2e.ts
routes: [/journal, /day/:date]
personas: [Athlete]
viewports: [desktop]
priority: P0-gate
workflows: [process:daily-note-authoring]   # alias: processes
concepts: [idea:note, idea:storage-adapter] # alias: ideas
adrs: ['0006', '0010']
oracle: both                                # playwright | dogfood | both
---

# JRN-02 — Daily note authoring and persistence

### JRN-02.01 — An unseeded date renders an empty state
> beat: Prove · views: [/day/:date] · concepts: [idea:note]

Given an athlete with an unseeded date:
1. Athlete opens '/day/2099-07-04'.
- expect [ui]: no auto-seeded editor mounts.
- expect [console]: the browser console stays clean.
```

## Consequences

- 1:1 linted parity between Markdown expectations and Playwright cases —
  the spec-lint gate fails on any drift in either direction.
- JUnit rollups become automatic: `[<JOURNEY>.<NN>]` joins JUnit XML to
  `QaScenario` → `QaExpectation` → Workflow/View/Domain health in
  `wod-wiki/qa` and `wod-wiki/ontology` dashboards.
- Legacy specs migrate incrementally: untyped `- expect:` and
  `### Scenario N:` headings remain valid indefinitely; typed tags and
  canonical IDs light up ontology edges per spec as they land.
- `verifies_class`/`verifies_workflow` become populated graph edges compiled
  from frontmatter, closing the qa→workflow/domain seam the compiler skipped.
