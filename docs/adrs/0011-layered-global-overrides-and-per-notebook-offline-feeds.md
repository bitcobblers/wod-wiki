# ADR 0011: 4-Layer Global Overrides and Per-Notebook Offline Feeds

**Status:** Accepted
**Date:** 2026-12-07
**Amends:** [ADR 0002](0002-feed-lifecycle.md), [ADR 0005](0005-portable-data-and-distributed-feeds.md), [ADR 0006](0006-content-lifecycle-notebook-membership-and-scoped-overrides.md)

## Context

Dogfooding and UX critique of the distributed Notebook and Property Override architecture uncovered four structural disconnects:

1. **Inverted Override Precedence & Opaque Stacking**: `resolveScopedPropertyCatalog` defaulted to `'source-first'`, causing user personal overrides in `notebook/custom` to lose whenever a workout belonged to a subscribed Feed or user Notebook. Meanwhile, users had no visibility into which layer (`Default`, `Feed Notebook`, `User Notebook`, `Global`) supplied a given Effort, Equipment, or Tag definition, nor any way to opt a specific Notebook into author-prescribed rules (`'notebook-first'`).
2. **Split Customization Metaphors (`-custom` Forking vs Canonical Overrides)**: Directly editing a built-in Default Effort or Equipment silently auto-cloned `<slug>-custom` and navigated away, contradicting canonical-slug overrides (`ADR 0006`), while `EquipmentDetailPage` left `?notebook=` scoping unwired and `TagsPage` lacked scoped overrides altogether.
3. **Missing Overrides in `index-only` Feeds**: Default `index-only` feed subscriptions returned after fetching `NotebookIndex` records without downloading or ingesting the feed's Effort, Equipment, or Tag overrides, so workouts opened on demand executed without the feed author's rules. Conversely, full feeds stamped feed-wide overrides onto unrelated notebooks and failed to clean up overrides on single-notebook unsubscribe.
4. **Conflated Subscription & Offline Availability**: Offline storage was configured all-or-nothing per Feed rather than per Notebook, `+ Subscribe & Download Offline` subscribed `index-only` without fetching offline chunks, and `index-only` feeds were skipped during update checks.

## Decision

1. **4-Layer Property Inheritance (`global-first` Default + Per-Notebook Opt-In)**:
   - Property resolution (`effort`, `equipment`, `tag`, `tag-type`) layers strictly bottom-to-top on the canonical `slug`:
     1. **Layer 0 — WOD Wiki Defaults** (`notebook/defaults`, read-only)
     2. **Layer 1 — Subscribed Feed / Notebook** (`feed:<id>` and `notebook/<feed-slug>`, read-only)
     3. **Layer 2 — User Notebook** (`notebook/<user-slug>`, writable, travels with Notebook on publish)
     4. **Layer 3 — My Global Overrides** (`notebook/custom`, alias `'global'`, writable, applies across all Notebooks)
   - Default precedence is `'global-first'` (Layer 3 wins so the athlete's personal metric and tag processing system applies uniformly).
   - A persisted per-Notebook preference (`NotebookRulePreference` in `meta['notebook:rule-precedence']`) allows opting individual Notebooks into `'notebook-first'` (author's Layer 1/2 rules beat Layer 3), surfaced with an explicit *"Shadowing `<Notebook>` rule"* indicator.
   - `ResolvedScopedCatalog` exposes `layersByKey` and `shadowedByKey` so UI, editor, runtime, and agent tools share one transparent stack.

2. **Canonical-Slug Editing Without Silent `-custom` Auto-Cloning**:
   - Read-only layers (`Default` and `Subscribed Feed Notebook`) never auto-fork `<slug>-custom` on keystroke.
   - Property Note detail surfaces (`Effort`, `Equipment`, `Tag`) share a unified **Property Layer Strip** to inspect inherited layers and explicitly create/edit a **Global Override** or **Notebook Override** on the canonical slug, with **Duplicate as new…** reserved as an explicit secondary action.
   - Existing user-authored `*-custom` notes remain readable, editable, and deletable.

3. **Per-Notebook Feed Overrides & Safe Publishing**:
   - `NotebookIndexSummary` and `NotebookIndex` carry additive optional fields (`overrideCount`, `overrideCounts`, `overrides?: NotebookOverrideEntry[]`) covering all four property kinds (`effort`, `equipment`, `tag`, `tag-type`).
   - `FeedPublisher` emits only overrides explicitly scoped to each published Notebook (never leaking overrides from unrelated private Notebooks) and only promotes referenced Global Overrides when explicitly requested (`promoteGlobalOverrides: true`), keeping `checkUnpublishedFeedChanges` strictly read-only.
   - Subscribing to a Notebook in either `index-only` or `offline-full` mode ingests `NotebookIndex.overrides` into `property_overrides` (with fallback to legacy `efforts`/`equipment` chunks when `overrides` is absent), and unsubscribing a single Notebook removes its `property_overrides`.

4. **Orthogonal Per-Notebook Offline Availability**:
   - `FeedSubscriptionEntry` adds optional `offlineNotebookIds?: string[]` alongside `offlinePolicy?: 'index-only' | 'offline-full'`.
   - Subscribed Notebooks default to `Online index` (index + property overrides synced; workouts fetched/pinned on demand) and can be toggled to `Offline ready` per Notebook or per Feed.
   - Update checks evaluate all subscribed Feeds regardless of offline policy.

## Domain models

```yaml
model: NotebookRulePreference
source: packages/engine/src/notebook/propertyInheritance.ts
store: meta ("notebook:rule-precedence")
fields:
  key:   { type: string, value: "notebook:rule-precedence" }
  modes: { type: "Record<string, 'global-first' | 'notebook-first'>" }
depends_on: [Notebook, ScopedPropertyOverride]
lifecycle:
  produced_by: [setNotebookRulePrecedence]
  consumed_by: [getNotebookRulePrecedence, resolveScopedPropertyCatalog, runCapture]
```

```yaml
model: NotebookOverrideEntry
source: packages/engine/src/seed/contract.ts
fields:
  kind:       { type: "'effort' | 'equipment' | 'tag' | 'tag-type'" }
  slug:       { type: string }
  label:      { type: string }
  rawContent: { type: string }
  sha256:     { type: "string?" }
depends_on: [NotebookIndex, ScopedPropertyOverride]
lifecycle:
  produced_by: [FeedPublisher]
  consumed_by: [applyNotebookIndexOverrides, feedSyncCore, feedCatalog]
```
