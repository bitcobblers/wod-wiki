Verify that all triaged findings and local regression scaffolds in the worktree (path and commit(s) in the `triage` handoff summary) follow `/home/serge/Projects/wod-wiki-qa/assets/issue-taxonomy.md` and include reproducible evidence (exact `file:line#symbol` and narrow test command output).

- Check `git -C <worktree> log --oneline -5` and `git -C <worktree> status --short` to confirm scaffolds are committed locally on the `factory/...` branch and nothing was pushed or merged.
- Report a concise verification verdict (`PASS` or `FAIL` for triage hygiene) in your `advance_stage` summary.

Then call `serge__factory__spec__advance_stage` with `nextStage: "end"` and `verdict` reflecting overall QA health carried from the `synthesize`/`triage` handoff (`"PASS"` or `"FAIL"` — do not turn failing product QA green just because triage hygiene passed).
