# Architecture Decision Records

| ADR | Title | Status |
|---|---|---|
| [0001](0001-feed-seed-data-contract.md) | Feed seed data contract (publisher → engine) | Accepted |
| [0002](0002-feed-lifecycle.md) | Feed lifecycle in the app (consumer side) | Accepted |
| [0003](0003-timer-surface-tiers.md) | Timer surface tiers and session clock projection | Accepted |
| [0004](0004-playground-home-cold-boot.md) | Bundle-owned Home route | Accepted |
| [0005](0005-portable-data-and-distributed-feeds.md) | Portable data formats, publication visibility, and distributed feed planes | Accepted |
| [0006](0006-content-lifecycle-notebook-membership-and-scoped-overrides.md) | Content lifecycle, many-to-many notebook membership, and scoped property overrides | Accepted |
| [0007](0007-python-uv-ontology-validation.md) | Python/uv (`rdflib` + `pyshacl`) stack exception for ontology validation | Superseded by 0012 |
| [0008](0008-system-meta-ontology-and-slice-kinds.md) | System Meta-Ontology (`sys:`) and 4-Kind Sub-Ontology governance | Superseded by 0012 |
| [0009](0009-schedule-items-session-overlay-and-note-versioning.md) | Many-to-many schedule items, session overlay attribution, and versioned session notes | Accepted |
| [0010](0010-unified-notebook-workspace-and-three-plane-publishing.md) | Unified notebook workspace, note-type visibility consolidation, and three-plane feed publishing | Accepted |
| [0011](0011-layered-global-overrides-and-per-notebook-offline-feeds.md) | 4-layer global overrides and per-notebook offline feeds | Accepted |
| [0012](0012-five-level-typescript-graph-schema.md) | Five-level TypeScript graph schema & registry-derived index | Superseded by 0013 |
| [0013](0013-linkml-seven-layer-ontology.md) | Canonical 7-layer LinkML ontology (`ontology/schemas/*.yaml`) | Accepted |
| [0014](0014-markdown-scenario-expectations-and-qa-verification-alignment.md) | Markdown Scenario Expectations & QA Verification Alignment | Accepted |
| [0015](0015-principals-access-grants-and-scoped-storage.md) | Domain-neutral principals, directional access grants, scoped storage, and workspace package extraction | Accepted |
| [0016](0016-ontology-code-alignment-and-delivery-layer.md) | Unified 8-layer ontology alignment, zero-dangling graph compiler & delivery control plane | Accepted |

Each ADR details its domain models as YAML blocks with explicit
`depends_on` and `lifecycle` sections, followed by Markdown rationale.
