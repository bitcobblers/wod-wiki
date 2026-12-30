Execute QA using the deterministic runner script (it handles isolated target worktree checkout, Route9 key file env, Playwright browsers path, Testcontainers DB conformance, Docker-containerized WebKit cross-browser smoke, Chromium smoke/storybook via `wod-qa-agent`, 6 LLM dogfood domains, LLM synthesis, and S3 run artifact upload):

Run via bash with a long timeout (`timeout: 3600` seconds):

```
FACTORY_RUN_ID="<Run ID from header>" FACTORY_TARGET_REF="<Target ref from header, or origin/main if none>" FACTORY_PR_NUMBER="<PR number from header, or empty>" bash /home/serge/Projects/wod-wiki/.factories/qa/scripts/run-dogfood.sh
```

Notes:
- Pass `FACTORY_RUN_ID`, `FACTORY_TARGET_REF`, and `FACTORY_PR_NUMBER` (if present in the header as `PR / MR: #<n>`) literally from the prompt header (do not assume shell env vars are exported into your bash session). When `FACTORY_PR_NUMBER` is set, `run-dogfood.sh` automatically manages the `qa-testing` → `qa-pass`/`qa-failed` GitHub labels, `qa/pr-e2e` commit status, and `<!-- wod-wiki-qa-agent -->` PR comment.
- Never edit `run-dogfood.sh` while a run is executing.
- For PR smoke runs, prefix with `QA_MODE=pr` before `bash` (main mode defaults to Chromium `smoke,storybook` plus Docker WebKit plus Testcontainers DB plus 6 dogfood domains at `--domain-timeout 300`).
- Expect the script to take ~20–40 minutes for a full main run with real LLM dogfooding. If your bash tool caps or times out before the script returns, do NOT restart it (and never start a second `wod-qa-agent` into the same `--out-dir`). Poll `cat .factories/qa/tooling/runs/<run-id>/.runner-done` and `pgrep -f run-dogfood.sh` until `.runner-done` exists.
- If the script exits non-zero on `setup_failed:*`, read the printed setup error and call `advance_stage` to `synthesize` with the harness setup failure clearly described.

When execution finishes (`.runner-done` exists), call `serge__factory__spec__advance_stage` with:
- `nextStage: "synthesize"`
- `summary`: concise handoff including:
  - Run directory `.factories/qa/tooling/runs/<run-id>` (and `runs/latest` after post-step).
  - Exact target checkout path `.factories/qa/tooling/worktrees/checkout-<run-id>` and target ref/SHA (so `synthesize` verifies source line numbers against the tested code, not the main working checkout).
  - All 4 suite results from `readiness/{smoke,storybook,webkit,databases}/result.json` (note: `webkit` and `databases` ran deterministically outside `wod-qa-agent`, so `final-verdict.json` `e2e_verdict` only reflects Chromium `smoke`/`storybook`), plus `final-verdict.json` `dogfood_status`/`findings_count` and domain dogfood exit codes.

Calling `advance_stage` deterministically runs `postSteps` (`publish-qa-deliverables.py`) to build and publish the QA Dashboard and link `runs/latest`.
