import { describe, expect, it } from 'vitest';
import 'fake-indexeddb/auto';
import { isEmptyKeyBound, resolveBoundKeyRange } from '../src/wire';

describe('wire bound key-range guards (WW-274)', () => {
  it('detects empty/inverted scalar, tuple, open-equal, and non-finite bounds', () => {
    expect(isEmptyKeyBound('2026-05-10', '2026-05-01')).toBe(true);
    expect(isEmptyKeyBound(200, 100)).toBe(true);
    expect(isEmptyKeyBound(['a', 'z'], ['a', 'b'])).toBe(true);
    expect(isEmptyKeyBound(100, 100, true, false)).toBe(true);
    expect(isEmptyKeyBound(100, 100, false, true)).toBe(true);
    expect(isEmptyKeyBound(Number.NaN, 100)).toBe(true);
    expect(isEmptyKeyBound(100, Number.NaN)).toBe(true);
    expect(isEmptyKeyBound(Number.NEGATIVE_INFINITY, 100)).toBe(true);
    expect(isEmptyKeyBound(100, Number.POSITIVE_INFINITY)).toBe(true);
    expect(isEmptyKeyBound(['a', Number.NaN], ['a', 10])).toBe(true);

    expect(isEmptyKeyBound('2026-05-01', '2026-05-10')).toBe(false);
    expect(isEmptyKeyBound(100, 100)).toBe(false);
    expect(isEmptyKeyBound(100, 100, false, false)).toBe(false);
    expect(isEmptyKeyBound(['a', 'b'], ['a', 'z'])).toBe(false);
  });

  it('resolveBoundKeyRange returns empty without throwing IDBKeyRange DataError on inverted bounds', () => {
    expect(resolveBoundKeyRange('2026-05-10', '2026-05-01')).toEqual({ status: 'empty' });
    expect(resolveBoundKeyRange(200, 100)).toEqual({ status: 'empty' });
    expect(resolveBoundKeyRange(100, 100, { upperOpen: true })).toEqual({ status: 'empty' });
    expect(resolveBoundKeyRange(Number.NaN, 100)).toEqual({ status: 'empty' });
  });

  it('resolveBoundKeyRange returns ok with real IDBKeyRange for valid bounds', () => {
    const res = resolveBoundKeyRange('2026-05-01', '2026-05-10', { lowerOpen: false, upperOpen: true });
    expect(res.status).toBe('ok');
    if (res.status === 'ok') {
      expect(res.range.lower).toBe('2026-05-01');
      expect(res.range.upper).toBe('2026-05-10');
      expect(res.range.lowerOpen).toBe(false);
      expect(res.range.upperOpen).toBe(true);
    }
  });

  it('resolveBoundKeyRange distinguishes unavailable IDBKeyRange from empty bounds', () => {
    const saved = globalThis.IDBKeyRange;
    try {
      // @ts-expect-error testing non-IDB runtime
      globalThis.IDBKeyRange = undefined;
      expect(resolveBoundKeyRange('2026-05-10', '2026-05-01')).toEqual({ status: 'empty' });
      expect(resolveBoundKeyRange('2026-05-01', '2026-05-10')).toEqual({ status: 'unavailable' });
    } finally {
      globalThis.IDBKeyRange = saved;
    }
  });
});
