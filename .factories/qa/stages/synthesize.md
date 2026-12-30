Verify QA outputs in `.factories/qa/tooling/runs/latest/` (and cross-check the specific run directory from the `execute` handoff) against the **tested source checkout** path provided in the `execute` handoff summary (`.factories/qa/tooling/worktrees/checkout-<run-id>`). Do NOT cite line numbers from the main working checkout if its HEAD differs from the tested SHA. (This stage is `readonly` — report your verdict and root causes in `advance_stage` summaries; do not modify files.)

Read and reconcile all four suites plus dogfood:
1. `readiness/smoke/result.json` and `readiness/storybook/result.json` (Chromium suites run by `wod-qa-agent`, also reflected in `final-verdict.json`).
2. `readiness/webkit/result.json` — WebKit cross-browser smoke run deterministically in Playwright Docker (NOT included in `final-verdict.json`).
3. `readiness/databases/result.json` — Testcontainers PostgreSQL + libSQL conformance (NOT included in `final-verdict.json`).
4. `final-verdict.json` `dogfood_status` and `dogfood/<domain>/worker-result.json` — domain exit codes, timeouts (`exit_code: 124`), and findings. If dogfood domains timed out or failed on LLM/auth errors, treat exploratory coverage honestly (partial/timeout coverage is not a clean `PASS` unless all 6 domains ran and were reviewed).

Classify each real product finding by severity (`critical`/`high`/`medium`/`low`) with verified `file:line#symbol` against the tested checkout, distinguishing environment/harness failures from application defects. Deduplicate findings already tracked in the open issue ledger vs. new defects.

**Verdict rule (strict):**
- Use `verdict: "PASS"` ONLY when all four `readiness/*/result.json` suites (`smoke`, `storybook`, `webkit`, `databases`) have `passed == true`, dogfood domains completed cleanly (`exit_code == 0` and `dogfood_status` not failing/partial from errors), and no unresolved blocking (`critical`/`high`) product defects were reproduced.
- Otherwise use `verdict: "FAIL"` (and explain in the summary whether failure is product defects, infra blockers, or domain timeouts).

**Next stage / gate rule:**
- `wod-qa-agent` already wrote `dogfood/briefing.md` and `readiness/rca.md` (mapped to the `latest-briefing` and `latest-rca` artifacts). Do not edit files in this readonly stage.
- If real NEW or reproduced product defects require local regression triage (NOT pure environment/harness blockers or known pre-existing low-severity retests that need no scaffold), call `serge__factory__spec__open_gate` for `triage_signoff` with `factory: "<factory id from header>"` and a concise evidence-backed summary.
  - When `open_gate` returns `allow: true`, call `serge__factory__spec__advance_stage` to `triage` with your strict verdict.
  - When `open_gate` returns `allow: false` (declined), call `serge__factory__spec__advance_stage` to `end` with your strict verdict.
  - If `open_gate` itself errors in the runtime (not a normal decline), record the tool error in your summary and advance to `end` — never enter `triage` without an explicit `allow: true` from `open_gate`.
- If zero product defects require triage, call `serge__factory__spec__advance_stage` directly with `nextStage: "end"` and your strict verdict.
