#!/usr/bin/env bash
# Deterministic QA dogfood runner for the wod-wiki-qa Pi Factory.
#
# Why this exists:
# - pi-roam-factory only injects piConfig.env and Pi Secrets into deterministic
#   steps, NOT into the worker session's bash shell. Exporting required env here
#   makes Route9 LLM access reliable for cron, webhook, and manual triggers alike.
# - `wod-qa-agent --repo-dir` uses that checkout's HEAD without switching it, so
#   we create an isolated per-run git worktree of $FACTORY_TARGET_REF (default
#   origin/main) and never touch the developer's working checkout.
# - DB conformance uses the repo's canonical Testcontainers script
#   (`bun scripts/test-db-containers.ts`, PostgreSQL + sqld in Docker) rather
#   than `wod_qa`'s legacy local-binary `initdb`/`sqld` runner (neither binary is
#   installed on this host). Results go to readiness/databases/.
# - WebKit cross-browser smoke runs inside the official Playwright Docker image
#   (`mcr.microsoft.com/playwright:v<version>-noble`, matching @playwright/test)
#   because the Omarchy/Arch host lacks Ubuntu WebKit shared libs (libicu74, flite).
#   Results go to readiness/webkit/, and `wod-qa-agent` runs Chromium suites
#   (`--suites smoke,storybook`) without overwriting those two folders.

# Snapshot self into a temp file before running so editing this script in place
# never shifts bash's read offset mid-run.
if [ "${_RUN_DOGFOOD_SNAPSHOT:-0}" != "1" ]; then
  SNAP="$(mktemp /tmp/run-dogfood-snapshot-XXXXXX.sh)"
  cp "$0" "$SNAP"
  chmod +x "$SNAP"
  _RUN_DOGFOOD_SNAPSHOT=1 RUN_DOGFOOD_SNAP="$SNAP" exec bash "$SNAP" "$@"
fi

set -uo pipefail
trap 'rm -f "${RUN_DOGFOOD_SNAP:-}"' EXIT

# Deterministically combine all four readiness suites (smoke, storybook, webkit,
# databases) into final-verdict.json. Preserves dogfood_status and the advisory
# has_open_critical / critical_issue_ids policy (criticals gate LED/PR reporting,
# not promote_eligible, matching wod_qa.finalizer). Missing or unreadable suite
# result.json files count as failing so incomplete coverage can never pass.
write_combined_verdict() {
  python3 - "$1" <<'PY'
import json
import os
import re
import sys

run_dir = os.path.abspath(sys.argv[1])
suite_order = ("smoke", "storybook", "webkit", "databases")
verdict_path = os.path.join(run_dir, "final-verdict.json")
verdict = {}
if os.path.isfile(verdict_path):
    with open(verdict_path, encoding="utf-8") as fh:
        loaded = json.load(fh)
        if isinstance(loaded, dict):
            verdict = loaded

passed_suites = []
failing_suites = []
for name in suite_order:
    result_path = os.path.join(run_dir, "readiness", name, "result.json")
    passed = False
    try:
        with open(result_path, encoding="utf-8") as fh:
            data = json.load(fh)
        passed = isinstance(data, dict) and data.get("passed") is True
    except (OSError, ValueError):
        passed = False
    (passed_suites if passed else failing_suites).append(name)

e2e_verdict = "failed" if failing_suites else "passed"
mode = str(verdict.get("mode") or os.environ.get("QA_MODE") or "main")
promote_eligible = mode == "main" and e2e_verdict == "passed"

verdict["e2e_verdict"] = e2e_verdict
verdict["passed_suites"] = passed_suites
verdict["failing_suites"] = failing_suites
verdict["promote_eligible"] = promote_eligible

has_open_critical = bool(verdict.get("has_open_critical"))
if e2e_verdict == "failed" or has_open_critical:
    verdict["led_status"] = "blocked" if mode == "main" else "failed"
elif promote_eligible:
    verdict["led_status"] = "blessed"
else:
    verdict["led_status"] = "passed"

comment = str(verdict.get("pr_comment_markdown") or "").strip()
if comment:
    e2e_line = (
        f"- **E2E Verdict:** `{e2e_verdict}` "
        f"(passed: {', '.join(passed_suites) or 'none'}; "
        f"failed: {', '.join(failing_suites) or 'none'})"
    )
    if re.search(r"(?m)^- \*\*E2E Verdict:\*\*.*$", comment):
        comment = re.sub(r"(?m)^- \*\*E2E Verdict:\*\*.*$", lambda _: e2e_line, comment, count=1)
    else:
        comment = f"{comment}\n{e2e_line}"
    if e2e_verdict == "failed":
        comment = re.sub(
            r"(?m)^## ✅ (WOD Wiki QA .*Report)$",
            r"## ⚠️ \1",
            comment,
            count=1,
        )
    verdict["pr_comment_markdown"] = comment

tmp_path = verdict_path + ".tmp"
with open(tmp_path, "w", encoding="utf-8") as fh:
    json.dump(verdict, fh, indent=2, ensure_ascii=False)
    fh.write("\n")
os.replace(tmp_path, verdict_path)

print(
    f"[run-dogfood] combined final-verdict: e2e_verdict={e2e_verdict} "
    f"passed={passed_suites} failing={failing_suites} "
    f"promote_eligible={promote_eligible} dogfood_status={verdict.get('dogfood_status')}"
)
PY
}

