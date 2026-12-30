#!/usr/bin/env bash
# Deterministic Ontology Explorer & Graph Index publisher for Pi Roam Factory (`wod-wiki-ontology`).
# 1. Builds & validates the 5-level TypeScript Graph (`index.html` + `graph-index.json`) into `$ONTOLOGY_OUT_DIR`
#    so Pi Roam's internal artifact server (`/x/serge.factory/artifacts/...`) serves it immediately.
# 2. If `FACTORY_BOT_TOKEN` is configured in Pi Secrets, pushes `index.html` + `graph-index.json` directly
#    to the orphan `pages` branch on `$GITEA_BASE_URL/$ONTOLOGY_REPO.git` (`https://pages.golos.casa/wod-wiki/ontology/`)
#    WITHOUT triggering or relying on any Gitea Actions runner.
set -euo pipefail

REPO_ROOT="${FACTORY_REPO_ROOT:-/home/serge/Projects/wod-wiki}"
WORK_DIR="${FACTORY_WORK_DIR:-$REPO_ROOT}"
ONTOLOGY_DIR="${ONTOLOGY_REPO_DIR:-/home/serge/Projects/wod-wiki-ontology}"
OUT_DIR="${ONTOLOGY_OUT_DIR:-$REPO_ROOT/.factories/ontology/tooling/pages}"
GITEA_BASE_URL="${GITEA_BASE_URL:-https://git.golos.casa}"
ONTOLOGY_REPO="${ONTOLOGY_REPO:-wod-wiki/ontology}"

mkdir -p "$OUT_DIR"

cd "$ONTOLOGY_DIR"
bun run graph:validate -- --dev-repo "$WORK_DIR"
bun run graph:viewer -- --dev-repo "$WORK_DIR" --out-dir "$OUT_DIR"

echo "[ontology-publish] Built local Ontology Explorer:"
ls -lh "$OUT_DIR/index.html" "$OUT_DIR/graph-index.json"

# Primary delivery path: static S3 objects consumed by pages.golos.casa (no Gitea required).
python3 "$REPO_ROOT/.factories/scripts/publish-site-to-s3.py" \
  --source "$OUT_DIR" \
  --bucket "${S3_PAGES_BUCKET:-pages-sites}" \
  --prefix "${S3_SITE_PREFIX:-sites/${ONTOLOGY_REPO#/}}"

# Optional backwards-compatible Gitea Pages mirror, disabled by default.
if [ "${ONTOLOGY_PUBLISH_GITEA:-0}" = "1" ] && [ -n "${FACTORY_BOT_TOKEN:-}" ]; then
  TMP_PAGES="$(mktemp -d -t ontology-pages-XXXXXX)"
  trap 'rm -rf "$TMP_PAGES"' EXIT
  cp "$OUT_DIR/index.html" "$TMP_PAGES/index.html"
  cp "$OUT_DIR/graph-index.json" "$TMP_PAGES/graph-index.json"
  git -C "$TMP_PAGES" init -q
  git -C "$TMP_PAGES" checkout --orphan pages -q
  git -C "$TMP_PAGES" config user.name "factory-bot"
  git -C "$TMP_PAGES" config user.email "factory-bot@golos.casa"
  git -C "$TMP_PAGES" add index.html graph-index.json
  git -C "$TMP_PAGES" commit -q -m "chore(pages): publish 5-level Graph Explorer & index (${FACTORY_RUN_ID:-manual})"
  REMOTE_URL="${GITEA_BASE_URL%/}/${ONTOLOGY_REPO#/}.git"
  GIT_TERMINAL_PROMPT=0 git -C "$TMP_PAGES" \
    -c "http.extraHeader=Authorization: token ${FACTORY_BOT_TOKEN}" \
    push --force "$REMOTE_URL" pages:pages
  echo "[ontology-publish] Published orphan pages branch -> https://pages.golos.casa/${ONTOLOGY_REPO}/"
else
  echo "[ontology-publish] Optional Gitea mirror disabled (ONTOLOGY_PUBLISH_GITEA != 1); S3 publish complete."
fi
