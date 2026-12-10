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
import { flushPendingUnloadResults } from '@/services/resultRecorder';
import { hydrateFeedStateFromStorage } from '@/services/feed/feedRegistryStore';
import { notebookService } from '@/services/NotebookService';
import { appWarn } from '@/lib/log';
import { getStorageUpdate, subscribeStorageUpdate } from '@/services/storage/storageUpdate';

const root = createRoot(document.getElementById('root')!);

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
    whenStorageReady()
      .then(() => hydrateFeedStateFromStorage(storageService.storage))
      .then(() => (remotePrefsMode ? hydrateMetaPrefs() : undefined))
      // Notebook plane setup is optional at boot — a failure here must not
      // block the app; surfaces retry on next boot.
      .then(() => notebookService.ensureNotebooks().catch((err: unknown) => appWarn('NotebookService', 'ensureNotebooks failed', err)))
      // Commit any partial workout sessions staged synchronously on hard unload
      // (WW-120 / WW-051) after IndexedDB is open and before routes read sessions.
      .then(() => flushPendingUnloadResults().catch((err: unknown) => appWarn('resultRecorder', 'boot unload flush failed', err)))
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
