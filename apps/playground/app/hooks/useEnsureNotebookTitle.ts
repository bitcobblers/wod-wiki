import { useEffect } from 'react';
import { notebookService, subscribeNotebooks } from '@/services/NotebookService';
import { canonicalNotebookSlug } from '@/services/feed/feedSources';
import { registerNotebookTitle } from '@/lib/notebookTitleStore';

/**
 * Lazily hydrates the stored landing-note title for `slug` into the reactive
 * notebook title store and stays subscribed to NotebookService mutations so
 * cold deep-links and live renames never fall back to mangled slug text.
 */
export function useEnsureNotebookTitle(slug: string | undefined): void {
  const clean = slug ? canonicalNotebookSlug(slug) : '';
  useEffect(() => {
    if (!clean) return;
    let cancelled = false;
    const load = (clearIfMissing: boolean) => {
      void notebookService
        .getById(clean)
        .then((nb) => {
          if (cancelled) return;
          if (nb?.name) {
            registerNotebookTitle(clean, nb.name);
          } else if (clearIfMissing) {
            registerNotebookTitle(clean, null);
          }
        })
        .catch(() => {});
    };
    load(false);
    const unsub = subscribeNotebooks(() => load(true));
    return () => {
      cancelled = true;
      unsub();
    };
  }, [clean]);
}