# Test/fixture entrypoint: rewrite final-verdict.json for a fixture run dir and exit.
if [ "${1:-}" = "--write-combined-verdict" ]; then
  if [ -z "${2:-}" ]; then
    echo "Usage: $0 --write-combined-verdict <run_dir>" >&2
    exit 2
  fi
  write_combined_verdict "$2"
  exit $?
fi

REPO_ROOT="${FACTORY_REPO_ROOT:-/home/serge/Projects/wod-wiki}"
TOOLING_DIR="${FACTORY_TOOLING_DIR:-$REPO_ROOT/.factories/qa/tooling}"
RUN_ID="${FACTORY_RUN_ID:-manual-$(date -u +%Y%m%d-%H%M%S)}"
TARGET_REF="${FACTORY_TARGET_REF:-${QA_TARGET_REF:-origin/main}}"
PR_NUMBER="${FACTORY_PR_NUMBER:-${PR_NUMBER:-}}"
MODE="${QA_MODE:-main}"
QA_REPO_DIR="${QA_REPO_DIR:-/home/serge/Projects/wod-wiki-qa}"
QA_AGENT="${QA_AGENT_BIN:-$QA_REPO_DIR/.venv/bin/wod-qa-agent}"
PR_UPDATER="${REPO_ROOT}/.factories/qa/scripts/update-github-pr.py"
RUN_DIR="$TOOLING_DIR/runs/$RUN_ID"
WT_DIR="$TOOLING_DIR/worktrees/checkout-$RUN_ID"
DB_DIR="$RUN_DIR/readiness/databases"
WK_DIR="$RUN_DIR/readiness/webkit"

export PATH="$TOOLING_DIR/platform-tools:$HOME/.local/share/mise/shims:$HOME/.local/bin:$PATH"
if [ -z "${ADB_SERIAL:-}" ] && command -v adb >/dev/null 2>&1; then
  ADB_SERIAL="$(adb devices 2>/dev/null | awk 'NR>1 && $2=="device" {print $1; exit}')"
  [ -n "$ADB_SERIAL" ] && export ADB_SERIAL
fi
export PLAYWRIGHT_BROWSERS_PATH="$TOOLING_DIR/playwright-browsers"
# Ensure Chromium from the default cache is also visible under PLAYWRIGHT_BROWSERS_PATH
# (tooling dir was seeded with WebKit only).
for bdir in "$HOME/.cache/ms-playwright"/chromium-* "$HOME/.cache/ms-playwright"/chromium_headless_shell-*; do
  [ -d "$bdir" ] || continue
  bname="$(basename "$bdir")"
  [ -e "$PLAYWRIGHT_BROWSERS_PATH/$bname" ] || ln -s "$bdir" "$PLAYWRIGHT_BROWSERS_PATH/$bname" 2>/dev/null || true
done

export ROUTE9_KEY_FILE="${ROUTE9_KEY_FILE:-$HOME/.config/wod-qa/route9_api_key}"
export S3_ENDPOINT="${S3_ENDPOINT:-http://127.0.0.1:9100}"
export S3_QA_BUCKET="${S3_QA_BUCKET:-qa-artifacts}"

