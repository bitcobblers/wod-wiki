Run `bun run graph:query -- impact <changed-path>` in `/home/serge/Projects/wod-wiki-ontology` for modified files in the MR/commit range and produce a structured impact report covering affected Ideas, Processes, Views, Playwright/Vitest Tests, and Code packages. Highlight recommended QA domains to run.

- If ontology graph updates are needed, call `serge__factory__spec__open_gate` for `curate_signoff`, then call `serge__factory__spec__advance_stage` to `"curate"` (if approved) or `"end"` (if report-only).
- If the ontology graph is already aligned (`PASS`), call `serge__factory__spec__advance_stage` with `nextStage: "end"` and `verdict: "PASS"`.
