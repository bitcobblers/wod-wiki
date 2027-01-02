# QA GitHub Issue Lifecycle & Factory Orchestration

This document describes how the `wod-wiki-qa` Open Factory (`.factories/qa/factory.yaml`) drives QA on `bitcobblers/wod-wiki`: GitHub-backed issue context, combined four-suite verdicts, deterministic issue action planning, human-gated triage, label taxonomy, and dashboard publishing.

## 1. Stage graph & publishing cadence

```
plan (readonly) -> execute (ops) -> synthesize (readonly, dry-run plan)
                                      |
                          triage_signoff human gate
                           /                     \
                   approved (allow: true)      report_only / declined / no actions
                           v                     v
                 triage (workspace_write)          end
                           v
                          end
```

- **No separate `review` stage.** Triage hygiene verification (worktree/branch isolation, no push/merge, label taxonomy, `file#symbol` evidence, verified-close rule) is a mandatory checklist inside `triage`, and triage reports `triage_hygiene: PASS|FAIL` in its summary separately from the overall QA `verdict` (`PASS`/`FAIL`) carried from `synthesize`. Filing tickets or passing hygiene never turns failing product QA green.
- **Dashboard publishing is deterministic via postSteps, not worker bash calls:**
  - `execute` has **no dashboard publish postStep** (no mid-pipeline dashboard publish). `run-dogfood.sh` only links `.factories/qa/tooling/runs/latest` locally and rewrites `final-verdict.json` + updates GitHub PR reporting.
  - `synthesize` `postSteps.publish-qa-pages-final` publishes the dashboard once after synthesis (including the GitHub issue projection). On the **no-triage path** (`synthesize -> end`), this is the single final publish. On the triage path it publishes the synthesized baseline once before triage runs.
  - `triage` `postSteps.refresh-qa-pages-after-triage` refreshes the dashboard **only when triage applied GitHub issue mutations** and wrote the marker `$RUN_DIR/.triage-dashboard-refresh` into the run directory. If triage performed zero GitHub issue mutations (noop plan, local scaffolds only, or apply failed with nothing applied), no marker is written and no redundant publish occurs.
- **Publish failures are never swallowed:**
  - Publish and issue-sync steps use `allowFailure: false`.
  - Stage commands choose `"$QA_REPO_DIR/.venv/bin/python"` only when it is executable (falling back to `python3` only when the interpreter binary itself is absent) — never `cmd_a || cmd_b` retry chains that mask a real publish failure.
  - `publish-qa-deliverables.py` runs `sync-github-issues.py --export` with strict handling (raises on non-zero exit or missing export file) and also raises if the S3 `issues.json` mirror fails. In GitHub mode the S3 mirror always uploads `pages_dir/data/issues.json` (the GitHub projection), never the run's legacy `<run_dir>/issues.json` ledger; only `QA_GITHUB_SYNC=0` (explicit offline mode) falls back to the legacy run ledger. Setting `QA_GITHUB_SYNC=0` is an explicit opt-out for offline legacy ledger builds only.

## 2. `sync-github-issues.py` interface

The script lives in the sibling QA repo at `$QA_REPO_DIR/scripts/sync-github-issues.py` (default `QA_REPO_DIR=/home/serge/Projects/wod-wiki-qa`, overridable via `QA_REPO_DIR`). All invocations pass `--repo "${QA_GITHUB_REPO:-bitcobblers/wod-wiki}"`.

| Mode / flags | Where it runs | Effect |
| :--- | :--- | :--- |
| `--run-dir DIR --dry-run` (also default when no mode flag is given) | `synthesize` preStep `sync-github-issues-dry-run` | Computes the deterministic GitHub issue action plan and writes `<DIR>/issue-actions.json` with plan/action `status` `"planned"`. Zero external GitHub mutations. |
| `--run-dir DIR --apply` | `triage` (worker bash, **only after** `triage_signoff` `allow: true` and candidate filtering) | Loads the existing human-filtered `<DIR>/issue-actions.json` and applies only its retained actions via `gh`; it never rebuilds the plan from synthesis. Rewrites the file with per-action `status: "applied"` or `status: "error"`. |
| `--export PATH` (standalone; no `--run-dir` required) | `publish-qa-deliverables.py` (dashboard build) and `plan` (fresh open-issue context, writing to a `mktemp` path) | Exports **all relevant open and closed** `qa-defect` and `qa-harness` GitHub issues as the dashboard issue projection JSON at `PATH` (does not apply actions). |

Because `publish-qa-deliverables.py` exports to `<run_dir>/github-issues.json` and passes it as `github_issues_path` to `wod_qa.pages_publisher.build_site_directory`, the dashboard's `data/issues.json` and `data/github-issues.json` are rendered from the GitHub export (`key` `GH-<number>` or explicit alias, `githubNumber`, `githubUrl`, `labels`, `state`, `status: open|resolved`). `wod_qa.context.fetch_open_issues` queries GitHub directly through `gh`; it uses legacy Pages data only with an explicit offline opt-in, never as a silent stale fallback.