# Load RustFS credentials for wod-qa-agent upload_all (without printing them).
RUSTFS_ENV="${RUSTFS_ENV_FILE:-/home/serge/Projects/local-setup/stacks/rustfs/.env}"
if [ -f "$RUSTFS_ENV" ]; then
  while IFS='=' read -r k v; do
    case "$k" in
      RUSTFS_ACCESS_KEY)
        v="${v%\"}"; v="${v#\"}"; S3_ACCESS_KEY="$v" ;;
      RUSTFS_SECRET_KEY)
        v="${v%\"}"; v="${v#\"}"; S3_SECRET_KEY="$v" ;;
    esac
  done < "$RUSTFS_ENV"
  export S3_ACCESS_KEY="${S3_ACCESS_KEY:-}" S3_SECRET_KEY="${S3_SECRET_KEY:-}"
fi

mkdir -p "$DB_DIR" "$WK_DIR" "$TOOLING_DIR/worktrees"
rm -f "$RUN_DIR/.runner-done"

write_result() {
  python3 - "$1" "$2" "$3" "$4" "$5" <<'PY'
import datetime, json, sys
out, suite, sha, rc, target = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5]
json.dump({
    "suite": suite,
    "sha": sha,
    "run_id": f"{suite}-{sha[:7]}",
    "target": target,
    "exit_code": rc,
    "passed": rc == 0,
    "finished_at": datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z"),
}, open(out, "w"), indent=2)
PY
}

echo "=== [run-dogfood] run_id=$RUN_ID mode=$MODE target_ref=$TARGET_REF ==="
echo "PLAYWRIGHT_BROWSERS_PATH=$PLAYWRIGHT_BROWSERS_PATH"
if [ ! -s "$ROUTE9_KEY_FILE" ]; then
  echo "FATAL: ROUTE9_KEY_FILE missing or empty at $ROUTE9_KEY_FILE" >&2
  echo "setup_failed:route9_key_file_missing" > "$RUN_DIR/.runner-done"
  exit 2
fi

# Fast preflight: verify Chromium executable and Docker daemon before creating worktree.
if ! find -L "$PLAYWRIGHT_BROWSERS_PATH" -maxdepth 4 -type f -name 'chrome-headless-shell' -executable 2>/dev/null | grep -q .; then
  echo "FATAL: chrome-headless-shell executable not found under $PLAYWRIGHT_BROWSERS_PATH" >&2
  echo "setup_failed:missing_chromium_headless_shell" > "$RUN_DIR/.runner-done"
  exit 2
fi
if ! docker info >/dev/null 2>&1; then
  echo "FATAL: Docker daemon is not reachable (required for Testcontainers DB + WebKit container)" >&2
  echo "setup_failed:docker_unavailable" > "$RUN_DIR/.runner-done"
  exit 2
fi

# Prune stale checkout worktrees from prior runs (older than 24h).
for old in $(find "$TOOLING_DIR/worktrees" -maxdepth 1 -mindepth 1 -type d -name 'checkout-*' -mtime +1 2>/dev/null); do
  git -C "$REPO_ROOT" worktree remove --force "$old" >/dev/null 2>&1 || rm -rf "$old"
done
git -C "$REPO_ROOT" worktree prune >/dev/null 2>&1 || true

git -C "$REPO_ROOT" fetch origin main --quiet >/dev/null 2>&1 || true
RESOLVED_SHA="$(git -C "$REPO_ROOT" rev-parse "$TARGET_REF^{commit}" 2>/dev/null)" || {
  echo "FATAL: cannot resolve target ref $TARGET_REF" >&2
  echo "setup_failed:invalid_ref" > "$RUN_DIR/.runner-done"
  exit 2
}
BASE_SHA="$(git -C "$REPO_ROOT" rev-parse 'origin/main~20' 2>/dev/null || echo "$RESOLVED_SHA")"

if ! git -C "$REPO_ROOT" worktree add --detach "$WT_DIR" "$RESOLVED_SHA" > "$RUN_DIR/worktree-setup.log" 2>&1; then
  cat "$RUN_DIR/worktree-setup.log" >&2
  echo "setup_failed:worktree_add" > "$RUN_DIR/.runner-done"
  exit 2
fi

