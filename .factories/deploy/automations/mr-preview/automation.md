---
displayName: MR Preview Build
stage: prepare
triggers:
  - provider: github
    event: pull_request_opened
  - provider: github
    event: pull_request_synchronize
---
Validate types and build an MR preview bundle for human inspection (stops after `preview` unless promoted).