GitHub issue numbers are canonical. Historical `WW-###` identifiers remain hidden aliases, including every alias on merged issues. New pre-GitHub findings use deterministic `QA-<key>` identities rather than sequential WW allocation. Reproductions preserve the existing issue's stable title and body (including human edits and all aliases) and add an evidence comment; only managed classification labels are reconciled.

## 3. Label taxonomy

### Issue labels (managed / recognized by `sync-github-issues.py`)

| Label | Meaning | Lifecycle rule |
| :--- | :--- | :--- |
| `qa-defect` | Confirmed actionable application/product work discovered or tracked by QA, including bugs, accepted enhancements, friction, and parity work | Primary retest & synthesis target; native `bug` or `enhancement` refines the work type. Closes only through explicit fix/retest verification. |
| `qa-harness` | Test harness, runner, environment, or QA tooling defect (not an app product defect) | Tracked separately from `qa-defect`; exported to dashboard with `isQaHarness: true`; never counted as a product regression in synthesis verdicts. |
| `bug` | GitHub native bug label | Added alongside QA labels per script convention (not a substitute for `qa-defect` / `qa-harness` scope labels). |
| `severity:critical` / `severity:high` / `severity:medium` / `severity:low` | Canonical lowercase severity from `issue-taxonomy.md` | Exactly one severity label per issue; mapped to dashboard `severity` (`critical`, `high`, `medium`, `low`). |
| `area:journal`, `area:notebooks`, `area:runtime`, `area:properties`, `area:analytics`, `area:feeds`, `area:casting` | Primary product area (one of the 7 primary domains) | Primary grouping key on the dashboard (`area`); keep to one canonical primary area label. |
| `kind:friction` | UX friction (works, but violates user expectations / affordance rules) | Optional kind refinement label. |
| `kind:parity` | Human UI vs agent surface (WebMCP / CLI / introspection parity) mismatch | Optional kind refinement label. |

**Non-existent labels — never add:** there are **no** `kind:defect` and **no** `kind:introspection` GitHub labels. Plain product defects are represented by `qa-defect` (+ `bug`, `severity:*`, `area:*`) without a `kind:*` label; introspection-only findings are classified under the appropriate non-label kind/notes by the sync script. `review-testing` issues are QA process review reports and are **out of scope** for defect sync, retest selection, and auto-closure. `qa-gate` labels belong to a separate readiness gate flow and are not auto-managed here.

### Pull request QA labels & status (managed by `run-dogfood.sh` -> `update-github-pr.py`)

| Signal | Values / transitions | Source of truth |
| :--- | :--- | :--- |
| Labels | `qa-testing` on `--phase start` -> removed on `--phase finish` and replaced by exactly one of `qa-pass` or `qa-failed` | Combined `final-verdict.json` and all four `readiness/*/result.json` (see §5) |
| Commit status | `qa/pr-e2e`: `pending` during run -> `success` or `failure` | Same finish-phase evaluation (`passed` requires all four suites passing, combined `e2e_verdict != failed`, no open critical flag, and `dogfood_status != failed`) |
| PR comment | Single upserted comment marked `<!-- wod-wiki-qa-agent -->` | Updated `pr_comment_markdown` E2E Verdict line plus appended four-suite `Factory Suite Results` table |

## 4. Issue lifecycle rules

| Scenario | Evidence condition | Planned action (`issue-actions.json`) | External mutation timing |
| :--- | :--- | :--- | :--- |
| **Healthy run / clean domain** | Suite passed and no verified defect observed | **No action** (`healthy = no issue`) | None |
| **Absence of a previously reported issue in this run** | Issue was not observed, domain was skipped/timed out, or general suites merely passed | **`noop` — absence = no change.** Never close, never "not reproduced" comment spam. Synthesizer rejects dry-run actions violating this. | None |
| **New verified product defect** | Reproduced against tested SHA with verified `file#symbol` root cause, severity, and area; deduplicated against open GitHub issues | `create` with `qa-defect`, `severity:*`, `area:*` (and `bug` / optional `kind:friction`/`kind:parity`) | Proposed in dry-run only; applied in `triage --apply` **after** human `triage_signoff` |
| **Harness / infra / runner failure** | Failure caused by QA tooling, preview server, container setup, or test harness rather than app code | `create` or update scoped as `qa-harness` (not `qa-defect`) | Same human gate before `--apply` |
| **Reproduction of an existing open issue** | Same root cause / `file#symbol` reproduced on current SHA (deduped via GitHub issue number, `GH-<n>` key, or legacy `WW-###` alias) | `update` (or evidence comment) on existing GitHub issue — never a duplicate `create` | Only after human gate (`--apply` in triage) |
| **Close a tracked issue** | **Only** explicit targeted retest of that exact issue passing on the tested SHA (or explicit fix verification) with recorded command/scenario, SHA, and observed result | `close` with verification comment | Only after human gate (`--apply` in triage). Never close on absence, timeout, or suite greenness alone |
| **Local regression scaffold** | Human-approved defect benefits from code-level regression coverage | Local failing test scaffold in isolated triage worktree committed on `factory/wod-wiki-qa-*` | Committed **locally only**; never pushed, merged, or opened as a PR automatically |

