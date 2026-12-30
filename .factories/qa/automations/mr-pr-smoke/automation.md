---
displayName: MR PR Smoke & E2E QA
stage: plan
triggers:
  - provider: github
    event: pull_request_opened
  - provider: github
    event: pull_request_synchronize
---
Run MR-scoped QA (`mode: pr`, `--smoke`) on the incoming pull request diff and report pass/fail status with verified root causes for any failures.
