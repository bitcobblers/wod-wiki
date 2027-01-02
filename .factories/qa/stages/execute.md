Execute QA using the deterministic runner script (it handles isolated target worktree checkout, Route9 key file env, Playwright browsers path, Testcontainers DB conformance, Docker-containerized WebKit cross-browser smoke, Chromium smoke/storybook via `wod-qa-agent`, LLM dogfood domains, LLM synthesis, S3 run artifact upload, combined `final-verdict.json` rewrite, and GitHub PR labels/status/comment update from the combined verdict):

Run via bash with a long timeout (`timeout: 3600` seconds) from the factory repo root:

```
APP_ROOT="${FACTORY_REPO_ROOT:-$(git rev-parse --show-toplevel)}"
FACTORY_RUN_ID="<Run ID from header>" FACTORY_TARGET_REF="<Target ref from header, or origin/main if none>" FACTORY_PR_NUMBER="<PR number from header, or empty>" bash "$APP_ROOT/.factories/qa/scripts/run-dogfood.sh"
```

Notes:
- Pass `FACTORY_RUN_ID`, `FACTORY_TARGET_REF`, and `FACTORY_PR_NUMBER` (if present in the header as `PR / MR: #<n>`) literally from the prompt header (do not assume shell env vars are exported into your bash session). When `FACTORY_PR_NUMBER` is set, `run-dogfood.sh` automatically manages the `qa-testing` → `qa-pass`/`qa-failed` GitHub labels, `qa/pr-e2e` commit status, and `<!-- wod-wiki-qa-agent -->` PR comment **based on the combined four-suite `final-verdict.json`**, not Chromium-only.
- Exact test coverage is fixed and must not be reduced or skipped silently: `smoke` + `storybook` (Chromium via `wod-qa-agent`), `webkit` (Playwright Docker), `databases` (Testcontainers PostgreSQL + libSQL), and the domain dogfood charters. Never edit `run-dogfood.sh` while a run is executing.
- For PR smoke runs, prefix with `QA_MODE=pr` before `bash` (main mode defaults to Chromium `smoke,storybook` plus Docker WebKit plus Testcontainers DB plus dogfood domains at `--domain-timeout 300`).
- Expect the script to take ~20–40 minutes for a full main run with real LLM dogfooding. If your bash tool caps or times out before the script returns, do NOT restart it (and never start a second `wod-qa-agent` into the same `--out-dir`). Poll `cat .factories/qa/tooling/runs/<run-id>/.runner-done` and `pgrep -f run-dogfood.sh` until `.runner-done` exists.
- If the script exits non-zero on `setup_failed:*`, read the printed setup error and call `advance_stage` to `synthesize` with the harness setup failure clearly described.

This stage intentionally does **not** publish the QA Dashboard (no `execute` postStep). `run-dogfood.sh` links `.factories/qa/tooling/runs/latest` to the run directory and deterministically rewrites `final-verdict.json` so `e2e_verdict`, `passed_suites`, and `failing_suites` cover all four suites (`smoke`, `storybook`, `webkit`, `databases`) and `promote_eligible` reflects that combined result, while `dogfood_status` and advisory `has_open_critical` policy are preserved. Publishing happens once in `synthesize` finalization (and conditionally after triage).

When execution finishes (`.runner-done` exists), call `serge__factory__spec__advance_stage` with:
- `nextStage: "synthesize"`
- `summary`: concise handoff including:
  - Run directory `.factories/qa/tooling/runs/<run-id>` (linked as `runs/latest`).
  - Exact target checkout path `.factories/qa/tooling/worktrees/checkout-<run-id>` and target ref/SHA (so `synthesize` verifies source line numbers against the tested code, not the main working checkout).
  - All 4 suite results from `readiness/{smoke,storybook,webkit,databases}/result.json` and the combined `final-verdict.json` fields (`e2e_verdict`, `passed_suites`, `failing_suites`, `promote_eligible`, `dogfood_status`, `has_open_critical`, `findings_count`), plus domain dogfood exit codes (note domain timeouts `exit_code: 124` or LLM/auth failures explicitly).