# Mark GitHub PR as actively testing (qa-testing label + pending commit status).
if [ -n "$PR_NUMBER" ] && [ -f "$PR_UPDATER" ]; then
  python3 "$PR_UPDATER" --phase start --pr "$PR_NUMBER" --sha "$RESOLVED_SHA" || true
fi

echo "=== [run-dogfood] bun install in isolated worktree $WT_DIR ==="
if ! (cd "$WT_DIR" && bun install --frozen-lockfile) > "$RUN_DIR/bun-install.log" 2>&1; then
  tail -40 "$RUN_DIR/bun-install.log" >&2
  echo "setup_failed:bun_install" > "$RUN_DIR/.runner-done"
  exit 2
fi

# 1. DB conformance via repo Testcontainers (Postgres + libSQL in Docker).
echo "=== [run-dogfood] Running Testcontainers DB conformance ==="
DB_RC=0
(cd "$WT_DIR" && bun scripts/test-db-containers.ts) > "$DB_DIR/suite.log" 2>&1 || DB_RC=$?
echo "=== EXIT CODE: $DB_RC ===" >> "$DB_DIR/suite.log"
write_result "$DB_DIR/result.json" databases "$RESOLVED_SHA" "$DB_RC" "testcontainers(postgres:16-alpine + libsql sqld)"
echo "=== [run-dogfood] Testcontainers DB exit_code=$DB_RC ==="
tail -6 "$DB_DIR/suite.log"

# 2. WebKit cross-browser smoke inside official Playwright Docker image (rootless host-lib solution).
PW_VERSION="$(node -e "console.log(require('$WT_DIR/node_modules/@playwright/test/package.json').version)" 2>/dev/null || echo '1.62.1')"
PW_IMAGE="mcr.microsoft.com/playwright:v${PW_VERSION}-noble"
WK_PORT="$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')"

echo "=== [run-dogfood] Building app preview for containerized WebKit ==="
WK_RC=0
if ! (cd "$WT_DIR" && bun run build:app) > "$WK_DIR/build-app.log" 2>&1; then
  WK_RC=1
  echo "bun run build:app failed before WebKit run (see build-app.log)" >> "$WK_DIR/suite.log"
else
  (cd "$WT_DIR/apps/playground" && setsid env VITE_NO_HTTPS=1 bun run preview --port "$WK_PORT" --strictPort --host 127.0.0.1) > "$WK_DIR/preview-server.log" 2>&1 &
  PV_PID=$!
  cleanup_preview() {
    kill -- -"$PV_PID" >/dev/null 2>&1 || true
    pkill -P "$PV_PID" >/dev/null 2>&1 || true
    kill "$PV_PID" >/dev/null 2>&1 || true
  }
  trap 'cleanup_preview; rm -f "${RUN_DOGFOOD_SNAP:-}"' EXIT
  for _ in $(seq 1 40); do
    curl -sf -o /dev/null "http://127.0.0.1:$WK_PORT/" && break
    sleep 1
  done
  echo "=== [run-dogfood] Running WebKit smoke in $PW_IMAGE (preview on 127.0.0.1:$WK_PORT) ==="
  (cd "$WT_DIR" && timeout 600 docker run --rm --network host --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -v "$WT_DIR:$WT_DIR" -v "$RUN_DIR:$RUN_DIR" -w "$WT_DIR" \
    -e E2E_APP_URL="http://127.0.0.1:$WK_PORT" -e VITE_NO_HTTPS=1 \
    -e JUNIT_OUTPUT_FILE="$WK_DIR/webkit-junit.xml" \
    "$PW_IMAGE" node node_modules/@playwright/test/cli.js test --config playwright.webkit.config.ts --reporter=list,junit) > "$WK_DIR/suite.log" 2>&1 || WK_RC=$?
  cleanup_preview
  trap 'rm -f "${RUN_DOGFOOD_SNAP:-}"' EXIT
fi
echo "=== EXIT CODE: $WK_RC ===" >> "$WK_DIR/suite.log"
write_result "$WK_DIR/result.json" webkit "$RESOLVED_SHA" "$WK_RC" "$PW_IMAGE"
echo "=== [run-dogfood] WebKit container exit_code=$WK_RC ==="
tail -8 "$WK_DIR/suite.log"

