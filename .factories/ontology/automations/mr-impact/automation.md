---
displayName: MR / Main Ontology Impact & Explorer Refresh
triggers:
  - provider: github
    event: pull_request_opened
  - provider: github
    event: pull_request_synchronize
  - provider: github
    event: push
    branch: main
---
Analyze ontology alignment and multi-hop change impact for the incoming MR or `main` commit, and flag any graph drift or impacted QA domains.
