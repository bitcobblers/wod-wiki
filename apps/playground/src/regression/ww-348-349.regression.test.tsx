import React from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { dismissToast, WodOverlayHost, resetToastDedupeForTests } from '@bitcobblers/wod-wiki-ui/primitives';
import { WallClockPage } from '../../app/pages/WallClockPage';
import { GlobalHaltedRunBar } from '../../app/components/organisms/GlobalHaltedRunBar';
import { AudioProvider } from '@/contexts/AudioContext';
import { DebugModeProvider } from '@/contexts/DebugModeContext';
import { notePersistence } from '@/services/persistence';
import {
  InMemoryStorage,
  resetStorageForTesting,
  setStorageForTesting,
  storageService,
} from '@/services/storage';
import {
  createResultRecorder,
  flushPendingUnloadResults,
} from '@/services/resultRecorder';
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  getHaltedRun,
  getLiveRunCheckpoint,
  pendingRuntimes,
  recordHaltedRun,
  saveLiveRunCheckpoint,
  useActiveRunStore,
} from '@/stores/activeRunStore';
import { TEST_IDS } from '@/lib/testIds';

const PENDING_UNLOAD_KEY = 'wodwiki:pending-halted-sessions:v1';
const SCRIPT = '20:00 AMRAP\n  5 Pullups\n  10 Pushups';
const SCRIPT_MD = `\`\`\`time\n${SCRIPT}\n\`\`\``;

interface SeededReload {
  sessionId: string;
  noteId: string;
  blockId: string;
}

async function seedReloadScenario(sessionId: string, noteId: string): Promise<SeededReload> {
  const startedAt = Date.now() - 60_000;
  const note = await notePersistence.createNote({
    id: noteId,
    title: 'Reload Fran',
    rawContent: SCRIPT_MD,
    targetDate: startedAt,
  });
  const blockId = Object.keys(note.blocks!)[0]!;

  // Next-boot flush already committed the pagehide partial under sessionId.
  await storageService.saveSession({
    id: sessionId,
    noteId,
    blockId,
    blockVersion: 1,
    startTime: startedAt,
    endTime: startedAt + 14_000,
    duration: 14_000,
    completed: false,
    status: 'partial',
    origin: 'journal',
    createdAt: startedAt,
  });

  saveLiveRunCheckpoint({
    sessionId,
    noteId,
    blockId,
    blockContent: SCRIPT,
    blockDialect: 'time',
    workoutTitle: 'Reload Fran',
    startedAt,
    lastCheckpointAt: Date.now(),
    elapsedMs: 14_000,
    status: 'paused',
    stepCount: 1,
    returnTo: `/note/${noteId}`,
  });
  recordHaltedRun({
    sessionId,
    runtimeId: sessionId,
    noteId,
    workoutTitle: 'Reload Fran',
    timestamp: Date.now(),
    elapsedMs: 14_000,
  });

  return { sessionId, noteId, blockId };
}

function renderReloadedRun(sessionId: string) {
  return render(
    <DebugModeProvider>
      <AudioProvider>
        <MemoryRouter initialEntries={[`/run/${sessionId}`]}>
          <WodOverlayHost />
          <GlobalHaltedRunBar />
          <Routes>
            <Route path="/run/:runtimeId" element={<WallClockPage />} />
            <Route
              path="/note/:noteId"
              element={<div data-testid="note-destination-page">Note destination</div>}
            />
            <Route
              path="/results/:sessionId"
              element={<div data-testid="result-destination-page">Result detail</div>}
            />
          </Routes>
        </MemoryRouter>
      </AudioProvider>
    </DebugModeProvider>,
  );
}

async function waitForReopenedSession(sessionId: string): Promise<void> {
  await waitFor(() => {
    expect(useActiveRunStore.getState().activeSessionId).toBe(sessionId);
  });
  await waitFor(async () => {
    const row = await storageService.getSessionById(sessionId);
    expect(row?.status).toBe('in-progress');
  });
}

