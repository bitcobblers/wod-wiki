# Ontology Changeset: `20261203T182149Z-batch2-note-authoring-notebooks`

- **Status**: `pending_approval`
- **Slug**: `batch2-note-authoring-notebooks`
- **Author**: `serge`
- **Created**: `2026-12-03T18:21:49.387Z`
- **Base Ref**: `HEAD`

## Impact Analysis

35 changed file(s) impacting ontology/app/, ontology/bridge/, ontology/code/, ontology/qa/, ontology/workflow/

### Affected Ontology Modules
- `ontology/app/`
- `ontology/bridge/`
- `ontology/code/`
- `ontology/qa/`
- `ontology/workflow/`

### Affected Code Targets
- `apps/playground/src/components/organisms/notebook/NotePromotionSheet.test.tsx`
- `apps/playground/src/components/organisms/notebook/NotePromotionSheet.tsx`
- `apps/playground/src/lib/noteTitle.test.ts`
- `apps/playground/src/lib/noteTitle.ts`
- `apps/playground/src/lib/notebookTitleStore.test.ts`
- `apps/playground/src/lib/notebookTitleStore.ts`
- `apps/playground/src/lib/routes.ts`
- `apps/playground/src/lib/testIds.ts`
- `apps/playground/src/services/NotebookService.ts`
- `apps/playground/src/services/storage/StorageService.ts`
- `apps/playground/src/testing/host.tsx`
- `apps/storybook/src/NotePromotionSheet.stories.tsx`
- `e2e/contracts/TestIdContract.ts`
- `packages/ui/src/extensions/frontmatter-preview.ts`
- `packages/ui/test/frontmatter-preview.test.ts`

### Affected E2E Specs
- `e2e/live-app/daily-note-authoring-and-persistence.e2e.ts`
- `e2e/live-app/nm-promotion-and-note-provenance.e2e.ts`
- `e2e/live-app/notebook-hierarchy-and-crud.e2e.ts`
- `e2e/specs/journal/daily-note-authoring-and-persistence.md`
- `e2e/specs/notebooks/nm-promotion-and-note-provenance.md`
- `e2e/specs/notebooks/notebook-hierarchy-and-crud.md`

## Changed Files

- [M] `apps/playground/app/App.tsx` (`routes`)
- [M] `apps/playground/app/AppContent.tsx` (`routes`)
- [M] `apps/playground/app/hooks/useNoteDraft.ts` (`routes`)
- [M] `apps/playground/app/lib/useRouteView.ts` (`routes`)
- [M] `apps/playground/app/pages/JournalDatePage.tsx` (`routes`)
- [M] `apps/playground/app/pages/NoteByIdPage.host.test.tsx` (`routes`)
- [M] `apps/playground/app/pages/NoteByIdPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/NotebookDatePage.tsx` (`routes`)
- [M] `apps/playground/app/pages/NotebookItemPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/WorkoutEditorPage.tsx` (`routes`)
- [M] `apps/playground/app/pages/shared/noteContextLinks.test.ts` (`routes`)
- [M] `apps/playground/app/pages/shared/noteContextLinks.tsx` (`routes`)
- [M] `apps/playground/app/pages/shared/useNoteActions.tsx` (`routes`)
- [M] `apps/playground/app/views/stream/streamProfile.ts` (`routes`) — -symbols: clearResolvedNotebookTitles, registerNotebookTitle, resolveNotebookDisplayTitle
- [M] `apps/playground/src/components/organisms/notebook/NotePromotionSheet.test.tsx` (`other`)
- [M] `apps/playground/src/components/organisms/notebook/NotePromotionSheet.tsx` (`other`)
- [M] `apps/playground/src/lib/noteTitle.test.ts` (`other`)
- [M] `apps/playground/src/lib/noteTitle.ts` (`other`) — +symbols: applyNoteRenameToContent, deriveNoteTitle, extractFrontmatterTitle
- [M] `apps/playground/src/lib/testIds.ts` (`test_ids`) — +testIds: l3-rename-note, note-header-rename-btn, note-notebook-count-btn, note-rename-cancel, note-rename-dialog, note-rename-input, note-rename-submit, promotion-notebook-remove-
- [M] `apps/playground/src/services/NotebookService.ts` (`other`)
- [M] `apps/playground/src/services/storage/StorageService.ts` (`other`)
- [M] `apps/playground/src/testing/host.tsx` (`other`)
- [M] `apps/storybook/src/NotePromotionSheet.stories.tsx` (`other`)
- [M] `e2e/live-app/daily-note-authoring-and-persistence.e2e.ts` (`e2e_specs`)
- [M] `e2e/live-app/nm-promotion-and-note-provenance.e2e.ts` (`e2e_specs`)
- [M] `e2e/live-app/notebook-hierarchy-and-crud.e2e.ts` (`e2e_specs`)
- [M] `e2e/specs/journal/daily-note-authoring-and-persistence.md` (`e2e_specs`)
- [M] `e2e/specs/notebooks/nm-promotion-and-note-provenance.md` (`e2e_specs`)
- [M] `e2e/specs/notebooks/notebook-hierarchy-and-crud.md` (`e2e_specs`)
- [M] `packages/ui/src/extensions/frontmatter-preview.ts` (`other`)
- [M] `packages/ui/test/frontmatter-preview.test.ts` (`other`)
- [A] `apps/playground/app/hooks/useEnsureNotebookTitle.ts` (`routes`) — +symbols: useEnsureNotebookTitle
- [A] `apps/playground/app/pages/NotebookDatePage.host.test.tsx` (`routes`)
- [A] `apps/playground/src/lib/notebookTitleStore.test.ts` (`other`)
- [A] `apps/playground/src/lib/notebookTitleStore.ts` (`other`) — +symbols: clearResolvedNotebookTitles, getNotebookTitlesVersion, hasRegisteredNotebookTitle, hydrateNotebookTitlesFromNotes, registerNotebookTitle, registerNotebookTitlesBatch, resolveNotebookDisplayTitle, subscribeNotebookTitles, useNotebookDisplayTitle, useNotebookTitlesVersion

## Proposed Triple Counts

- `:domain`: +0 / -0
- `:code`: +57 / -3
- `:bridge`: +6 / -0

## Approval & Apply Workflow

```bash
# 1. Review ontology/changesets/20261203T182149Z-batch2-note-authoring-notebooks.trig and approve:
bun run ontology:changeset approve 20261203T182149Z-batch2-note-authoring-notebooks

# 2. Apply approved changeset into canonical ontology/bridge:
bun run ontology:changeset apply 20261203T182149Z-batch2-note-authoring-notebooks
```
