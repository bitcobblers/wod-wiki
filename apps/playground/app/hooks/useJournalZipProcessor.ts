/**
 * useJournalZipProcessor — Hook for processing journal zip-loads.
 *
 * Handles the full pipeline:
 * 1. Read zip from query string and date from route params
 * 2. Decode zip via existing decodeZip()
 * 3. If no date param → uses today
 * 4. If date param provided → validates via parseJournalDate()
 * 5. If date is today or future → creates journal entry and redirects to /day/:dateKey
 * 6. If date is past → sets pending-confirmation state (caller shows backdate modal)
 * 7. If zip is missing → recoverable 'missing-zip' state (caller shows the
 *    upload fallback) — no silent bounce away from /load/journal (WW-031)
 *
 * Loading state while decoding and error state with retry option are also handled.
 */

import { useEffect, useState } from 'react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { useQueryState } from 'nuqs';
import { decodeZip } from '../services/decodeZip';
import { parseJournalDate } from '../services/parseJournalDate';
import { getTodayDateKey, isDateInPast } from '../services/dateUtils';
import { notePath, ROUTE_PATTERNS } from '../lib/routes';
import { journalNotes, type CreateJournalNoteInput } from '../services/journalNotes';
import { toast } from '@/hooks/use-toast';

/** Optional dependency overrides — production singletons by default (test seam). */
export interface UseJournalZipProcessorDeps {
  decodeZip?: typeof decodeZip;
  getTodayDateKey?: typeof getTodayDateKey;
  isDateInPast?: typeof isDateInPast;
  journalNotes?: { create: (input: CreateJournalNoteInput) => Promise<unknown> };
  toast?: (props: Parameters<typeof toast>[0]) => unknown;
}

export interface JournalZipProcessorState {
  state:
    | 'loading'
    | 'pending-confirmation'
    | 'creating'
    | 'success'
    | 'error'
    | 'missing-zip';
  content?: string;
  dateKey?: string;
  error?: string;
  /* Callback to confirm and create backdate entry */
  onConfirmBackdate?: () => Promise<void>;
  /* Callback to retry after error */
  onRetry?: () => void;
}

export function useJournalZipProcessor(deps: UseJournalZipProcessorDeps = {}): JournalZipProcessorState {
  const { decodeZip: decode = decodeZip, getTodayDateKey: today = getTodayDateKey,
    isDateInPast: inPast = isDateInPast, journalNotes: notes = journalNotes, toast: showToast = toast } = deps;
  const navigate = useNavigate();
  const location = useLocation();
  const { date: dateParam } = useParams<{ date?: string }>();
  const [zip] = useQueryState('zip');

  const [state, setState] = useState<JournalZipProcessorState>({
    state: 'loading',
  });

  useEffect(() => {
    // Only run on journal zip-load routes — avoid redirecting on every page
    const isJournalLoadRoute = location.pathname === '/load/journal' || location.pathname.startsWith('/load/journal/');
    if (!isJournalLoadRoute) {
      return;
    }

    if (!zip) {
      // No zip parameter — a recoverable state: the page surfaces a file
      // upload fallback instead of silently bouncing to /journal (WW-031).
      setState({ state: 'missing-zip' });
      return;
    }

    let cancelled = false;

    const process = async () => {
      try {
        setState({ state: 'loading' });

        // Step 1: Decode the zip
        let content: string;
        try {
          const decoded = await decode(zip);
          if (cancelled) return;
          if (decoded === null || !decoded.trim()) {
            setState({
              state: 'error',
              error: 'Failed to decode the journal entry',
              onRetry: () => {
                void process();
              },
            });
            showToast({
              title: 'Error',
              description: 'Failed to decode the journal entry. Please check the link.',
              variant: 'destructive',
            });
            return;
          }
          content = decoded;
        } catch (err) {
          console.error('Failed to decode zip:', err);
          if (cancelled) return;
          setState({
            state: 'error',
            error: 'Failed to decode the journal entry',
            onRetry: () => {
              // Trigger reprocess by refetching
              void process();
            },
          });
          showToast({
            title: 'Error',
            description: 'Failed to decode the journal entry. Please check the link.',
            variant: 'destructive',
          });
          return;
        }

        if (cancelled) return;

        // Step 2: Determine the dateKey
        let dateKey: string;
        if (dateParam) {
          const parsed = parseJournalDate(dateParam);
          if (!parsed) {
            setState({
              state: 'error',
              error: 'Invalid date format',
            });
            showToast({
              title: 'Error',
              description: 'Invalid date format. Expected YYYY-MM-DD.',
              variant: 'destructive',
            });
            void navigate(ROUTE_PATTERNS.journal, { replace: true });
            return;
          }
          dateKey = parsed.dateKey;
        } else {
          dateKey = today();
        }

        if (cancelled) return;

        // Step 3: Check if date is in the past
        if (inPast(dateKey)) {
          // For past dates, prepare for backdate confirmation modal
          setState({
            state: 'pending-confirmation',
            content,
            dateKey,
            onConfirmBackdate: async () => {
              if (cancelled) return;
              await createEntry(content, dateKey);
            },
          });
          return;
        }

        // Step 4: Create entry for today or future
        await createEntry(content, dateKey);
      } catch (err) {
        console.error('Unexpected error in journal zip processor:', err);
        if (!cancelled) {
          setState({
            state: 'error',
            error: 'An unexpected error occurred',
            onRetry: () => {
              void process();
            },
          });
          showToast({
            title: 'Error',
            description: 'An unexpected error occurred.',
            variant: 'destructive',
          });
        }
      }
    };

    const createEntry = async (content: string, dateKey: string) => {
      if (cancelled) return;
      try {
        setState({ state: 'creating' });
        const note = (await notes.create({
          journalDate: dateKey,
          title: dateKey,
          rawContent: content,
        })) as { id: string };

        if (!cancelled) {
          void navigate(notePath(note.id), { replace: true });
          setState({ state: 'success', content, dateKey });
        }
      } catch (err) {
        console.error('Failed to create journal entry:', err);
        if (!cancelled) {
          setState({
            state: 'error',
            error: 'Failed to create journal entry',
            onRetry: () => {
              void createEntry(content, dateKey);
            },
          });
          showToast({
            title: 'Error',
            description: 'Failed to create journal entry.',
            variant: 'destructive',
          });
        }
      }
    };

    void process();

    return () => {
      cancelled = true;
    };
  }, [zip, dateParam, location.pathname, navigate, decode, today, inPast, notes, showToast]);

  return state;
}
