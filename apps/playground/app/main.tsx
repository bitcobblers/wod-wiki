import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { BootRecovery } from './BootRecovery';
import { StorageUpdateScreen } from './StorageUpdateScreen';
import { useAgentBridgeReady } from '@/agent/surfaceBridges';
import './lib/telemetry-gtag';
// Self-hosted fonts (fontsource): no external stylesheet requests, font-display: swap,
// family names match the stacks in src/index.css. Shell renders on system fallbacks.
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/inter/latin-700.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import '@fontsource/jetbrains-mono/latin-500.css';
import '../src/index.css';
import { remotePrefsMode, hydrateMetaPrefs } from '@/services/storage/metaStore';
import { storageService, whenStorageReady, startBackgroundStorageSync } from '@/services/storage';
import { replayStagedNoteSaves } from '@/services/persistence/pendingNoteSaves';
import { flushPendingUnloadResults } from '@/services/resultRecorder';
import { hydrateFeedStateFromStorage } from '@/services/feed/feedRegistryStore';
import { notebookService } from '@/services/NotebookService';
import { appWarn } from '@/lib/log';
import { getStorageUpdate, subscribeStorageUpdate } from '@/services/storage/storageUpdate';

const root = createRoot(document.getElementById('root')!);

/** Ensure the deferred app stylesheet finishes applying before mounting full React routes. */
function whenStylesheetReady(): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const link = document.querySelector<HTMLLinkElement>('link[data-app-css="1"]');
  if (!link || link.dataset.loaded === '1' || link.media === 'all') {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      link.removeEventListener('load', finish);
      link.removeEventListener('error', finish);
      link.media = 'all';
      link.dataset.loaded = '1';
      resolve();
    };
    const timer = window.setTimeout(finish, 4000);
    link.addEventListener('load', finish, { once: true });
    link.addEventListener('error', finish, { once: true });
  });
}

/** Open the local data plane before starting optional background sync. */
function BootGate() {
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const update = useSyncExternalStore(subscribeStorageUpdate, getStorageUpdate);
  const agentReady = useAgentBridgeReady();

  useEffect(() => {
    let cancelled = false;
    let cleanupSync: (() => void) | undefined;
    Promise.all([whenStorageReady(), whenStylesheetReady()])
      .then(() => hydrateFeedStateFromStorage(storageService.storage))
      .then(() => (remotePrefsMode ? hydrateMetaPrefs() : undefined))
      // Notebook plane setup is optional at boot — a failure here must not
      // block the app; surfaces retry on next boot.
      .then(() => notebookService.ensureNotebooks().catch((err: unknown) => appWarn('NotebookService', 'ensureNotebooks failed', err)))
      // Commit any partial workout sessions staged synchronously on hard unload
      // (WW-120 / WW-051) and any pending pagehide note drafts after IndexedDB
      // is open and before routes read notes/sessions.
      .then(() =>
        Promise.all([
          replayStagedNoteSaves().catch((err: unknown) => appWarn('noteDraft', 'boot staged note replay failed', err)),
          flushPendingUnloadResults().catch((err: unknown) => appWarn('resultRecorder', 'boot unload flush failed', err)),
        ]),
      )
      .then(() => {
        if (!cancelled) {
          cleanupSync = startBackgroundStorageSync();
          setReady(true);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) setFailed(err);
      });
    return () => {
      cancelled = true;
      cleanupSync?.();
    };
  }, [attempt]);

  useEffect(() => {
    if (!ready || !agentReady) {
      delete document.body.dataset.appHydrated;
      return;
    }
    document.body.dataset.appHydrated = 'true';
    return () => {
      delete document.body.dataset.appHydrated;
    };
  }, [ready, agentReady]);

  if (failed) {
    return <BootRecovery error={failed} onRetry={() => { setFailed(null); setAttempt((n) => n + 1); }} />;
  }
  if (update.phase === 'checking' || update.phase === 'updating') {
    return <StorageUpdateScreen />;
  }
  if (!ready) {
    if (typeof window !== 'undefined' && window.location.pathname === '/') {
      return (
        <div
          role="status"
          style={{
            minHeight: '100svh',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '0.75rem',
            padding: '1.5rem 1.25rem',
            textAlign: 'center',
            fontFamily: 'system-ui,-apple-system,sans-serif',
          }}
        >
          <h1
            style={{
              margin: 0,
              fontSize: 'clamp(24px,3.1vw,40px)',
              fontWeight: 700,
              lineHeight: 1.08,
              letterSpacing: '-0.03em',
              color: 'inherit',
            }}
          >
            Write it. Time it. Track it. Own it.
          </h1>
          <p
            style={{
              margin: 0,
              maxWidth: '42rem',
              fontSize: '15px',
              lineHeight: 1.375,
              opacity: 0.7,
            }}
          >
            Markdown workouts that run on a live clock and log queryable splits.
          </p>
        </div>
      );
    }
    return (
      <div role="status" className="flex min-h-dvh items-center justify-center text-muted-foreground">
        Opening local library…
      </div>
    );
  }
  return <App />;
}

root.render(
  <React.StrictMode>
    <BootGate />
  </React.StrictMode>,
);
