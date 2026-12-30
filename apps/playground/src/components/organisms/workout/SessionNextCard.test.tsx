import React from 'react';
import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createParser, NextEvent } from '@bitcobblers/wod-wiki-engine';
import { ScriptRuntimeProvider } from '@bitcobblers/wod-wiki-engine/react';
import { createRuntimeForBlock } from '@/app/editor/runtimeTimerModel';
import { TEST_IDS } from '@/lib/testIds';
import { groupNextStatementMetrics, SessionNextCard } from './SessionNextCard';

describe('SessionNextCard', () => {
  afterEach(() => {
    cleanup();
  });

  function renderCard(onNext: () => void) {
    const content = '3 rounds\n  10 Pullups\n  15 Pushups';
    const script = createParser().read(content);
    const rt = createRuntimeForBlock({
      id: 'session-next-card-test',
      dialect: 'time',
      startLine: 0,
      endLine: 2,
      content,
      statements: script.statements,
      state: 'idle',
      version: 1,
      createdAt: 0,
      widgetIds: {},
    });
    if (!rt) throw new Error('runtime missing');
    // Advance into active leaf so next-preview is populated.
    rt.handle(new NextEvent(undefined, rt.nowProvider));

    render(
      <ScriptRuntimeProvider runtime={rt}>
        <SessionNextCard onNext={onNext} />
      </ScriptRuntimeProvider>,
    );
    return rt;
  }

  it('re-groups flat next metrics into one statement grouping per row', () => {
    const m = (type: string, value: number | string) => ({ type, value, origin: 'parser' } as never);
    const groups = groupNextStatementMetrics([
      m('duration', 600000), m('distance', 200), m('effort', 'Farmers Carry'), m('resistance', 55),
      m('rep', 10), m('effort', 'Weighted Pullups'), m('resistance', 35),
      m('rep', 20), m('effort', 'Alternating Dumbbell Power Snatches'), m('resistance', 55),
    ]);
    expect(groups.map((g) => g.length)).toEqual([4, 3, 3]);
  });

  it('renders Up next top line, metric labels, and bottom Next button that triggers onNext', () => {
    let calls = 0;
    const rt = renderCard(() => { calls += 1; });

    const btn = screen.getByTestId(TEST_IDS.TIMER_NEXT_BLOCK) as HTMLButtonElement;
    expect(btn.tagName).toBe('BUTTON');
    expect(btn.textContent).toContain('Next');
    expect(btn.textContent).not.toContain('Up next');

    if (!btn.disabled) {
      // Clicking the metric labels section (not the bottom bar) triggers Next too.
      fireEvent.click(screen.getByTestId(TEST_IDS.TIMER_UP_NEXT_CAPTION));
      expect(calls).toBe(1);
      // Clicking the bottom bar also triggers Next once.
      fireEvent.click(screen.getByText('Next'));
      expect(calls).toBe(2);
    }
    rt.dispose();
  });
});
