#!/usr/bin/env python3
"""Update GitHub PR labels, commit status, and QA comment for wod-wiki-qa factory runs.

Mirrors the old Gitea `scripts/qa-pipeline-post.py` behavior using the repository's
canonical GitHub labels (`qa-testing`, `qa-pass`, `qa-failed`) on `bitcobblers/wod-wiki`:
  - `--phase start`:  add `qa-testing`, remove stale `qa-pass`/`qa-failed`
  - `--phase finish`: remove `qa-testing`, swap `qa-pass`/`qa-failed`, upsert
                      the `<!-- wod-wiki-qa-agent -->` PR comment, and set
                      commit status `qa/pr-e2e` when `--sha` is provided.
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path
from typing import Any

COMMENT_MARKER = "<!-- wod-wiki-qa-agent -->"
DEFAULT_REPO = "bitcobblers/wod-wiki"


def _run_gh(args: list[str], *, input_text: str | None = None, check: bool = True) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["gh", *args],
        input=input_text,
        text=True,
        capture_output=True,
        check=check,
    )


def _normalize_pr(raw: str | None) -> int:
    s = (raw or "").strip().lstrip("#")
    return int(s) if s.isdigit() and int(s) > 0 else 0


def _current_labels(repo: str, pr: int) -> set[str]:
    res = _run_gh(["pr", "view", str(pr), "--repo", repo, "--json", "labels"], check=False)
    if res.returncode != 0:
        print(f"[update-github-pr] WARN: could not read PR #{pr} labels: {res.stderr.strip()}", file=sys.stderr)
        return set()
    try:
        data = json.loads(res.stdout or "{}")
        return {str(lb.get("name") or "") for lb in data.get("labels", []) if lb.get("name")}
    except json.JSONDecodeError:
        return set()


def _edit_labels(repo: str, pr: int, *, add: list[str], remove: list[str]) -> None:
    existing = _current_labels(repo, pr)
    to_remove = [lb for lb in remove if lb in existing]
    to_add = [lb for lb in add if lb not in existing]
    if not to_add and not to_remove:
        return
    cmd = ["pr", "edit", str(pr), "--repo", repo]
    for lb in to_remove:
        cmd.extend(["--remove-label", lb])
    for lb in to_add:
        cmd.extend(["--add-label", lb])
    res = _run_gh(cmd, check=False)
    if res.returncode != 0:
        print(f"[update-github-pr] WARN: label update failed on PR #{pr}: {res.stderr.strip()}", file=sys.stderr)
    else:
        print(f"[update-github-pr] PR #{pr} labels updated: +{to_add} -{to_remove}")


def _set_commit_status(repo: str, sha: str, *, state: str, context: str, description: str, target_url: str = "") -> None:
    if not sha:
        return
    payload: dict[str, str] = {
        "state": state,
        "context": context,
        "description": description[:140],
    }
    if target_url:
        payload["target_url"] = target_url
    res = _run_gh(
        ["api", f"repos/{repo}/statuses/{sha}", "--method", "POST", "--input", "-"],
        input_text=json.dumps(payload),
        check=False,
    )
    if res.returncode != 0:
        print(f"[update-github-pr] WARN: commit status failed for {sha[:7]}: {res.stderr.strip()}", file=sys.stderr)
    else:
        print(f"[update-github-pr] Commit status {context}={state} set on {sha[:7]}")


def _upsert_pr_comment(repo: str, pr: int, body: str) -> None:
    if COMMENT_MARKER not in body:
        body = f"{COMMENT_MARKER}\n{body}"
    res = _run_gh(
        ["api", f"repos/{repo}/issues/{pr}/comments", "--paginate", "--jq", ".[] | {id, body}"],
        check=False,
    )
    existing_id: int | None = None
    if res.returncode == 0:
        for line in (res.stdout or "").splitlines():
            line = line.strip()
            if not line:
                continue
            try:
                item = json.loads(line)
            except json.JSONDecodeError:
                continue
            if COMMENT_MARKER in str(item.get("body") or ""):
                existing_id = int(item["id"])
    if existing_id is not None:
        edit = _run_gh(
            ["api", f"repos/{repo}/issues/comments/{existing_id}", "--method", "PATCH", "--input", "-"],
            input_text=json.dumps({"body": body}),
            check=False,
        )
        if edit.returncode != 0:
            print(f"[update-github-pr] WARN: failed to update comment {existing_id}: {edit.stderr.strip()}", file=sys.stderr)
        else:
            print(f"[update-github-pr] Updated PR #{pr} QA comment {existing_id}")
        return

    create = _run_gh(
        ["api", f"repos/{repo}/issues/{pr}/comments", "--method", "POST", "--input", "-"],
        input_text=json.dumps({"body": body}),
        check=False,
    )
    if create.returncode != 0:
        print(f"[update-github-pr] WARN: failed to create PR #{pr} comment: {create.stderr.strip()}", file=sys.stderr)
    else:
        print(f"[update-github-pr] Posted QA comment on PR #{pr}")


def _load_json(path: Path) -> dict[str, Any]:
    if not path.is_file():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _evaluate_run(run_dir: Path) -> tuple[bool, dict[str, Any], dict[str, dict[str, Any]]]:
    verdict = _load_json(run_dir / "final-verdict.json")
    suites: dict[str, dict[str, Any]] = {}
    for name in ("databases", "smoke", "storybook", "webkit"):
        data = _load_json(run_dir / "readiness" / name / "result.json")
        if data:
            suites[name] = data

    all_suites_ok = bool(suites) and all(bool(s.get("passed")) for s in suites.values())
    e2e_ok = str(verdict.get("e2e_verdict") or "") != "failed"
    no_critical = not bool(verdict.get("has_open_critical"))
    dogfood_ok = str(verdict.get("dogfood_status") or "") != "failed"
    passed = all_suites_ok and e2e_ok and no_critical and dogfood_ok
    return passed, verdict, suites


def _render_suite_table(suites: dict[str, dict[str, Any]]) -> str:
    if not suites:
        return ""
    lines = [
        "### Factory Suite Results",
        "",
        "| Suite | Result | Exit Code |",
        "| :--- | :--- | :---: |",
    ]
    for name in ("smoke", "storybook", "webkit", "databases"):
        if name not in suites:
            continue
        s = suites[name]
        badge = "✅ PASS" if s.get("passed") else "❌ FAIL"
        lines.append(f"| `{name}` | {badge} | `{s.get('exit_code', '?')}` |")
    return "\n".join(lines)


def main() -> int:
    ap = argparse.ArgumentParser(description="Update GitHub PR QA labels, comment, and commit status")
    ap.add_argument("--phase", choices=("start", "finish"), required=True)
    ap.add_argument("--repo", default=os.environ.get("GITHUB_REPOSITORY") or DEFAULT_REPO)
    ap.add_argument("--pr", default=os.environ.get("FACTORY_PR_NUMBER") or os.environ.get("PR_NUMBER") or "")
    ap.add_argument("--sha", default=os.environ.get("FACTORY_TARGET_REF") or "")
    ap.add_argument("--run-dir", default="")
    args = ap.parse_args()

    pr = _normalize_pr(args.pr)
    if pr == 0:
        print("[update-github-pr] No PR number provided; skipping GitHub PR update.")
        return 0

    if args.phase == "start":
        _edit_labels(args.repo, pr, add=["qa-testing"], remove=["qa-pass", "qa-failed"])
        _set_commit_status(
            args.repo,
            args.sha,
            state="pending",
            context="qa/pr-e2e",
            description="WOD Wiki QA factory run in progress",
        )
        return 0

    run_dir = Path(args.run_dir)
    passed, verdict, suites = _evaluate_run(run_dir)
    sha = str(args.sha or verdict.get("sha") or "")
    urls = verdict.get("pages_urls") or verdict.get("qa_status_urls") or {}
    target_url = str(urls.get("run") or urls.get("readiness") or urls.get("dashboard") or "")

    # Swap labels: remove qa-testing and opposite result, add qa-pass or qa-failed.
    add_label = "qa-pass" if passed else "qa-failed"
    remove_labels = ["qa-testing", "qa-failed" if passed else "qa-pass"]
    _edit_labels(args.repo, pr, add=[add_label], remove=remove_labels)

    desc = str(verdict.get("led_title") or f"QA PR check {'passed' if passed else 'failed'}")
    _set_commit_status(
        args.repo,
        sha,
        state="success" if passed else "failure",
        context="qa/pr-e2e",
        description=desc,
        target_url=target_url,
    )

    body = str(verdict.get("pr_comment_markdown") or "").strip()
    if not body:
        body = (
            f"{COMMENT_MARKER}\n"
            f"## {'✅' if passed else '❌'} WOD Wiki QA Factory Report\n\n"
            f"- **Commit:** `{sha[:7]}`\n"
            f"- **Verdict:** `{'PASS' if passed else 'FAIL'}`\n"
        )
    suite_table = _render_suite_table(suites)
    if suite_table and "### Factory Suite Results" not in body:
        body = f"{body}\n\n{suite_table}\n"

    _upsert_pr_comment(args.repo, pr, body)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
