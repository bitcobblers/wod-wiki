#!/usr/bin/env python3
"""Focused stdlib tests for QA factory verdict combination and GitHub issue publish.

Run directly (no external deps, browsers, Docker, or network required):
    python3 .factories/qa/scripts/test_qa_lifecycle.py
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

SCRIPTS_DIR = Path(__file__).resolve().parent
RUN_DOGFOOD = SCRIPTS_DIR / "run-dogfood.sh"
PUBLISH_SCRIPT = SCRIPTS_DIR / "publish-qa-deliverables.py"
SUITES = ("smoke", "storybook", "webkit", "databases")


class CombinedVerdictTests(unittest.TestCase):
    def _run_fixture(self, *, mode="main", results=None, has_critical=False, dogfood_status="complete"):
        with tempfile.TemporaryDirectory(prefix="qa-verdict-") as td:
            run_dir = Path(td)
            results = results if results is not None else {s: True for s in SUITES}
            for name, passed in results.items():
                if passed is None:
                    continue
                sdir = run_dir / "readiness" / name
                sdir.mkdir(parents=True, exist_ok=True)
                (sdir / "result.json").write_text(
                    json.dumps({"suite": name, "passed": passed, "exit_code": 0 if passed else 1}),
                    encoding="utf-8",
                )
            verdict = {
                "mode": mode,
                "e2e_verdict": "passed",
                "dogfood_status": dogfood_status,
                "has_open_critical": has_critical,
                "critical_issue_ids": ["GH-10"] if has_critical else [],
                "promote_eligible": False,
                "passed_suites": ["smoke", "storybook"],
                "failing_suites": [],
                "pr_comment_markdown": (
                    "<!-- wod-wiki-qa-agent -->\n## ✅ WOD Wiki QA Agent Report\n\n"
                    "- **E2E Verdict:** `passed` (passed: smoke, storybook; failed: none)\n"
                    "- **Dogfood:** `complete`"
                ),
            }
            (run_dir / "final-verdict.json").write_text(json.dumps(verdict), encoding="utf-8")
            proc = subprocess.run(
                ["bash", str(RUN_DOGFOOD), "--write-combined-verdict", str(run_dir)],
                capture_output=True,
                text=True,
            )
            self.assertEqual(proc.returncode, 0, proc.stderr)
            return json.loads((run_dir / "final-verdict.json").read_text(encoding="utf-8"))

    def test_all_four_suites_pass(self):
        v = self._run_fixture()
        self.assertEqual(v["e2e_verdict"], "passed")
        self.assertEqual(v["passed_suites"], list(SUITES))
        self.assertEqual(v["failing_suites"], [])
        self.assertTrue(v["promote_eligible"])
        self.assertEqual(v["dogfood_status"], "complete")

    def test_webkit_failure_overrides_chromium_pass(self):
        v = self._run_fixture(results={"smoke": True, "storybook": True, "webkit": False, "databases": True})
        self.assertEqual(v["e2e_verdict"], "failed")
        self.assertEqual(v["failing_suites"], ["webkit"])
        self.assertFalse(v["promote_eligible"])
        self.assertIn("failed: webkit", v["pr_comment_markdown"])
        self.assertIn("## ⚠️", v["pr_comment_markdown"])
        self.assertEqual(v["led_status"], "blocked")

    def test_missing_databases_result_fails_closed(self):
        v = self._run_fixture(results={"smoke": True, "storybook": True, "webkit": True, "databases": None})
        self.assertEqual(v["e2e_verdict"], "failed")
        self.assertEqual(v["failing_suites"], ["databases"])
        self.assertFalse(v["promote_eligible"])

    def test_advisory_critical_policy_preserved(self):
        v = self._run_fixture(has_critical=True, dogfood_status="partial")
        self.assertTrue(v["has_open_critical"])
        self.assertTrue(v["promote_eligible"])
        self.assertEqual(v["dogfood_status"], "partial")
        self.assertEqual(v["led_status"], "blocked")

    def test_pr_mode_not_promote_eligible(self):
        v = self._run_fixture(mode="pr")
        self.assertEqual(v["e2e_verdict"], "passed")
        self.assertFalse(v["promote_eligible"])
        self.assertEqual(v["led_status"], "passed")

    def test_runner_fails_closed_before_pr_update(self):
        src = RUN_DOGFOOD.read_text(encoding="utf-8")
        guard = 'if ! write_combined_verdict "$RUN_DIR"; then'
        self.assertIn(guard, src)
        guard_pos = src.index(guard)
        pr_finish_pos = src.index('python3 "$PR_UPDATER" --phase finish')
        block = src[guard_pos:pr_finish_pos]
        self.assertIn("verdict_write_failed", block)
        self.assertIn("exit 1", block)
        # Combined verdict rewrite must also happen before the PR updater invocation.
        self.assertLess(guard_pos, pr_finish_pos)
        # Missing required arg exits non-zero from the CLI entrypoint too.
        proc = subprocess.run(["bash", str(RUN_DOGFOOD), "--write-combined-verdict"], capture_output=True)
        self.assertNotEqual(proc.returncode, 0)


class PublishGithubProjectionTests(unittest.TestCase):
    def _make_fake_qa_repo(self, root: Path, *, sync_rc: int = 0, curl_rc: int = 0):
        qa_repo = root / "qa-repo"
        (qa_repo / "scripts").mkdir(parents=True)
        (qa_repo / "src" / "wod_qa").mkdir(parents=True)
        (qa_repo / "src" / "wod_qa" / "__init__.py").write_text("", encoding="utf-8")
        # Stub pages_publisher writes GitHub projection to data/issues.json and legacy issues.json to out_dir
        # (mirroring real pages_publisher.py github_mode behavior where out_dir/issues.json stays legacy).
        (qa_repo / "src" / "wod_qa" / "pages_publisher.py").write_text(
            "import json\n"
            "def build_site_directory(site_dir, out_dir=None, **kwargs):\n"
            "    import pathlib\n"
            "    d = pathlib.Path(site_dir) / 'data'\n"
            "    d.mkdir(parents=True, exist_ok=True)\n"
            "    doc = {'source': 'github-projection' if kwargs.get('github_issues_path') or not kwargs.get('offline_issues') else 'legacy', 'issues': [{'key': 'GH-99'}]}\n"
            "    (d / 'issues.json').write_text(json.dumps(doc))\n"
            "    return {'latest_run_id': 'run-1'}, [], doc['issues']\n"
            "def publish_pages_branch(**kwargs):\n"
            "    return {'ok': True}\n",
            encoding="utf-8",
        )
        (qa_repo / "scripts" / "sync-github-issues.py").write_text(
            "import json, pathlib, sys\n"
            f"sys.exit({sync_rc}) if {sync_rc} != 0 else None\n"
            "args = sys.argv[1:]\n"
            "if '--export' in args:\n"
            "    p = pathlib.Path(args[args.index('--export') + 1])\n"
            "    p.parent.mkdir(parents=True, exist_ok=True)\n"
            "    p.write_text(json.dumps({'issues': [{'number': 99, 'state': 'open'}]}))\n",
            encoding="utf-8",
        )

        fake_repo_root = root / "app-repo"
        s3_script = fake_repo_root / ".factories" / "scripts" / "publish-site-to-s3.py"
        s3_script.parent.mkdir(parents=True)
        s3_script.write_text("import sys\nsys.exit(0)\n", encoding="utf-8")

        bin_dir = root / "bin"
        bin_dir.mkdir()
        fake_curl = bin_dir / "curl"
        fake_curl.write_text(
            "#!/usr/bin/env bash\n"
            "out=\"\"\n"
            "prev=\"\"\n"
            "for a in \"$@\"; do\n"
            "  if [ \"$prev\" = \"-T\" ]; then out=\"$a\"; fi\n"
            "  prev=\"$a\"\n"
            "done\n"
            "echo \"$out\" >> \"$FAKE_CURL_FILES\"\n"
            "cat \"$out\" >> \"$FAKE_CURL_PAYLOAD\"\n"
            f"exit {curl_rc}\n",
            encoding="utf-8",
        )
        fake_curl.chmod(0o755)
        return qa_repo, fake_repo_root, bin_dir

    def _run_publish(self, *, offline: bool = False, sync_rc: int = 0, curl_rc: int = 0):
        with tempfile.TemporaryDirectory(prefix="qa-pub-") as td:
            root = Path(td)
            qa_repo, app_root, bin_dir = self._make_fake_qa_repo(root, sync_rc=sync_rc, curl_rc=curl_rc)
            runs_root = app_root / ".factories" / "qa" / "tooling" / "runs"
            run_dir = runs_root / "run-1"
            run_dir.mkdir(parents=True)
            (run_dir / "final-verdict.json").write_text("{}", encoding="utf-8")
            # Immutable legacy run ledger that must NOT be mirrored in GitHub mode.
            (run_dir / "issues.json").write_text(json.dumps({"source": "legacy-ledger-sentinel"}), encoding="utf-8")
            os.symlink("run-1", runs_root / "latest")

            curl_files = root / "curl-files.txt"
            curl_payload = root / "curl-payload.json"
            env = dict(os.environ)
            env.update(
                {
                    "QA_REPO_DIR": str(qa_repo),
                    "FACTORY_REPO_ROOT": str(app_root),
                    "QA_OUT_ROOT": str(runs_root),
                    "QA_GITHUB_REPO": "bitcobblers/wod-wiki",
                    "S3_ACCESS_KEY": "test-ak",
                    "S3_SECRET_KEY": "test-sk",
                    "RUSTFS_ENV_FILE": str(root / "nonexistent-rustfs.env"),
                    "PATH": f"{bin_dir}:{env.get('PATH', '')}",
                    "FAKE_CURL_FILES": str(curl_files),
                    "FAKE_CURL_PAYLOAD": str(curl_payload),
                }
            )
            if offline:
                env["QA_GITHUB_SYNC"] = "0"
            else:
                env.pop("QA_GITHUB_SYNC", None)

            proc = subprocess.run(
                [sys.executable, str(PUBLISH_SCRIPT)],
                env=env,
                capture_output=True,
                text=True,
            )
            files = curl_files.read_text().splitlines() if curl_files.exists() else []
            payload = curl_payload.read_text() if curl_payload.exists() else ""
            return proc, files, payload

    def test_github_mode_mirrors_projection_not_legacy_run_ledger(self):
        proc, files, payload = self._run_publish(offline=False)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(files), 1)
        self.assertTrue(files[0].endswith("/tooling/pages/data/issues.json"), files[0])
        self.assertNotIn("legacy-ledger-sentinel", payload)
        self.assertIn("github-projection", payload)

    def test_offline_mode_mirrors_legacy_run_ledger(self):
        proc, files, payload = self._run_publish(offline=True)
        self.assertEqual(proc.returncode, 0, proc.stderr)
        self.assertEqual(len(files), 1)
        self.assertTrue(files[0].endswith("/runs/run-1/issues.json"), files[0])
        self.assertIn("legacy-ledger-sentinel", payload)

    def test_sync_export_failure_propagates_and_skips_publish(self):
        proc, files, _ = self._run_publish(sync_rc=7)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("rc=7", proc.stderr)
        self.assertEqual(files, [])

    def test_s3_mirror_failure_not_swallowed(self):
        proc, files, _ = self._run_publish(curl_rc=22)
        self.assertNotEqual(proc.returncode, 0)
        self.assertIn("S3 issues.json mirror failed", proc.stderr)
        self.assertEqual(len(files), 1)


if __name__ == "__main__":
    unittest.main(verbosity=2)
