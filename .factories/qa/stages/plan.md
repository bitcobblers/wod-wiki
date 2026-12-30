Inspect the MR diff or target commit SHA, consult `/home/serge/Projects/wod-wiki-qa/assets/domains.md` and the ontology impact map (`/home/serge/Projects/wod-wiki/.factories/ontology/tooling/pages/graph-index.json`), and emit a concise TestPlan specifying:
1. Mode (`pr` smoke/E2E vs `main` full dogfood)
2. Impacted domains & Playwright specs
3. Open `qa-defect` issues to retest
4. Focused exploratory charters

Then immediately call `serge__factory__spec__advance_stage` with `nextStage: "execute"` and your TestPlan as `summary`.
