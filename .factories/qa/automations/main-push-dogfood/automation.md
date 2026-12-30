---
displayName: Main Push Full Dogfood QA
stage: plan
triggers:
  - provider: github
    event: push
    branch: main
  - provider: gitea
    event: push
    branch: main
---
Run full `main` dogfood QA (`smoke`, `storybook`, `webkit` + 6 domain exploratory charters), publish the updated QA Dashboard & run report to local artifacts and `https://pages.golos.casa/serge/wod-wiki-qa/`, synthesize root causes, and pause at `triage_signoff` if new defects are found.
