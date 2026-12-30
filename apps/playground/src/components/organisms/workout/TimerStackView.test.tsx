import React from 'react';
import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { TimerStackView, getPrimaryTimerFontSizePx } from './TimerStackView';
import { groupNextStatementMetrics } from './NextMetricLabels';

describe('TimerStackView', () => {
  afterEach(() => {
    cleanup();
  });

  const baseProps = {
    elapsedMs: 0,
    hasActiveBlock: true,
    onStart: () => {},
    onPause: () => {},
    onStop: () => {},
    onNext: () => {},
    isRunning: false,
  };

  it('replaces the raw hero heading with session-column metric label chips when stack items carry display metrics', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Farmers Carry 200 m 55 lb',
          format: 'up',
          accumulatedMs: 45000,
        }}
        stackItems={[
          {
            isLeaf: true,
            label: 'Farmers Carry 200 m 55 lb',
            depth: 2,
            displayRows: [[
              { type: 'distance', value: 200, unit: 'm', image: '200 m', origin: 'parser' },
              { type: 'effort', value: 'Farmers Carry', image: 'Farmers Carry', origin: 'parser' },
              { type: 'resistance', value: 55, unit: 'lb', image: '55 lb', origin: 'parser' },
            ]],
          },
        ]}
      />,
    );

    // Metric chips render labels inside an accessible heading group (no bare h2 text).
    expect(screen.getByRole('heading', { name: 'Farmers Carry 200 m 55 lb' })).toBeDefined();
    expect(document.querySelector('h2')).toBeNull();
    expect(screen.getByText('200 m')).toBeDefined();
    expect(screen.getByText('Farmers Carry')).toBeDefined();
    expect(screen.getByText('55 lb')).toBeDefined();
  });

  it('renders nested round loops outermost-to-innermost from stack round memory', () => {
    const makeRoundItem = (depth: number, current: number, total: number) => ({
      depth,
      isLeaf: false,
      label: 'Round',
      displayRows: [],
      block: {
        blockType: 'Rounds',
        getMemoryByTag: (tag: string) => (tag === 'round' ? [{ metrics: [{ current, total }] }] : []),
      },
    });

    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{ id: 't', ownerId: 'b', timerMemoryId: '', label: 'Work', format: 'up', accumulatedMs: 0 }}
        stackItems={[makeRoundItem(0, 1, 5), makeRoundItem(1, 2, 3)]}
      />,
    );

    expect(screen.getByLabelText('Round 1 of 5')).toBeDefined();
    expect(screen.getByLabelText('Round 2 of 3')).toBeDefined();
  });

  // ── Primary timer font: width and height bounds (digits must actually fit) ──

  it('keeps digits narrower than the panel and grows with width', () => {
    const mediumPanelFont = getPrimaryTimerFontSizePx(800, false);
    const widePanelFont = getPrimaryTimerFontSizePx(1400, false);

    expect(widePanelFont).toBeGreaterThan(mediumPanelFont);
    // "00:00" at font F spans ≈3.1·F — the readout must fit the measured width.
    expect(mediumPanelFont * 3.1).toBeLessThanOrEqual(800);
    expect(widePanelFont * 3.1).toBeLessThanOrEqual(1400);
  });

  it('caps the font by measured height so digits fit short embedded panels', () => {
    // Wide but short (bounded hero pane): the 128px width floor must not win —
    // the digits have to fit the band left under the fixed chrome above and
    // below the clock (labels, secondary chips, controls).
    const shortFont = getPrimaryTimerFontSizePx(1200, false, 400);
    expect(shortFont).toBeLessThanOrEqual(400 - 240);
    expect(shortFont).toBeLessThan(getPrimaryTimerFontSizePx(1200, false));

    // Monotonic in height; unmeasured height keeps width-only sizing.
    expect(getPrimaryTimerFontSizePx(1200, false, 700))
      .toBeGreaterThanOrEqual(getPrimaryTimerFontSizePx(1200, false, 400));
    expect(getPrimaryTimerFontSizePx(1200, false, 0))
      .toBe(getPrimaryTimerFontSizePx(1200, false));
  });

  it('uses smaller font in compact mode than default mode at same width', () => {
    const width = 768;
    const compactFont = getPrimaryTimerFontSizePx(width, true);
    const defaultFont = getPrimaryTimerFontSizePx(width, false);

    expect(compactFont).toBeLessThan(defaultFont);
    const phoneFont = getPrimaryTimerFontSizePx(375, true);
    expect(phoneFont).toBeGreaterThan(56);
    expect(phoneFont).toBeLessThanOrEqual(96);
    // Digits still fit inside the phone width with breathing room.
    expect(phoneFont * 3.1).toBeLessThan(375);
  });

  // ── Primary timer rendering ──
  it('renders primary timer label and time', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Thrusters',
          format: 'up',
          accumulatedMs: 65000,
        }}
      />,
    );

    expect(screen.getByText('Thrusters')).toBeDefined();
    expect(screen.getByText('01:05')).toBeDefined();
  });

  // ── Secondary timer list ──
  it('renders secondary timers as compact cards', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-primary',
          ownerId: 'block-primary',
          timerMemoryId: '',
          label: 'Rest',
          format: 'down',
          durationMs: 60000,
          accumulatedMs: 15000,
        }}
        secondaryTimers={[
          {
            id: 'timer-amrap',
            ownerId: 'block-amrap',
            timerMemoryId: '',
            label: 'AMRAP',
            format: 'down',
            durationMs: 1200000,
            accumulatedMs: 300000,
          },
          {
            id: 'timer-round',
            ownerId: 'block-round',
            timerMemoryId: '',
            label: 'Round',
            format: 'up',
            accumulatedMs: 47000,
          },
        ]}
        timerStates={
          new Map([
            ['block-amrap', { elapsed: 300000, duration: 1200000, format: 'down' as const }],
            ['block-round', { elapsed: 47000, duration: undefined, format: 'up' as const }],
          ])
        }
      />,
    );

    expect(screen.getByText('AMRAP')).toBeDefined();
    expect(screen.getByText('15:00')).toBeDefined(); // 1200000 - 300000 = 900000ms = 15:00
    expect(screen.getByText('Round')).toBeDefined();
    expect(screen.getByText('00:47')).toBeDefined();
  });

  it('hides secondary timer section when secondaryTimers is undefined', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Workout',
          format: 'up',
        }}
      />,
    );

    // Only primary label should appear
    expect(screen.getByText('Workout')).toBeDefined();
    expect(screen.queryByTitle('AMRAP')).toBeNull();
  });

  it('hides secondary timer section when secondaryTimers is empty', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Workout',
          format: 'up',
        }}
        secondaryTimers={[]}
      />,
    );

    expect(screen.getByText('Workout')).toBeDefined();
    // No secondary timer wrapper should be present
    const timerElements = screen.queryAllByTitle(/AMRAP|Round/);
    expect(timerElements.length).toBe(0);
  });

  // ── Edge cases ──
  it('falls back to accumulatedMs when timerStates entry is missing', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-primary',
          ownerId: 'block-primary',
          timerMemoryId: '',
          label: 'Rest',
          format: 'down',
          durationMs: 60000,
          accumulatedMs: 10000,
        }}
        secondaryTimers={[
          {
            id: 'timer-orphan',
            ownerId: 'block-orphan',
            timerMemoryId: '',
            label: 'Orphan',
            format: 'up',
            accumulatedMs: 90000,
          },
        ]}
        // timerStates map intentionally empty — no entry for block-orphan
      />,
    );

    expect(screen.getByText('Orphan')).toBeDefined();
    expect(screen.getByText('01:30')).toBeDefined(); // 90000ms = 01:30
  });

  it('falls back to "Timer" label when secondary timer has no label', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-primary',
          ownerId: 'block-primary',
          timerMemoryId: '',
          label: 'Rest',
          format: 'down',
          durationMs: 60000,
          accumulatedMs: 10000,
        }}
        secondaryTimers={[
          {
            id: 'timer-no-label',
            ownerId: 'block-no-label',
            timerMemoryId: '',
            format: 'up',
            accumulatedMs: 5000,
          },
        ]}
      />,
    );

    expect(screen.getByText('Timer')).toBeDefined();
    expect(screen.getByText('00:05')).toBeDefined();
  });

  it('clamps countdown secondary timer to 0 when elapsed exceeds duration', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-primary',
          ownerId: 'block-primary',
          timerMemoryId: '',
          label: 'Rest',
          format: 'down',
          durationMs: 60000,
          accumulatedMs: 10000,
        }}
        secondaryTimers={[
          {
            id: 'timer-over',
            ownerId: 'block-over',
            timerMemoryId: '',
            label: 'Overdue',
            format: 'down',
            durationMs: 30000,
            accumulatedMs: 35000,
          },
        ]}
        timerStates={
          new Map([
            ['block-over', { elapsed: 35000, duration: 30000, format: 'down' as const }],
          ])
        }
      />,
    );

    expect(screen.getByText('Overdue')).toBeDefined();
    expect(screen.getByText('00:00')).toBeDefined(); // clamped, not negative
  });

  it('uses timerStates format when it differs from entry format', () => {
    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-primary',
          ownerId: 'block-primary',
          timerMemoryId: '',
          label: 'Rest',
          format: 'down',
          durationMs: 60000,
          accumulatedMs: 10000,
        }}
        secondaryTimers={[
          {
            id: 'timer-format-diff',
            ownerId: 'block-diff',
            timerMemoryId: '',
            label: 'Diff',
            format: 'up',
            durationMs: 120000,
            accumulatedMs: 60000,
          },
        ]}
        timerStates={
          new Map([
            // timerStates says down with 2m duration, entry says up
            ['block-diff', { elapsed: 60000, duration: 120000, format: 'down' as const }],
          ])
        }
      />,
    );

    // Should show remaining time (down) from timerStates: 120000 - 60000 = 60000ms = 01:00
    expect(screen.getByText('01:00')).toBeDefined();
  });

  it('handles many secondary timers without crashing', () => {
    const manyTimers = Array.from({ length: 10 }, (_, i) => ({
      id: `timer-${i}`,
      ownerId: `block-${i}`,
      timerMemoryId: '',
      label: `Timer ${i}`,
      format: 'up' as const,
      accumulatedMs: i * 1000,
    }));

    render(
      <TimerStackView
        {...baseProps}
        primaryTimer={{
          id: 'timer-primary',
          ownerId: 'block-primary',
          timerMemoryId: '',
          label: 'Rest',
          format: 'down',
          durationMs: 60000,
          accumulatedMs: 10000,
        }}
        secondaryTimers={manyTimers}
      />,
    );

    // All 10 should render
    for (let i = 0; i < 10; i++) {
      expect(screen.getByText(`Timer ${i}`)).toBeDefined();
    }
  });

  it('shows Continue controls when the workout is paused', () => {
    render(
      <TimerStackView
        {...baseProps}
        isPaused
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Workout',
          format: 'up',
          accumulatedMs: 65000,
        }}
      />,
    );

    expect(screen.getAllByTitle('Continue').length).toBeGreaterThan(0);
    expect(screen.getByText('Continue')).toBeDefined();
  });


  it('disables Next while paused and blocks click dispatch', () => {
    let nextCalls = 0;

    render(
      <TimerStackView
        {...baseProps}
        onNext={() => {
          nextCalls += 1;
        }}
        isPaused
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Workout',
          format: 'up',
          accumulatedMs: 65000,
        }}
      />,
    );

    const nextButton = screen.getByTitle('Next Block') as HTMLButtonElement;
    expect(nextButton.disabled).toBe(true);

    fireEvent.click(nextButton);
    expect(nextCalls).toBe(0);
  });

  it('WW-127/WW-314: constrains long up-next labels inside the Next card while Stop, Play and Next share one bottom line', () => {
    render(
      <TimerStackView
        {...baseProps}
        upNext="15 Kettlebell Swings 24 kg"
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'AMRAP 20:00',
          format: 'down',
          durationMs: 1200000,
          accumulatedMs: 5000,
        }}
      />,
    );

    const caption = screen.getByTestId('timer-up-next-caption');
    const nextButton = screen.getByTestId('timer-next-block');
    expect(caption.textContent).toContain('15 Kettlebell Swings 24 kg');
    expect(caption.className).toContain('w-full');
    expect(caption.className).toContain('overflow-hidden');
    expect(caption.className).toContain('min-w-0');
    expect(nextButton.getAttribute('aria-describedby')).toBe(caption.parentElement!.id);
    expect(caption.parentElement!.className).toContain('absolute');

    // Stop, Play/Pause and the Next card share one bottom action cluster
    // with no negative-margin layout compensation.
    const stopButton = screen.getByTestId('timer-stop-session');
    const playPauseButton = screen.getByTestId('timer-play-pause');
    expect(stopButton.className).toContain('h-12');
    expect(playPauseButton.className).toContain('h-12');

    const controlsRow = stopButton.parentElement!;
    expect(controlsRow.className).toContain('max-w-full');
    expect(controlsRow.className).not.toContain('-mt-');
    expect(controlsRow.contains(playPauseButton)).toBe(true);
    expect(controlsRow.contains(nextButton)).toBe(true);
  });

  it('WW-314: pre-start styles Start as primary CTA and Next Block as secondary outline', () => {
    render(
      <TimerStackView
        {...baseProps}
        isRunning={false}
        isPaused={false}
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Workout',
          format: 'up',
        }}
      />,
    );

    const playPause = screen.getByTestId('timer-play-pause');
    expect(playPause.className).toContain('bg-primary');
    expect(playPause.className).toContain('text-primary-foreground');

    const nextBlock = screen.getByTestId('timer-next-block');
    expect(nextBlock.className).not.toContain('bg-primary');
    expect(nextBlock.className).toContain('bg-muted');
  });

  it('WW-314: running flips Next Block to primary and Pause to secondary outline', () => {
    render(
      <TimerStackView
        {...baseProps}
        isRunning={true}
        isPaused={false}
        primaryTimer={{
          id: 'timer-1',
          ownerId: 'block-1',
          timerMemoryId: '',
          label: 'Workout',
          format: 'up',
        }}
      />,
    );

    const playPause = screen.getByTestId('timer-play-pause');
    expect(playPause.className).not.toContain('bg-primary');
    expect(playPause.className).toContain('bg-card');

    const nextBlock = screen.getByTestId('timer-next-block');
    expect(nextBlock.className).toContain('bg-primary');
    expect(nextBlock.className).toContain('text-primary-foreground');
  });

  it('re-groups flat next metrics into statement groups for the floating Next card', () => {
    const m = (type: string, value: number | string) => ({ type, value, origin: 'parser' } as never);
    const groups = groupNextStatementMetrics([
      m('duration', 600000), m('distance', 200), m('effort', 'Farmers Carry'), m('resistance', 55),
      m('rep', 10), m('effort', 'Weighted Pullups'), m('resistance', 35),
      m('rep', 20), m('effort', 'Dumbbell Snatches'), m('resistance', 55),
    ]);
    expect(groups.map((g) => g.length)).toEqual([4, 3, 3]);
  });
});
