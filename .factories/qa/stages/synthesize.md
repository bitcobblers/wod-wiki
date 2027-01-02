Verify QA outputs in `.factories/qa/tooling/runs/latest/` (cross-check against the specific run directory from the `execute` handoff) against the **tested source checkout** path provided in the `execute` handoff summary (`.factories/qa/tooling/worktrees/checkout-<run-id>`). Do NOT cite line numbers from the main working checkout if its HEAD differs from the tested SHA. (This stage is `readonly` — report your verdict, verified root causes, and verified issue-action candidate subset in `advance_stage` summaries; do not modify files.)

This stage's deterministic `preStep` already ran `sync-github-issues.py --run-dir <run_dir> --dry-run --repo ${QA_GITHUB_REPO:-bitcobblers/wod-wiki}` and wrote `issue-actions.json` (planned actions with per-action `status: "planned"`). Read it at `<run_dir>/issue-actions.json`. The postStep `publish-qa-pages-final` automatically publishes the QA Dashboard (exporting the GitHub issue projection via `sync-github-issues.py --export`) when you advance — **do not run `publish-qa-deliverables.py` yourself**.

Read and reconcile all four suites plus dogfood and `issue-actions.json`:
1. `final-verdict.json` — already rewritten deterministically across all four readiness suites (`smoke`, `storybook`, `webkit`, `databases`). Cross-check `e2e_verdict`, `passed_suites`, `failing_suites`, and `promote_eligible` against the four `readiness/<suite>/result.json` files (`passed == true` for all four is required for `e2e_verdict: "passed"`).
2. `readiness/smoke/result.json`, `readiness/storybook/result.json`, `readiness/webkit/result.json`, and `readiness/databases/result.json` — inspect exit codes and failure summaries; missing `result.json` is a failure of that suite, never a skip-to-pass.
3. `final-verdict.json` `dogfood_status` and `dogfood/<domain>/worker-result.json` — domain exit codes, timeouts (`exit_code: 124`), and findings. If dogfood domains timed out or failed on LLM/auth errors, treat exploratory coverage honestly (partial/timeout coverage is not a clean `PASS` unless all domains ran and were reviewed).
4. Dry-run `issue-actions.json` — audit every proposed action against the tested checkout and real evidence.

**Strict candidate verification rules (document rejected items in your summary; do not edit files here):**
- **Absence = no change**: an open GitHub issue that was not observed in this run (or in a skipped/timed-out domain) must produce **no** action — never propose closing or commenting "not reproduced" without a targeted passing/failing retest. If dry-run proposed one, reject that candidate in your summary.
- **Healthy = no issue**: passing suites and clean domains create no issues.
- **Close only explicit retest/fix verification**: propose/keep a `close` action **only** when a targeted retest of that exact GitHub issue passed on the tested SHA (or an explicit fix was verified) — never on general suite greenness alone, absence of reproduction, or harness failure. Keep close evidence comments specific (`sha`, retest command/scenario, observed result).
- **Verified open/update/comment actions**: deduplicate against open GitHub issues (`qa-defect` vs `qa-harness`, never `review-testing`), verify `file#symbol` root causes against the tested checkout (`file:line` only as a hint), and classify severity (`critical`/`high`/`medium`/`low`) and kind accurately.

**Verdict rule (strict):**
- Use `verdict: "PASS"` ONLY when all four `readiness/*/result.json` suites (`smoke`, `storybook`, `webkit`, `databases`) have `passed == true`, dogfood domains completed cleanly (`exit_code == 0` and `dogfood_status` not failing/partial from errors), and no unresolved blocking (`critical`/`high`) product defects were reproduced.
- Otherwise use `verdict: "FAIL"` (and explain in the summary whether failure is product defects, infra blockers, or domain timeouts).

**Candidate summary & `triage_signoff` gate (MUST pass before any external mutation):**
- Your summary must include a **Verified Candidate Summary** listing:
  - The exact approved subset of `issue-actions.json` (action indices/ids and GitHub issue numbers + action types `create`/`update`/`comment`/`close`/`noop`) you verified and recommend applying, and which dry-run candidates you rejected (with reasons).
  - Whether optional focused local regression scaffolds are warranted for specific verified defects.
- `wod-qa-agent` already wrote `dogfood/briefing.md` and `readiness/rca.md`. Do not edit files in this readonly stage.
- If there are verified candidate issue mutations (create/update/comment/close) OR verified product defects that warrant local regression scaffolds (not pure environment/harness blockers or `qa-harness` noise requiring no action), call `serge__factory__spec__open_gate` for `triage_signoff` with `factory: "<factory id from header>"` and your concise evidence-backed summary (include the candidate subset so the human reviews exact mutations).
  - When `open_gate` returns `allow: true`, call `serge__factory__spec__advance_stage` to `triage` with your strict `verdict` and handoff summary containing the approved candidate subset, rejected dry-run items, any human gate feedback, and tested checkout path. (`triage` postStep refreshes the dashboard after triage **only** if triage records applied mutations.)
  - When `open_gate` returns `allow: false` (declined / `report_only`), call `serge__factory__spec__advance_stage` to `end` with your strict verdict. Zero further dashboard publishes happen (`synthesize` postStep already published once).
  - If `open_gate` itself errors in the runtime (not a normal decline), record the tool error in your summary and advance to `end` — never enter `triage` without an explicit `allow: true` from `open_gate`.
- If zero verified actions/defects require triage, call `serge__factory__spec__advance_stage` directly with `nextStage: "end"` and your strict verdict — `synthesize` postStep publishes the dashboard once on this no-triage path.
