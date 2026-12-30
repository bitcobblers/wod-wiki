---
displayName: Nightly Main Dogfood QA
stage: plan
triggers:
  - provider: schedule
    event: cron_fired
    schedule:
      name: nightly-dogfood
      cron: "0 7 * * *"
---
Run full `main` dogfood QA (`smoke`, `storybook`, `webkit` + 6 domain exploratory charters), synthesize root causes, and pause at `triage_signoff` if new defects are found.
