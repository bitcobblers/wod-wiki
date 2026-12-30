Identify the MR/PR or commit range being evaluated, list the changed files in `wod-wiki`, and confirm the ontology graph inventory is ready for alignment checking.

Then call `serge__factory__spec__advance_stage` with `nextStage: "graph"` and your intake summary (which deterministically triggers `graph:build`, `graph:validate`, `graph:diff`, and `publish-ontology-pages.sh`).
