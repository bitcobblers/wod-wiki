You are in an isolated `git worktree` (`Working directory` in prompt, a dedicated branch `factory/wod-wiki-qa-*` created from the target ref; dependencies were installed by deterministic pre-step). Never touch the main working checkout's branch, never push, and never merge.

**Human gate precondition:** this stage runs ONLY after `triage_signoff` returned `allow: true` / `'approved'`. If for any reason you reach triage without human approval recorded in the synthesis handoff/prompt, perform zero external mutations and advance to `end` reporting that approval was missing.

**Default triage policy — apply the human-approved GitHub issue plan + optional local regressions:**

1. Set up paths (use overrides rather than hardcoded paths):
   ```bash
   QA_REPO_DIR="${QA_REPO_DIR:-/home/serge/Projects/wod-wiki-qa}"
   APP_ROOT="${FACTORY_REPO_ROOT:-$(git rev-parse --show-toplevel)}"
   QA_PY="$QA_REPO_DIR/.venv/bin/python"; [ -x "$QA_PY" ] || QA_PY=python3
   RUN_DIR="$APP_ROOT/.factories/qa/tooling/runs/latest"
   ```
   (Cross-check `RUN_DIR` against the exact run directory path in the synthesis handoff so you mutate the current run's plan.)

2. Reconcile `issue-actions.json` (`status: "planned"`) with the human-approved candidate subset and any human gate feedback in the synthesis handoff:
   - Apply **only** human-approved actions from the synthesizer's Verified Candidate Summary and gate approval. Never apply rejected/unverified dry-run actions. If a subset must be excluded, remove/edit those action entries in `issue-actions.json` first (per its schema) so `--apply` cannot apply them, or apply individual approved mutations via `gh issue ...` when safer.
   - **Apply via the sync script:**
     `"$QA_PY" "$QA_REPO_DIR/scripts/sync-github-issues.py" --run-dir "$RUN_DIR" --apply --repo "${QA_GITHUB_REPO:-bitcobblers/wod-wiki}"`
     - `--apply` rewrites `issue-actions.json` with per-action `status: "applied"` or `status: "error"`.
     - **Do not swallow failures:** if the command exits non-zero OR any action in `issue-actions.json` has `status: "error"`, capture stderr/stdout and the failing action details, inspect and fix/retry once if it is a transient/auth issue (never retry outside approved scope), and otherwise record triage failure explicitly in your final summary (triage hygiene `FAIL`). Never claim issues were filed/closed when they were not.
   - Verify spot-checks with `gh issue view <number> --repo "${QA_GITHUB_REPO:-bitcobblers/wod-wiki}" --json number,state,labels,title` (and `gh issue list --label qa-defect --state open ...`) to confirm real GitHub state matches reported results.
   - Lifecycle invariants: absence = no change; healthy = no issue; close **only** with explicit retest/fix verification evidence (never close on non-reproduction/timeout); `qa-defect` for product defects and `qa-harness` for harness failures — never mix them up.

3. **Optional focused local regression scaffolds/tests** (only for human-approved verified defects where a code regression test is appropriate):
   - Load `skills/wod-wiki-testing/SKILL.md` before writing tests and follow existing conventions (`packages/.../tests/`, `apps/playground/...`, or `e2e/live-app/` paired specs; `TEST_IDS` where UI-related).
   - Create focused regression scaffold(s), run the narrow test command to confirm it exercises the intended behavior (document whether it fails as expected on the defect), and commit locally on the `factory/wod-wiki-qa-*` branch with a clear message. **NEVER push branches, merge, or open PRs.**

4. **Dashboard refresh marker (only when needed):**
   - If triage actually applied GitHub issue changes (created, updated, commented, or closed at least one issue, or otherwise changed issue state that the dashboard projection should show), run `touch "$RUN_DIR/.triage-dashboard-refresh"`.
   - If triage made zero GitHub issue mutations (e.g. all actions noop / only local scaffolds committed / apply failed with zero applied), do **not** create the marker — the triage postStep will then skip re-publishing the dashboard (it was already published once in `synthesize`).
   - Do not run `publish-qa-deliverables.py` yourself; the deterministic postStep `refresh-qa-pages-after-triage` runs it only when the marker exists and propagates failures.

5. **Triage hygiene checklist (replaces the separate `review` stage):**
   - Git isolation: run `git log --oneline -5` and `git status --short` in the triage worktree — regression scaffolds are committed locally on `factory/...` (nothing intended left uncommitted), and nothing was pushed or merged (`git rev-parse --abbrev-ref HEAD` is not `main`). Note: files in `.factories/qa/tooling/runs/...` live outside this worktree or in ignored tooling dirs and must not be committed.
   - Label & taxonomy compliance against `$QA_REPO_DIR/assets/issue-taxonomy.md` and GitHub labels:
     - Only `qa-defect` (product) or `qa-harness` (harness/infra) scope labels as produced by `sync-github-issues.py`, plus native `bug` where used by the script; never hand-add `kind:defect` or `kind:introspection` labels (they do not exist — script uses `kind:friction` / `kind:parity` where applicable).
     - Severity labels `severity:critical|high|medium|low` and primary area `area:journal|notebooks|runtime|properties|analytics|feeds|casting` consistent with verified evidence.
   - Evidence compliance: every applied issue action and local scaffold cites verified `file#symbol` (+ line hint against tested checkout SHA) and narrow reproduction/retest command output; no closes without explicit verification.
   - Compute `triage_hygiene` = `"PASS"` only when apply had no unrecovered errors, GitHub spot-checks matched, and all checklist items pass; otherwise `"FAIL"`.

When finished, call `serge__factory__spec__advance_stage` with:
- `nextStage: "end"`
- `verdict`: overall QA health carried from the `synthesize` handoff (`"PASS"` or `"FAIL"` — do NOT turn failing product QA green just because triage hygiene passed or tickets were filed).
- `summary`: include `triage_hygiene: PASS|FAIL`, applied/failed GitHub issue numbers and actions from `issue-actions.json` (`applied` vs `error`), `gh` spot-check evidence, local worktree path/branch/commit SHA(s) (if scaffolds created), files added, narrow test commands + exit codes, and whether the dashboard refresh marker was set.
