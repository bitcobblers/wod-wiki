#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# WOD Wiki 7-Layer LinkML Ontology validation gate.
#
# Uses `uv run --with linkml` (no checked-in venv; see ADR-0007 heritage and
# ADR-0013) to:
#   1. Exercise every generator (gen-json-schema, gen-typescript, gen-pydantic,
#      gen-erdiagram) against the root manifest into a mktemp scratch dir that
#      is cleaned up on exit — generated artifacts are NEVER committed.
#   2. linkml-validate ontology/data/*.yaml and ontology/examples/valid/*.yaml
#      (must pass, exit 0).
#   3. linkml-validate ontology/examples/invalid/*.yaml (must FAIL with
#      non-zero exit so constraints are proven active).
#
# Run: bash ontology/validate.sh
# ---------------------------------------------------------------------------
set -euo pipefail

ONTOLOGY_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_MANIFEST="$ONTOLOGY_DIR/schemas/wod_ontology.yaml"

SCRATCH="$(mktemp -d)"
trap 'rm -rf "$SCRATCH"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

echo "== Stage 1: generator gate (scratch dir: $SCRATCH) =="
uv run --with linkml gen-json-schema  "$ROOT_MANIFEST" > "$SCRATCH/wod_ontology.schema.json" \
  || fail "gen-json-schema"
uv run --with linkml gen-typescript   "$ROOT_MANIFEST" > "$SCRATCH/wod_ontology.d.ts" \
  || fail "gen-typescript"
uv run --with linkml gen-pydantic     "$ONTOLOGY_DIR/schemas/qa.yaml" > "$SCRATCH/qa_pydantic.py" \
  || fail "gen-pydantic (wod-wiki/qa contract)"
uv run --with linkml gen-erdiagram    "$ROOT_MANIFEST" > "$SCRATCH/wod_ontology.er" \
  || fail "gen-erdiagram"
echo "gen-json-schema, gen-typescript, gen-pydantic, gen-erdiagram: OK"

echo
echo "== Stage 2: positive validation (data + valid examples) =="
# Each curated data file validates against the sub-schema owning its tree root.
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/architecture_code.yaml" \
  "$ONTOLOGY_DIR/data/architecture.yaml" || fail "data/architecture.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/workflow.yaml" \
  "$ONTOLOGY_DIR/data/workflows.yaml" || fail "data/workflows.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/view.yaml" \
  "$ONTOLOGY_DIR/data/view_bindings.yaml" || fail "data/view_bindings.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/delivery.yaml" \
  "$ONTOLOGY_DIR/data/delivery.yaml" || fail "data/delivery.yaml"

# Valid examples must validate clean against their domain sub-schema.
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/domain/core.yaml" \
  "$ONTOLOGY_DIR/examples/valid/tabata-session.yaml" || fail "examples/valid/tabata-session.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/domain/lang_engine.yaml" \
  "$ONTOLOGY_DIR/examples/valid/tabata-observations.yaml" || fail "examples/valid/tabata-observations.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/domain/app_wql.yaml" \
  "$ONTOLOGY_DIR/examples/valid/notebook.yaml" || fail "examples/valid/notebook.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/qa.yaml" \
  "$ONTOLOGY_DIR/examples/valid/unified-qa-bridge.yaml" || fail "examples/valid/unified-qa-bridge.yaml"
uv run --with linkml linkml-validate -s "$ONTOLOGY_DIR/schemas/qa.yaml" \
  "$ONTOLOGY_DIR/examples/valid/qa-scenario-expectations.yaml" || fail "examples/valid/qa-scenario-expectations.yaml"
echo "positive fixtures: OK"

echo
echo "== Stage 3: negative validation (invalid examples MUST fail) =="
assert_fails() {
  local schema="$1" file="$2"
  if uv run --with linkml linkml-validate -s "$schema" "$file" > "$SCRATCH/neg.log" 2>&1; then
    fail "$file validated clean — constraints have gone soft. See $SCRATCH/neg.log"
  fi
  echo "  $file correctly rejected"
}
assert_fails "$ONTOLOGY_DIR/schemas/domain/core.yaml"   "$ONTOLOGY_DIR/examples/invalid/broken-session.yaml"
assert_fails "$ONTOLOGY_DIR/schemas/domain/app_wql.yaml" "$ONTOLOGY_DIR/examples/invalid/broken-notebook.yaml"
assert_fails "$ONTOLOGY_DIR/schemas/qa.yaml"             "$ONTOLOGY_DIR/examples/invalid/broken-bridge.yaml"
assert_fails "$ONTOLOGY_DIR/schemas/qa.yaml"             "$ONTOLOGY_DIR/examples/invalid/broken-qa-scenario.yaml"
assert_fails "$ONTOLOGY_DIR/schemas/delivery.yaml"       "$ONTOLOGY_DIR/examples/invalid/broken-delivery.yaml"

echo
echo "ontology validation: ALL GREEN"
