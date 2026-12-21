import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { toScopedNotebookId, type ActorContext } from '@bitcobblers/wod-wiki-core';
import { buildTestNote } from '@bitcobblers/wod-wiki-core/testing';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { GrantBasedAccessPolicy, ScopedStorage } from '@bitcobblers/wod-wiki-storage/access';
import { createAccessGrant, scheduleNoteOnDate } from '@bitcobblers/wod-wiki-engine';
import {
  JournalDayStream,
  NoteEditorShell,
  NotebookStream,
  WorkoutTimerShell,
  WorkspaceDashboardShell,
  WorkspaceProvider,
} from '../src/index';

afterEach(() => {
  cleanup();
});

async function setupMultiUserWorld() {
  const raw = new InMemoryStorage();
  const policy = new GrantBasedAccessPolicy(raw);
  const actorA: ActorContext = { actorId: 'principal-a', memberOf: [] };
  const actorB: ActorContext = { actorId: 'principal-b', memberOf: ['group:cohort-1'] };
  const storageA = new ScopedStorage(raw, actorA, policy);
  const storageB = new ScopedStorage(raw, actorB, policy);

  const sharedNb = toScopedNotebookId('program', 'principal-a');
  const sharedBuilt = buildTestNote({
    id: 'note-shared-wod',
    title: 'Shared Conditioning',
    rawContent: '# Shared Conditioning\n\n```wod\n15 Kettlebell Swings @24kg\n```\n',
    notebookId: sharedNb,
    notebookIds: [sharedNb],
    ownerId: 'principal-a',
    visibility: 'shared',
  });

  await storageA.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
    await tx.readwrite('notes').put(sharedBuilt.note);
    await tx.readwrite('block_revisions').putMany(sharedBuilt.revisions);
  });

  await createAccessGrant(storageA, {
    grantorId: 'principal-a',
    granteeId: 'group:cohort-1',
    target: { kind: 'notebook', notebookId: sharedNb, ownerId: 'principal-a' },
    capabilities: ['note:read', 'notebook:subscribe'],
  });

  await createAccessGrant(storageB, {
    grantorId: 'principal-b',
    granteeId: 'principal-a',
    target: { kind: 'principal-data', subjectId: 'principal-b' },
    capabilities: ['session:read', 'schedule:read', 'schedule:write', 'analytics:query'],
  });

  await scheduleNoteOnDate(storageA, {
    noteId: 'note-shared-wod',
    date: '2026-07-01',
    ownerId: 'principal-b',
    assignedById: 'principal-a',
    now: 2000,
  });

  const labels: Record<string, string> = {
    'principal-a': 'Alex Author',
    'principal-b': 'Sam Member',
  };

  return { raw, policy, actorA, actorB, storageA, storageB, sharedNb, labels };
}

describe('@bitcobblers/wod-wiki-workspace', () => {
  it('renders read-only shared note banner with Fork action and resolves principal labels across streams', async () => {
    const { storageB, actorB, sharedNb, labels } = await setupMultiUserWorld();
    const onForked = vi.fn();

    render(
      <WorkspaceProvider
        storage={storageB}
        actor={actorB}
        resolvePrincipalLabel={(id) => labels[id]}
      >
        <NotebookStream notebookId={sharedNb} />
        <JournalDayStream date="2026-07-01" subjectId="principal-b" />
        <NoteEditorShell noteId="note-shared-wod" onForked={onForked} />
      </WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('Shared by Alex Author (read-only)')).toBeTruthy();
      expect(screen.getByText('Assigned by Alex Author')).toBeTruthy();
      expect(screen.getAllByText('Shared Conditioning').length).toBeGreaterThanOrEqual(2);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Fork to My Notes' }));
    await waitFor(() => {
      expect(onForked).toHaveBeenCalledTimes(1);
    });
    expect(onForked.mock.calls[0]?.[0]?.title).toBe('Shared Conditioning');
  });

  it('runs WorkoutTimerShell against a shared note without cloning and queries results in WorkspaceDashboardShell', async () => {
    const { raw, storageA, storageB, actorA, actorB, labels } = await setupMultiUserWorld();
    const onComplete = vi.fn();

    const { unmount } = render(
      <WorkspaceProvider
        storage={storageB}
        actor={actorB}
        resolvePrincipalLabel={(id) => labels[id]}
      >
        <WorkoutTimerShell
          noteId="note-shared-wod"
          journalDate="2026-07-01"
          onComplete={onComplete}
        />
      </WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Complete Session' })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Complete Session' }));
    await waitFor(() => {
      expect(onComplete).toHaveBeenCalledTimes(1);
    });

    const completedSession = onComplete.mock.calls[0]?.[0];
    expect(completedSession.noteId).toBe('note-shared-wod');
    expect(completedSession.subjectId).toBe('principal-b');

    // Original note was NOT duplicated
    const allRawNotes = await raw.readonly('notes').getAll();
    expect(allRawNotes.filter((n) => n.title === 'Shared Conditioning')).toHaveLength(1);

    unmount();

    render(
      <WorkspaceProvider
        storage={storageA}
        actor={actorA}
        resolvePrincipalLabel={(id) => labels[id]}
      >
        <WorkspaceDashboardShell
          title="Cohort Sessions"
          wql=":session{subject:principal-b}"
        />
      </WorkspaceProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('0 note(s), 1 session(s)')).toBeTruthy();
    });
  });
});
