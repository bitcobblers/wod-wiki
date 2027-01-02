#!/usr/bin/env python3
"""Deterministic QA Deliverables & `pages.golos.casa` publisher for Pi Roam Factory (`wod-wiki-qa`).

Replaces `.gitea/workflows/qa-pipeline.yml` completely:
1. Resolves the target run directory under `.factories/qa/tooling/runs/` (`$QA_RUN_DIR`, else `runs/latest`
   symlink, else newest mtime) and updates the `runs/latest` symlink. Also runs
   `$QA_REPO_DIR/scripts/sync-github-issues.py --export` to project GitHub `qa-defect`/`qa-harness` issues
   into `github-issues.json` for the dashboard (failures propagate; never swallowed).
2. Builds/updates the local static React QA Dashboard directly in `.factories/qa/tooling/pages/`
   using `wod_qa.pages_publisher.build_site_directory`. The versioned
   `$QA_REPO_DIR/assets/dashboard-dist` bundle is preferred; `QA_DASHBOARD_DIST` can override it,
   while the legacy factory checkout is only a final fallback.
3. When `FACTORY_BOT_TOKEN` is configured in Pi Secrets:
   - Pushes the orphan `pages` branch directly to `$GITEA_BASE_URL/$QA_REPO.git` -> `https://pages.golos.casa/serge/wod-wiki-qa/`
   - Mirrors `issues.json` to RustFS S3 (`https://s3.golos.casa/qa-artifacts/...`) when S3 credentials are present
   - Optionally runs `qa-pipeline-post.py` when `QA_POST_GITEA_STATUS=1` to update PR/commit statuses.
"""

from __future__ import annotations

import inspect
import json
import os
import subprocess
import sys
from pathlib import Path

QA_REPO_DIR = Path(os.environ.get("QA_REPO_DIR", "/home/serge/Projects/wod-wiki-qa")).resolve()
sys.path.insert(0, str(QA_REPO_DIR / "src"))

from wod_qa.pages_publisher import build_site_directory, publish_pages_branch  # noqa: E402


def _qa_python() -> str:
    venv_py = QA_REPO_DIR / ".venv" / "bin" / "python"
    if venv_py.is_file() and os.access(venv_py, os.X_OK):
        return str(venv_py)
    return sys.executable


def export_github_issues(export_target: Path) -> Path | None:
    """Export open+closed GitHub qa-defect/qa-harness issues via sync-github-issues.py.

    Sync/export failures are NEVER swallowed: a missing script or non-zero exit
    raises so the caller (stage postStep) fails loudly instead of publishing a
    stale or misleading issue projection. QA_GITHUB_SYNC=0 explicitly opts into
    the legacy offline ledger build.
    """
    if os.environ.get("QA_GITHUB_SYNC", "1").strip() == "0":
        print("[qa-publish] QA_GITHUB_SYNC=0 set; using explicit offline ledger mode.")
        return None

    sync_script = QA_REPO_DIR / "scripts" / "sync-github-issues.py"
    if not sync_script.is_file():
        raise RuntimeError(
            f"sync-github-issues.py not found at {sync_script} "
            "(check QA_REPO_DIR; set QA_GITHUB_SYNC=0 only for explicit offline mode)"
        )

    export_target.parent.mkdir(parents=True, exist_ok=True)
    cmd = [
        _qa_python(),
        str(sync_script),
        "--export",
        str(export_target),
        "--repo",
        os.environ.get("QA_GITHUB_REPO", "bitcobblers/wod-wiki"),
    ]
    proc = subprocess.run(cmd, capture_output=True, text=True)
    if proc.returncode != 0:
        raise RuntimeError(
            f"sync-github-issues.py --export failed (rc={proc.returncode}):\n"
            f"stdout: {proc.stdout[-2000:]}\nstderr: {proc.stderr[-2000:]}"
        )
    if not export_target.is_file():
        raise RuntimeError(f"sync-github-issues.py --export succeeded but wrote no file at {export_target}")
    print(f"[qa-publish] Exported GitHub issues projection -> {export_target}")
    return export_target


def _github_kwargs(func, github_issues_path: Path | None) -> dict:
    """Pass GitHub export kwargs only when wod_qa.pages_publisher supports them."""
    try:
        params = inspect.signature(func).parameters
    except (TypeError, ValueError):
        return {}
    kwargs: dict = {}
    if github_issues_path is not None and "github_issues_path" in params:
        kwargs["github_issues_path"] = github_issues_path
    if "offline_issues" in params:
        kwargs["offline_issues"] = github_issues_path is None
    return kwargs


