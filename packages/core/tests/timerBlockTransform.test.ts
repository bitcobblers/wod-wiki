import { describe, expect, it } from 'vitest';
import { applyAddTimerToNote, reconcileNoteBlocks } from '../src/index';

describe('applyAddTimerToNote', () => {
  it('inserts a starter timer block on an empty note or heading-only note', () => {
    const empty = applyAddTimerToNote('');
    expect(empty.action).toBe('inserted-starter');
    expect(empty.content).toBe('```time\n10:00\n```\n');
    expect(empty.content.slice(empty.cursorPos, empty.cursorPos + 5)).toBe('10:00');

    const headingOnly = applyAddTimerToNote('# Note\n');
    expect(headingOnly.action).toBe('inserted-starter');
    expect(headingOnly.content).toBe('# Note\n\n```time\n10:00\n```\n');
    expect(headingOnly.content.slice(headingOnly.cursorPos, headingOnly.cursorPos + 5)).toBe('10:00');
  });

  it('wraps unwrapped workout body after frontmatter and H1 when invoked without selection (WW-223)', () => {
    const source = [
      '---',
      'date: 2026-04-20',
      '---',
      '',
      '# Morning Session',
      '',
      '10:00 AMRAP',
      '10 Push-ups',
      '15 Air Squats',
      '',
    ].join('\n');

    const result = applyAddTimerToNote(source);
    expect(result.action).toBe('wrapped-block');
    expect(result.content).toBe([
      '---',
      'date: 2026-04-20',
      '---',
      '',
      '# Morning Session',
      '',
      '```time',
      '10:00 AMRAP',
      '10 Push-ups',
      '15 Air Squats',
      '```',
      '',
    ].join('\n'));
    expect(result.content.slice(result.cursorPos, result.cursorPos + 11)).toBe('10:00 AMRAP');

    const blocks = Object.values(reconcileNoteBlocks(result.content, { sourceRevision: 1 }));
    expect(blocks.filter((b) => b.kind === 'wod')).toHaveLength(1);
  });

  it('wraps a body paragraph starting at line 0 when the note has no H1 heading', () => {
    const source = '10:00 AMRAP\n10 Push-ups\n15 Air Squats';
    const result = applyAddTimerToNote(source);
    expect(result.action).toBe('wrapped-block');
    expect(result.content).toBe('```time\n10:00 AMRAP\n10 Push-ups\n15 Air Squats\n```');
    expect(result.content.slice(result.cursorPos, result.cursorPos + 11)).toBe('10:00 AMRAP');
  });

  it('wraps contiguous unwrapped markdown body after H1 and stops before an existing fenced block', () => {
    const source = [
      '# Day',
      '',
      '10:00 AMRAP',
      '10 Push-ups',
      '',
      '15 Air Squats',
      '',
      '```time',
      '5:00 Run',
      '```',
      '',
    ].join('\n');

    const result = applyAddTimerToNote(source);
    expect(result.action).toBe('wrapped-block');
    expect(result.content).toBe([
      '# Day',
      '',
      '```time',
      '10:00 AMRAP',
      '10 Push-ups',
      '',
      '15 Air Squats',
      '```',
      '',
      '```time',
      '5:00 Run',
      '```',
      '',
    ].join('\n'));
    expect(result.content.slice(result.cursorPos, result.cursorPos + 11)).toBe('10:00 AMRAP');

    const blocks = Object.values(reconcileNoteBlocks(result.content, { sourceRevision: 1 }));
    expect(blocks.filter((b) => b.kind === 'wod')).toHaveLength(2);
  });

  it('falls back to a starter timer block when all body content is already fenced', () => {
    const source = '# Day\n\n```time\n5:00 Run\n```\n';
    const result = applyAddTimerToNote(source);
    expect(result.action).toBe('inserted-starter');
    expect(result.content).toBe('# Day\n\n```time\n5:00 Run\n```\n\n```time\n10:00\n```\n');
    expect(result.content.slice(result.cursorPos, result.cursorPos + 5)).toBe('10:00');
  });

  it('wraps an explicit non-empty selection inside markdown and trims boundary blank lines', () => {
    const source = '# Day\n\nWarmup notes\n\n10:00 AMRAP\n5 Pull-ups\n\nCooldown\n';
    const from = source.indexOf('\n10:00 AMRAP');
    const to = source.indexOf('Cooldown') - 1;
    const result = applyAddTimerToNote(source, { from, to });

    expect(result.action).toBe('wrapped-selection');
    expect(result.content).toBe('# Day\n\nWarmup notes\n\n```time\n10:00 AMRAP\n5 Pull-ups\n```\n\nCooldown\n');
    expect(result.content.slice(result.cursorPos, result.cursorPos + 11)).toBe('10:00 AMRAP');
  });

  it('wraps only the active markdown section when a collapsed cursor sits inside it', () => {
    const source = [
      '# Day',
      '',
      'Warmup notes',
      '',
      '```time',
      '5:00 Run',
      '```',
      '',
      '3 rounds',
      '10 Burpees',
      '',
    ].join('\n');
    const cursorInSecond = source.indexOf('Burpees');
    const result = applyAddTimerToNote(source, { from: cursorInSecond, to: cursorInSecond });

    expect(result.action).toBe('wrapped-block');
    expect(result.content).toBe([
      '# Day',
      '',
      'Warmup notes',
      '',
      '```time',
      '5:00 Run',
      '```',
      '',
      '```time',
      '3 rounds',
      '10 Burpees',
      '```',
      '',
    ].join('\n'));
    expect(result.content.slice(result.cursorPos, result.cursorPos + 8)).toBe('3 rounds');
  });

  it('wraps unwrapped body when collapsed cursor sits on the H1 title rather than inside the body', () => {
    const source = '# Day\n\n10:00 AMRAP\n10 Push-ups\n';
    const result = applyAddTimerToNote(source, { from: 2, to: 2 });

    expect(result.action).toBe('wrapped-block');
    expect(result.content).toBe('# Day\n\n```time\n10:00 AMRAP\n10 Push-ups\n```\n');
    expect(result.content.slice(result.cursorPos, result.cursorPos + 11)).toBe('10:00 AMRAP');
  });

  it('does not nest fences when selection overlaps an existing fenced block', () => {
    const source = '# Day\n\n```time\n5:00 Run\n```\n';
    const from = source.indexOf('```time');
    const to = source.length;
    const result = applyAddTimerToNote(source, { from, to });

    expect(result.action).toBe('inserted-starter');
    expect(result.content).toBe('# Day\n\n```time\n5:00 Run\n```\n\n```time\n10:00\n```\n');
  });
});
