You are in an isolated `git worktree` (`Working directory` in prompt, a dedicated branch `factory/wod-wiki-qa-*` created from the target ref; dependencies were installed by deterministic pre-step).

**Default triage policy (local verification mode):**
- For each approved defect, create a focused failing regression test scaffold in the existing appropriate test directory (`packages/.../tests/`, `apps/playground/...`, or `e2e/live-app/` following existing conventions and `TEST_IDS` where UI-related).
- Run the narrow test command to confirm the scaffold exercises the intended behavior (and document whether it fails as expected on the defect).
- Commit the scaffold(s) **locally only** on the `factory/...` branch with a clear commit message. **NEVER push branches, file external GitHub/Gitea tickets, or open Draft PRs** unless the human gate feedback explicitly asked for external filing and credentials are available. Never auto-merge or self-approve gates.

When local scaffolds are committed (or no code scaffold was appropriate), call `serge__factory__spec__advance_stage` with `nextStage: "review"` and `summary` listing the worktree path, branch name, local commit SHA(s), files added, and narrow test command + exit code. Never touch `main` or push.
