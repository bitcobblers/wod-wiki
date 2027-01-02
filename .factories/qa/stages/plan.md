Inspect the MR diff or target commit SHA and consult the QA domain catalog and ontology impact map using overridable paths (never assume hardcoded repo paths when env overrides are set):

```bash
QA_REPO_DIR="${QA_REPO_DIR:-/home/serge/Projects/wod-wiki-qa}"
APP_ROOT="${FACTORY_REPO_ROOT:-$(git rev-parse --show-toplevel)}"
```

- Domains: `"$QA_REPO_DIR/assets/domains.md"`.
- Ontology impact map (optional if present): `$(dirname "$APP_ROOT")/wod-wiki/.factories/ontology/tooling/pages/graph-index.json` or `$APP_ROOT/.factories/ontology/tooling/pages/graph-index.json` (skip gracefully if absent).

**Read GitHub-backed open issues via QA context (not only the legacy WW ledger):**
1. Fresh GitHub issue export (read-only): run
   `python3 "$QA_REPO_DIR/scripts/sync-github-issues.py" --export "$(mktemp /tmp/qa-github-issues-XXXX.json)" --repo "${QA_GITHUB_REPO:-bitcobblers/wod-wiki}"`
   and read the exported JSON (list or `issues`/`items` list containing both `open` and `closed` `qa-defect` / `qa-harness` issues). Use `"$QA_REPO_DIR/.venv/bin/python"` if `python3` lacks deps. If the export command fails (non-zero exit or missing script), report that sync/export failure explicitly in your summary — never silently treat it as zero open issues.
2. Cross-reference QA context `open_issues` from the latest QA context (`"$APP_ROOT/.factories/qa/tooling/runs/latest/context.json"`, field `open_issues`, and `test-plan.json` when present): after GitHub-backed publishing, QA context projects GitHub issues (`key` / `issueId` like `GH-<number>`, `githubNumber`, `labels`, `state`/`status`). Treat GitHub issue numbers (`githubNumber`) as the canonical external identity and keep legacy `WW-###` aliases only as cross-references.
3. Select open `qa-defect` product issues for retest only when impacted by the diff (or full retest in main mode); keep open `qa-harness` issues visible as harness/infra items, not product regressions. Never treat `review-testing` process reports as defects.

Then emit a concise TestPlan specifying:
1. Mode (`pr` smoke/E2E vs `main` full dogfood)
2. Impacted domains & Playwright specs (retain full default readiness coverage: `smoke`, `storybook`, `webkit`, `databases`)
3. Open GitHub issues to retest (GitHub `#number` + `GH-#number`/`WW-###` aliases, severity, `qa-defect` vs `qa-harness`, and why impacted)
4. Focused exploratory charters

Then immediately call `serge__factory__spec__advance_stage` with `nextStage: "execute"` and your TestPlan as `summary`.
