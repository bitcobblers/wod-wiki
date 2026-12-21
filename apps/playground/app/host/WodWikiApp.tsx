import { useEffect, useMemo, useRef, useState } from 'react';
import { App } from '../App';
import type { WodWikiAppProps } from './types';
import { setHostRuntimeSnapshot, resetHostRuntimeSnapshot } from '@/services/hostRuntime';
import { configureHostStorage, whenStorageReady } from '@/services/storage';
import { rehydrateActiveDatabaseCaches } from '@/services/storage/activeDatabaseCaches';
import { notebookService } from '@/services/NotebookService';
import { appWarn } from '@/lib/log';

/**
 * Mountable full WOD Wiki application host.
 *
 * Binds an externally supplied `IStorage` (e.g. an authenticated `ApiStorage`
 * or `ScopedStorage`), optional `ActorContext`, navigation slots, and custom
 * routes to the real WOD Wiki Playground application (CodeMirror 6 editor,
 * JIT Workout Runtime & Wall Clock, Journal/Notebooks/Wiki streams, Entity
 * Peek Drawer, Command Palette, Dashboards, and Catalogs).
 */
export function WodWikiApp(props: WodWikiAppProps) {
  const {
    storage,
    actor,
    actorDisplayName,
    resolvePrincipalLabel,
    skipClientSeedSync,
    defaultHomeRoute,
    brandSlot,
    brandLabel,
    accountSlot,
    extraNavItems,
    extraRoutes,
    basename,
    hidePromoLinks,
  } = props;

  // Synchronously bind host storage + runtime actor snapshot before the first
  // render so services reading module-level singletons (`storage`, `profileService`)
  // immediately observe the authenticated backend and principal.
  const boundRef = useRef<{ storage?: typeof storage; actorId?: string; skip?: boolean } | null>(null);
  const actorId = actor?.actorId;
  const bindingChanged =
    !boundRef.current ||
    boundRef.current.storage !== storage ||
    boundRef.current.actorId !== actorId ||
    boundRef.current.skip !== skipClientSeedSync;

  setHostRuntimeSnapshot({
    actor,
    actorDisplayName,
    resolvePrincipalLabel,
    skipClientSeedSync,
  });

  if (bindingChanged) {
    if (storage) {
      configureHostStorage(storage, { skipClientSeedSync });
    }
    boundRef.current = { storage, actorId, skip: skipClientSeedSync };
  }

  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setReady(false);

    if (storage) {
      configureHostStorage(storage, { skipClientSeedSync });
    }

    void whenStorageReady()
      .then(() => rehydrateActiveDatabaseCaches().catch((err: unknown) => appWarn('WodWikiApp', 'cache rehydrate failed', err)))
      .then(() =>
        skipClientSeedSync
          ? undefined
          : notebookService.ensureNotebooks().catch((err: unknown) => appWarn('WodWikiApp', 'ensureNotebooks failed', err)),
      )
      .finally(() => {
        if (!cancelled) setReady(true);
      });

    return () => {
      cancelled = true;
    };
  }, [storage, actorId, skipClientSeedSync]);

  useEffect(() => {
    return () => {
      resetHostRuntimeSnapshot();
    };
  }, []);

  const hostConfig = useMemo(
    () => ({
      storage,
      actor,
      actorDisplayName,
      resolvePrincipalLabel,
      skipClientSeedSync,
      defaultHomeRoute,
      brandSlot,
      brandLabel,
      accountSlot,
      extraNavItems,
      extraRoutes,
      basename,
      hidePromoLinks,
    }),
    [
      storage,
      actor,
      actorDisplayName,
      resolvePrincipalLabel,
      skipClientSeedSync,
      defaultHomeRoute,
      brandSlot,
      brandLabel,
      accountSlot,
      extraNavItems,
      extraRoutes,
      basename,
      hidePromoLinks,
    ],
  );

  if (!ready) {
    return (
      <div
        role="status"
        className="flex min-h-dvh items-center justify-center bg-background text-sm text-muted-foreground"
      >
        Loading workspace…
      </div>
    );
  }

  return <App hostConfig={hostConfig} />;
}