def find_latest_run_dir(runs_root: Path) -> Path | None:
    explicit = os.environ.get("QA_RUN_DIR", "").strip()
    if explicit and Path(explicit).is_dir():
        return Path(explicit).resolve()
    if not runs_root.is_dir():
        return None
    latest_link = runs_root / "latest"
    if latest_link.is_symlink() and latest_link.resolve().is_dir():
        return latest_link.resolve()
    candidates = [
        p
        for p in runs_root.iterdir()
        if p.is_dir() and not p.is_symlink() and p.name != "latest" and (
            (p / "final-verdict.json").is_file()
            or (p / "manifest.json").is_file()
            or (p / "briefing.md").is_file()
            or any(p.glob("*.xml"))
        )
    ]
    if not candidates:
        candidates = [p for p in runs_root.iterdir() if p.is_dir() and not p.is_symlink() and p.name != "latest"]
    if not candidates:
        return None
    candidates.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    return candidates[0]


def find_dashboard_dist() -> Path | None:
    candidates = [
        Path(os.environ["QA_DASHBOARD_DIST"]) if os.environ.get("QA_DASHBOARD_DIST") else None,
        QA_REPO_DIR / "assets" / "dashboard-dist",
        QA_REPO_DIR / "dashboard-dist",
        Path("/home/serge/Projects/factory/qualify-assistance/dashboard-dist"),
    ]
    for c in candidates:
        if c and (c / "index.html").is_file():
            return c
    return None