# 3. Main dogfood: Chromium smoke + storybook + LLM planner/synthesizer + 7 dogfood domains (incl. casting + USB Android TV, 300s per domain).
echo "=== [run-dogfood] Running wod-qa-agent (smoke,storybook${QA_SKIP_DOGFOOD:+ [skip-dogfood]}) ==="
AGENT_EXTRA_ARGS=()
if [ -n "$PR_NUMBER" ]; then
  AGENT_EXTRA_ARGS+=(--pr "$PR_NUMBER")
fi
if [ "${QA_SKIP_DOGFOOD:-0}" = "1" ]; then
  AGENT_EXTRA_ARGS+=(--skip-dogfood)
fi
AGENT_RC=0
(cd "$WT_DIR" && "$QA_AGENT" \
  --mode "$MODE" \
  --sha "$RESOLVED_SHA" \
  --base-sha "$BASE_SHA" \
  --suites smoke,storybook \
  --local-preview \
  --skip-install \
  --repo-dir "$WT_DIR" \
  --out-dir "$RUN_DIR" \
  --domain-timeout 300 \
  --suite-timeout 900 \
  "${AGENT_EXTRA_ARGS[@]}") > "$RUN_DIR/wod-qa-agent.log" 2>&1 || AGENT_RC=$?

echo "=== [run-dogfood] wod-qa-agent exit_code=$AGENT_RC ==="
grep -E 'TestPlan ready|Running Playwright suite|Domain .* failed|Domain .* timed out|Finished wod-qa-agent|using deterministic fallback' "$RUN_DIR/wod-qa-agent.log" | tail -25 || true

# Link runs/latest to this run directory locally (does not publish the dashboard).
if [ ! -e "$TOOLING_DIR/runs/latest" ] || [ -L "$TOOLING_DIR/runs/latest" ]; then
  ln -sfn "$RUN_ID" "$TOOLING_DIR/runs/latest"
fi

# Deterministically rewrite final-verdict.json across all 4 readiness suites BEFORE
# updating GitHub PR labels/status/comment so PR reporting uses the combined verdict.
# Fail closed: never publish/update PR status from an unverified/partial verdict.
if ! write_combined_verdict "$RUN_DIR"; then
  echo "FATAL: failed to write combined final-verdict.json; skipping PR update" >&2
  echo "verdict_write_failed" > "$RUN_DIR/.runner-done"
  exit 1
fi

python3 - "$RUN_DIR" "$DB_RC" "$WK_RC" "$AGENT_RC" <<'PY'
import glob, json, os, sys
run_dir, db_rc, wk_rc, agent_rc = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4])
print("\n=== Combined suite result.json summary (incl. Testcontainers DB + Docker WebKit) ===")
for p in sorted(glob.glob(os.path.join(run_dir, "readiness", "*", "result.json"))):
    d = json.load(open(p))
    print(f"  {d['suite']}: passed={d['passed']} exit_code={d['exit_code']}")
verdict_fp = os.path.join(run_dir, "final-verdict.json")
if os.path.isfile(verdict_fp):
    v = json.load(open(verdict_fp))
    print("  combined final-verdict.json (all 4 suites + dogfood):", {k: v.get(k) for k in ["e2e_verdict", "dogfood_status", "promote_eligible", "has_open_critical", "findings_count", "failing_suites", "passed_suites"]})
PY

# Update GitHub PR labels (qa-pass / qa-failed), commit status, and QA report comment
# from the combined final-verdict.json (not Chromium-only suites).
if [ -n "$PR_NUMBER" ] && [ -f "$PR_UPDATER" ]; then
  PR_UPDATE_RC=0
  python3 "$PR_UPDATER" --phase finish --pr "$PR_NUMBER" --sha "$RESOLVED_SHA" --run-dir "$RUN_DIR" || PR_UPDATE_RC=$?
  if [ "$PR_UPDATE_RC" -ne 0 ]; then
    echo "WARNING: update-github-pr.py finish failed with exit_code=$PR_UPDATE_RC (PR labels/status may need manual update)" >&2
  fi
fi

echo "done" > "$RUN_DIR/.runner-done"
# Always exit 0 on a completed harness run so the worker advances to synthesize;
# QA failures are carried in result.json / final-verdict.json for the verdict.
exit 0