## 5. Combined four-suite `final-verdict.json` and PR gating

`wod-qa-agent` writes `final-verdict.json` for the Chromium suites it runs (`smoke`, `storybook`). Afterwards, `run-dogfood.sh` deterministically rewrites `final-verdict.json` via an embedded Python block (`write_combined_verdict`) once all four readiness suites have run:

- Reads `readiness/{smoke,storybook,webkit,databases}/result.json` (canonical order `smoke`, `storybook`, `webkit`, `databases`). A missing or unparseable `result.json` or `passed != true` counts as **failing** for that suite.
- Sets `passed_suites` and `failing_suites` to those four-suite results (note: the JSON keys are `passed_suites` / `failing_suites`).
- Sets `e2e_verdict` to `"passed"` only when `failing_suites` is empty; otherwise `"failed"`.
- Sets `promote_eligible` to `mode == "main" and e2e_verdict == "passed"`, **preserving the advisory high/critical policy** from `wod_qa.finalizer`: `has_open_critical` / `critical_issue_ids` and `dogfood_status` are **preserved unchanged** and do not feed `promote_eligible`, though `has_open_critical` still gates `led_status` (`blocked` on main / `failed` on PR).
- Rewrites the `- **E2E Verdict:**` line (and failure heading icon) inside `pr_comment_markdown` so PR comments never claim a Chromium-only pass when WebKit or databases failed, and recomputes `led_status` consistently.
- Writes atomically via a temp file + `os.replace`. If this rewrite fails, `run-dogfood.sh` fails closed: it writes `verdict_write_failed` to `.runner-done`, exits non-zero, and skips `update-github-pr.py --phase finish` (no PR labels/status updated from an incomplete verdict).

Because `run-dogfood.sh` performs this rewrite **before** calling `update-github-pr.py --phase finish`, PR labels (`qa-pass`/`qa-failed`), `qa/pr-e2e` commit status, and PR comment are computed from the combined verdict rather than Chromium-only results.

### Fixture / local test entrypoint

To test the combined verdict logic on a fixture directory without running browsers, Docker, or LLMs:

```bash
bash .factories/qa/scripts/run-dogfood.sh --write-combined-verdict <fixture_run_dir>
```

`--write-combined-verdict` rewrites `final-verdict.json` inside the given fixture run directory from its `readiness/<suite>/result.json` files (missing files count as failing) and exits `2` if `<run_dir>` is omitted.

A stdlib-only focused test suite covering the combined verdict rules, fail-closed PR guard, GitHub-projection vs legacy-ledger S3 mirror selection, and sync/publish failure propagation lives at `.factories/qa/scripts/test_qa_lifecycle.py`:

```bash
PYTHONDONTWRITEBYTECODE=1 python3 .factories/qa/scripts/test_qa_lifecycle.py
```

## 6. Environment & path overrides

| Variable | Default | Purpose |
| :--- | :--- | :--- |
| `QA_REPO_DIR` | `/home/serge/Projects/wod-wiki-qa` | Sibling QA repo holding `scripts/sync-github-issues.py`, `src/wod_qa`, `.venv`, and `assets/issue-taxonomy.md` |
| `QA_GITHUB_REPO` | `bitcobblers/wod-wiki` | Target GitHub repository for issue sync and PR labels/status |
| `QA_AGENT_BIN` | `$QA_REPO_DIR/.venv/bin/wod-qa-agent` | `wod-qa-agent` executable used by `run-dogfood.sh` |
| `FACTORY_REPO_ROOT` | Factory repo root | App repo root used to resolve `.factories/qa/scripts` and `.factories/qa/tooling/runs` |
| `QA_RUN_DIR` | unset (prefers `runs/latest` symlink, then mtime) | Explicit run directory for `publish-qa-deliverables.py` |
| `QA_GITHUB_SYNC` | `1` | Set `0` only for explicit legacy offline ledger dashboard builds |
| `QA_DASHBOARD_DIST` | `$QA_REPO_DIR/assets/dashboard-dist` | Optional dashboard bundle override; the versioned QA bundle is preferred over the legacy factory checkout |

Note on worker shells: `x-pi-factory.env` variables are injected into deterministic steps (preSteps/postSteps) and Pi Secrets into the runtime, but worker bash sessions should still set defaults explicitly (`QA_REPO_DIR="${QA_REPO_DIR:-...}"`) as written in the stage prompts.