def main() -> int:
    repo_root = Path(os.environ.get("FACTORY_REPO_ROOT", "/home/serge/Projects/wod-wiki")).resolve()
    runs_root = Path(os.environ.get("QA_OUT_ROOT", str(repo_root / ".factories/qa/tooling/runs")))
    if not runs_root.is_absolute():
        runs_root = (repo_root / runs_root).resolve()
    pages_dir = repo_root / ".factories/qa/tooling/pages"
    pages_dir.mkdir(parents=True, exist_ok=True)
    runs_root.mkdir(parents=True, exist_ok=True)

    qa_repo = os.environ.get("QA_REPO", "serge/wod-wiki-qa")
    app_repo = os.environ.get("APP_REPO", "serge/wod-wiki")
    ontology_repo = os.environ.get("ONTOLOGY_REPO", "wod-wiki/ontology")
    pages_base_url = os.environ.get("PAGES_BASE_URL", "https://pages.golos.casa")
    gitea_base_url = os.environ.get("GITEA_BASE_URL", "https://git.golos.casa")
    files_base_url = os.environ.get("FILES_BASE_URL", "https://files.golos.casa")
    s3_bucket = os.environ.get("S3_QA_BUCKET", "qa-artifacts")
    s3_endpoint = os.environ.get("S3_ENDPOINT", "http://127.0.0.1:9100")
    credential_env: dict[str, str] = {}
    rustfs_env = Path(os.environ.get("RUSTFS_ENV_FILE", "/home/serge/Projects/local-setup/stacks/rustfs/.env"))
    if rustfs_env.is_file():
        for line in rustfs_env.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                credential_env[key.strip()] = value.strip().strip('"').strip("'")
    s3_access = (os.environ.get("S3_ACCESS_KEY") or credential_env.get("RUSTFS_ACCESS_KEY", "")).strip()
    s3_secret = (os.environ.get("S3_SECRET_KEY") or credential_env.get("RUSTFS_SECRET_KEY", "")).strip()
    bot_token = os.environ.get("FACTORY_BOT_TOKEN", "").strip()

    latest_dir = find_latest_run_dir(runs_root)
    latest_link = runs_root / "latest"
    if latest_dir is not None:
        if latest_link.is_symlink() or latest_link.exists():
            if latest_link.is_symlink() or latest_link.is_file():
                latest_link.unlink()
        latest_link.symlink_to(latest_dir.name)
        print(f"[qa-publish] Linked runs/latest -> {latest_dir.name}")
    else:
        print("[qa-publish] No completed run directory found yet; building baseline QA dashboard shell.")

    export_target = (latest_dir if latest_dir is not None else pages_dir) / "github-issues.json"
    github_export = export_github_issues(export_target)

    dash_dist = find_dashboard_dist()
    manifest, runs, issues = build_site_directory(
        pages_dir,
        qa_repo=qa_repo,
        app_repo=app_repo,
        ontology_repo=ontology_repo,
        s3_bucket=s3_bucket,
        pages_base_url=pages_base_url,
        gitea_base_url=gitea_base_url,
        files_base_url=files_base_url,
        out_dir=latest_dir,
        screenshot_retention_runs=15,
        dashboard_dist=dash_dist,
        backfill_s3_runs=int(os.environ.get("QA_BACKFILL_S3_RUNS", "0")),
        s3_endpoint=s3_endpoint,
        s3_access_key=s3_access,
        s3_secret_key=s3_secret,
        **_github_kwargs(build_site_directory, github_export),
    )
    print(
        json.dumps(
            {
                "local_pages_dir": str(pages_dir),
                "latest_run_id": manifest.get("latest_run_id"),
                "runs_total": len(runs),
                "issues_total": len(issues),
            },
            indent=2,
        )
    )

    # Primary delivery path: sync the complete dashboard to the private RustFS pages bucket.
    shared_publisher = repo_root / ".factories/scripts/publish-site-to-s3.py"
    site_prefix = os.environ.get("S3_SITE_PREFIX", f"sites/{qa_repo}")
    subprocess.run(
        [sys.executable, str(shared_publisher), "--source", str(pages_dir), "--bucket", os.environ.get("S3_PAGES_BUCKET", "pages-sites"), "--prefix", site_prefix],
        check=True,
    )
    legacy_alias = os.environ.get("S3_LEGACY_SITE_PREFIX", "").strip()
    if legacy_alias:
        subprocess.run(
            [sys.executable, str(shared_publisher), "--source", str(pages_dir), "--bucket", os.environ.get("S3_PAGES_BUCKET", "pages-sites"), "--prefix", legacy_alias],
            check=True,
        )

    if os.environ.get("QA_PUBLISH_GITEA", "0") == "1" and bot_token:
        remote_res = publish_pages_branch(
            gitea_base_url=gitea_base_url,
            qa_repo=qa_repo,
            token=bot_token,
            out_dir=latest_dir,
            app_repo=app_repo,
            ontology_repo=ontology_repo,
            s3_bucket=s3_bucket,
            pages_base_url=pages_base_url,
            files_base_url=files_base_url,
            branch="pages",
            screenshot_retention_runs=15,
            dashboard_dist=dash_dist,
            s3_endpoint=s3_endpoint,
            s3_access_key=s3_access,
            s3_secret_key=s3_secret,
            **_github_kwargs(publish_pages_branch, github_export),
        )
        print("[qa-publish] Published orphan pages branch to pages.golos.casa:", json.dumps(remote_res))
    elif os.environ.get("QA_PUBLISH_GITEA", "0") == "1":
        print("[qa-publish] QA_PUBLISH_GITEA=1 but FACTORY_BOT_TOKEN is unset; skipped optional Gitea mirror.")

    if github_export is not None:
        # GitHub mode: mirror the authoritative GitHub projection built by
        # build_site_directory, NEVER the run directory's immutable legacy ledger.
        issues_file = pages_dir / "data" / "issues.json"
        if not issues_file.is_file():
            raise RuntimeError(f"GitHub projection issues.json was not written at {issues_file}")
    else:
        issues_file = (
            (latest_dir / "issues.json")
            if (latest_dir and (latest_dir / "issues.json").is_file())
            else (pages_dir / "data" / "issues.json")
        )
    if issues_file.is_file() and s3_access and s3_secret:
        resolve_ip = os.environ.get("S3_RESOLVE_HOST_IP", "10.1.0.89").strip()
        import hashlib

        sha256 = hashlib.sha256(issues_file.read_bytes()).hexdigest()
        curl_cmd = [
            "curl",
            "-fsS",
            "--max-time",
            "30",
            *(["--resolve", f"s3.golos.casa:443:{resolve_ip}"] if resolve_ip else []),
            "--aws-sigv4",
            "aws:amz:us-east-1:s3",
            "--user",
            f"{s3_access}:{s3_secret}",
            "-H",
            f"x-amz-content-sha256: {sha256}",
            "-H",
            "Content-Type: application/json",
            "-T",
            str(issues_file),
            f"{s3_endpoint.rstrip('/')}/{s3_bucket}/{qa_repo}/issues.json",
        ]
        rc = subprocess.run(curl_cmd, capture_output=True, text=True)
        if rc.returncode == 0:
            print(f"[qa-publish] Mirrored issues.json -> {s3_endpoint}/{s3_bucket}/{qa_repo}/issues.json")
        else:
            raise RuntimeError(f"S3 issues.json mirror failed (rc={rc.returncode}): {rc.stderr[:500]}")

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