describe('WW-348 / WW-349 — one logical run keeps one session id across reload', () => {
  beforeEach(() => {
    setStorageForTesting(new InMemoryStorage());
    localStorage.removeItem(PENDING_UNLOAD_KEY);
    clearHaltedRun();
    clearLiveRunCheckpoint();
    pendingRuntimes.clear();
    useActiveRunStore.getState().setRuntime(null);
    useActiveRunStore.getState().setActiveSessionMeta(null, null);
  });

  afterEach(() => {
    cleanup();
    dismissToast();
    resetToastDedupeForTests();
    localStorage.removeItem(PENDING_UNLOAD_KEY);
    clearHaltedRun();
    clearLiveRunCheckpoint();
    pendingRuntimes.clear();
    useActiveRunStore.getState().setRuntime(null);
    useActiveRunStore.getState().setActiveSessionMeta(null, null);
    resetStorageForTesting();
  });

  it('(a)+(c) beforeunload with defaultPrevented=true neither aborts nor stages; hydration clears marker and toasts', async () => {
    const { sessionId, noteId } = await seedReloadScenario('ww349-run-a', 'note-ww349-a');
    expect(getHaltedRun()).not.toBeNull();

    // Guard listener registered to prevent beforeunload before panel's bubble handler.
    const preventLeave = (event: Event) => event.preventDefault();
    window.addEventListener('beforeunload', preventLeave, true);
    try {
      renderReloadedRun(sessionId);
      await waitForReopenedSession(sessionId);

      // Halted marker cleared and non-blocking toast acknowledgement shown.
      expect(getHaltedRun()).toBeNull();
      expect(useActiveRunStore.getState().haltedRun).toBeNull();
      await waitFor(() => {
        expect(document.body.textContent).toContain('Restored from reload · paused at');
      });

      const runtimeBefore = useActiveRunStore.getState().runtime;
      const beforeUnload = new window.Event('beforeunload', { cancelable: true });
      act(() => {
        window.dispatchEvent(beforeUnload);
      });

      expect(beforeUnload.defaultPrevented).toBe(true);
      expect(useActiveRunStore.getState().runtime).toBe(runtimeBefore);
      expect(useActiveRunStore.getState().execution.status).toBe('paused');
      expect(localStorage.getItem(PENDING_UNLOAD_KEY)).toBeNull();
      // No partial banner while still on the live run, and no extra session rows.
      expect(screen.queryByText(/Previous workout run was saved as partial results/)).toBeNull();
      expect(await storageService.getSessionsForNote(noteId)).toHaveLength(1);
    } finally {
      window.removeEventListener('beforeunload', preventLeave, true);
    }
  });

  it('(b)+(d) after hydration one session id is in play and pagehide finishSession upserts that same row', async () => {
    const { sessionId, noteId } = await seedReloadScenario('ww349-run-b', 'note-ww349-b');
    renderReloadedRun(sessionId);

    await waitForReopenedSession(sessionId);
    expect(useActiveRunStore.getState().activeSessionId).toBe(sessionId);
    await waitFor(() => {
      expect(getLiveRunCheckpoint()?.sessionId).toBe(sessionId);
    });

    act(() => {
      window.dispatchEvent(new window.Event('pagehide'));
    });

    await waitFor(async () => {
      const row = await storageService.getSessionById(sessionId);
      expect(row?.status).toBe('partial');
      expect(row?.completed).toBe(false);
    });

    // Next-boot flush (or second flush) upserts by id rather than inserting a row.
    const recorder = createResultRecorder(notePersistence);
    await act(async () => {
      await flushPendingUnloadResults(recorder);
      await flushPendingUnloadResults(recorder);
    });

    const rows = await storageService.getSessionsForNote(noteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ id: sessionId, status: 'partial', completed: false });
    expect(localStorage.getItem(PENDING_UNLOAD_KEY)).toBeNull();
    expect(getHaltedRun()).toBeNull();
  });

  it('(e) Pause & leave after reload keeps one row and clears the stale partial banner (Save partial upserts same id)', async () => {
    const { sessionId, noteId } = await seedReloadScenario('ww349-run-e', 'note-ww349-e');
    renderReloadedRun(sessionId);

    await waitForReopenedSession(sessionId);
    expect(getHaltedRun()).toBeNull();

    act(() => {
      window.dispatchEvent(new window.PopStateEvent('popstate'));
    });
    const pauseLeaveBtn = await screen.findByTestId(TEST_IDS.RUN_LEAVE_GUARD_PAUSE);
    fireEvent.click(pauseLeaveBtn);

    await screen.findByTestId('note-destination-page');
    expect(screen.queryByText(/Previous workout run was saved as partial results/)).toBeNull();
    expect(getHaltedRun()).toBeNull();

    // Paused checkpoint banner offers Save partial -> must upsert row X, not insert a new row.
    const savePartialBtn = await screen.findByTestId(TEST_IDS.LIVE_RUN_SAVE_PARTIAL);
    fireEvent.click(savePartialBtn);

    await screen.findByTestId('result-destination-page');
    await waitFor(async () => {
      const row = await storageService.getSessionById(sessionId);
      expect(row?.status).toBe('partial');
      expect(row?.duration).toBeGreaterThan(0);
    });

    const rows = await storageService.getSessionsForNote(noteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(sessionId);
    expect(getLiveRunCheckpoint()).toBeNull();
    expect(getHaltedRun()).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.HALTED_RUN_NOTICE)).toBeNull();
  });

  it('banner Resume from partial-reload row continues under cp.sessionId (no third result id) and upserts one row', async () => {
    const { sessionId, noteId } = await seedReloadScenario('ww349-run-banner', 'note-ww349-banner');

    render(
      <DebugModeProvider>
        <AudioProvider>
          <MemoryRouter initialEntries={[`/note/${noteId}`]}>
            <GlobalHaltedRunBar />
            <Routes>
              <Route path="/note/:noteId" element={<div data-testid="banner-origin-page">Origin</div>} />
              <Route path="/run/:runtimeId" element={<WallClockPage />} />
            </Routes>
          </MemoryRouter>
        </AudioProvider>
      </DebugModeProvider>,
    );

    const resumeBtn = await screen.findByTestId(TEST_IDS.LIVE_RUN_RESUME);
    fireEvent.click(resumeBtn);

    await screen.findByTestId('run-cue-sheet-trigger');
    await waitForReopenedSession(sessionId);
    expect(useActiveRunStore.getState().activeSessionId).toBe(sessionId);
    expect(getHaltedRun()).toBeNull();

    act(() => {
      window.dispatchEvent(new window.Event('pagehide'));
    });
    await waitFor(async () => {
      const row = await storageService.getSessionById(sessionId);
      expect(row?.status).toBe('partial');
    });

    const recorder = createResultRecorder(notePersistence);
    await act(async () => {
      await flushPendingUnloadResults(recorder);
    });

    const rows = await storageService.getSessionsForNote(noteId);
    expect(rows).toHaveLength(1);
    expect(rows[0]?.id).toBe(sessionId);
  });
});
