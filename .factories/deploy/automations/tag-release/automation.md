---
displayName: Tag Release Deploy (v*)
stage: prepare
triggers:
  - provider: github
    event: tag_pushed
    tag: "v*"
---
Prepare, build preview, pause at `release_signoff` gate, and deploy the tagged `v*` release with post-deploy verification.
