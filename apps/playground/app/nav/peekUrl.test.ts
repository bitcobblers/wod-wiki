import { describe, expect, it } from 'bun:test';
import type { Entry } from '../lib/entryMapper';
import {
  entryToPeekTarget,
  parsePeekFromSearch,
  parsePeekParam,
  peekTargetsEqual,
  serializePeekTarget,
  SUPPORTED_PEEK_KINDS,
  withPeekSearch,
} from './peekUrl';
import type { EntityPeekTarget } from './navTypes';

describe('peekUrl — unified ?peek=<kind>:<id> codec', () => {
  it('supports all 9 canonical peek kinds plus unrecognized quick-define', () => {
    expect([...SUPPORTED_PEEK_KINDS]).toEqual([
      'note',
      'schedule',
      'day',
      'session',
      'effort',
      'equipment',
      'tag',
      'notebook',
      'guide',
    ]);

    const cases: Array<[EntityPeekTarget, string]> = [
      [{ kind: 'note', noteId: 'note-123' }, 'note:note-123'],
      [{ kind: 'schedule', scheduleId: 'sched-abc' }, 'schedule:sched-abc'],
      [{ kind: 'day', date: '2026-12-06' }, 'day:2026-12-06'],
      [{ kind: 'session', sessionId: 'sess-99' }, 'session:sess-99'],
      [{ kind: 'effort', slug: 'back-squat' }, 'effort:back-squat'],
      [{ kind: 'equipment', slug: 'kettlebell' }, 'equipment:kettlebell'],
      [{ kind: 'tag', label: 'strength' }, 'tag:strength'],
      [{ kind: 'tag', tagType: 'domain', label: 'strength' }, 'tag:domain/strength'],
      [{ kind: 'notebook', slug: 'fall-cycle' }, 'notebook:fall-cycle'],
      [{ kind: 'guide', slug: 'syntax' }, 'guide:syntax'],
      [{ kind: 'unrecognized', term: 'ring dip' }, 'unrecognized:ring dip'],
    ];

    for (const [target, expected] of cases) {
      const serialized = serializePeekTarget(target);
      expect(serialized).toBe(expected);
      expect(parsePeekParam(serialized)).toEqual(target);
    }
  });

  it('rejects malformed or unsupported peek values cleanly', () => {
    expect(parsePeekParam(null)).toBeNull();
    expect(parsePeekParam('')).toBeNull();
    expect(parsePeekParam('effort')).toBeNull();
    expect(parsePeekParam('effort:')).toBeNull();
    expect(parsePeekParam(':back-squat')).toBeNull();
    expect(parsePeekParam('unknown:foo')).toBeNull();
    expect(parsePeekParam('day:not-a-date')).toBeNull();
  });

  it('preserves existing search params (?q=, ?layout=, ?month=) when setting or removing ?peek=', () => {
    const initial = '?q=%3Anote%7Btags%3Astrength%7D&layout=agenda&month=2026-12';
    const withPeek = withPeekSearch(initial, { kind: 'day', date: '2026-12-06' });
    expect(withPeek).toBe('?q=%3Anote%7Btags%3Astrength%7D&layout=agenda&month=2026-12&peek=day:2026-12-06');
    expect(parsePeekFromSearch(withPeek)).toEqual({ kind: 'day', date: '2026-12-06' });

    const replaced = withPeekSearch(withPeek, { kind: 'effort', slug: 'back-squat' });
    expect(replaced).toBe('?q=%3Anote%7Btags%3Astrength%7D&layout=agenda&month=2026-12&peek=effort:back-squat');

    const cleared = withPeekSearch(replaced, null);
    expect(cleared).toBe(initial);
    expect(parsePeekFromSearch(cleared)).toBeNull();
  });

  it('compares peek targets structurally with peekTargetsEqual', () => {
    expect(
      peekTargetsEqual(
        { kind: 'effort', slug: 'back-squat', label: 'Back Squat' },
        { kind: 'effort', slug: 'back-squat' },
      ),
    ).toBe(true);
    expect(
      peekTargetsEqual(
        { kind: 'effort', slug: 'back-squat' },
        { kind: 'effort', slug: 'front-squat' },
      ),
    ).toBe(false);
    expect(peekTargetsEqual(null, undefined)).toBe(true);
  });

  it('maps browse/reference Entry records cleanly to EntityPeekTarget', () => {
    const effortEntry: Entry = {
      id: 'eff-1',
      kind: 'effort',
      sourceNotebook: 'efforts',
      sourceNote: 'back-squat',
      title: 'Back Squat',
      date: null,
      effort: { slug: 'back-squat', label: 'Back Squat' },
    };
    expect(entryToPeekTarget(effortEntry, { browseOnly: true })).toEqual({
      kind: 'effort',
      slug: 'back-squat',
      label: 'Back Squat',
    });

    const sessionEntry: Entry = {
      id: 'sess-42',
      kind: 'result',
      sourceNotebook: 'results',
      sourceNote: 'sess-42',
      title: 'Fran Run',
      date: '2026-12-06',
      execution: {
        resultId: 'sess-42',
        noteId: 'note-fran',
        timestamp: 1_700_000_000_000,
        outputType: 'completion',
      },
    };
    expect(entryToPeekTarget(sessionEntry, { browseOnly: true })).toEqual({
      kind: 'session',
      sessionId: 'sess-42',
      title: 'Fran Run',
    });

    const notebookEntry: Entry = {
      id: 'notebook/fall',
      kind: 'notebook',
      sourceNotebook: 'fall',
      sourceNote: 'fall',
      title: 'Fall Strength',
      date: null,
    };
    expect(entryToPeekTarget(notebookEntry, { browseOnly: true })).toBeNull();
    expect(entryToPeekTarget(notebookEntry)).toEqual({
      kind: 'notebook',
      slug: 'fall',
      title: 'Fall Strength',
    });

    const scheduledEntry: Entry = {
      id: 'note-1',
      kind: 'note',
      sourceNotebook: 'journal',
      sourceNote: 'note-1',
      title: 'Cindy',
      date: '2026-12-06',
      scheduleItemId: 'sched-77',
    };
    expect(entryToPeekTarget(scheduledEntry, { browseOnly: true })).toEqual({
      kind: 'schedule',
      scheduleId: 'sched-77',
      entry: scheduledEntry,
    });
  });
});
