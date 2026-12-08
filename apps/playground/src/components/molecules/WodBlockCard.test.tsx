import React from 'react';
import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { WodBlockCard } from './WodBlockCard';

describe('WodBlockCard', () => {
  afterEach(() => {
    cleanup();
  });

  it('renders timer and log dialect badges and preserves multi-line indentation', () => {
    const { container } = render(
      <div>
        <WodBlockCard
          dialect="time"
          title="EMOM Conditioning"
          timerHint="10:00"
          statementCount={3}
          content={'10:00 EMOM\n  5 Kettlebell Swings 24kg\n  *1:00 Rest'}
        />
        <WodBlockCard
          dialect="log"
          title="Strength Log"
          statementCount={1}
          content="5-5-5 Back Squat 225lb"
        />
      </div>,
    );

    expect(screen.getByText('timer')).toBeDefined();
    expect(screen.getByText('log')).toBeDefined();
    expect(container.querySelector('[data-dialect="time"]')).not.toBeNull();
    expect(container.querySelector('[data-dialect="log"]')).not.toBeNull();
    expect(screen.getByText('EMOM Conditioning')).toBeDefined();
    expect(screen.getAllByText('10:00').length).toBe(2);
    expect(screen.getByText('3 steps')).toBeDefined();
    expect(screen.getByText(/Kettlebell Swings/)).toBeDefined();
  });

  it('highlights duration, rep, resistance, rest, and rounds metrics semantically', () => {
    const { container } = render(
      <WodBlockCard
        dialect="time"
        content={'(3)\n  21 Thrusters 95lb\n  400m Run\n  :60 Rest #benchmark'}
      />,
    );

    expect(container.querySelector('[data-metric-type="rounds"]')?.textContent).toBe('(3)');
    expect(container.querySelector('[data-metric-type="rep"]')?.textContent).toBe('21');
    expect(container.querySelector('[data-metric-type="resistance"]')?.textContent).toBe('95lb');
    expect(container.querySelector('[data-metric-type="distance"]')?.textContent).toBe('400m');
    expect(container.querySelector('[data-metric-type="duration"]')?.textContent).toBe(':60');
    expect(container.querySelector('[data-metric-type="rest"]')?.textContent).toBe('Rest');
    expect(container.querySelector('[data-metric-type="tag"]')?.textContent).toBe('#benchmark');
  });

  it('caps visible lines cleanly when maxLines is specified', () => {
    const { container } = render(
      <WodBlockCard
        dialect="time"
        maxLines={2}
        content={'21-15-9\n  Thrusters 95/65\n  Pull-ups\n  Box Jumps'}
      />,
    );

    expect(container.textContent).toContain('  Thrusters 95/65');
    expect(screen.queryByText(/Box Jumps/)).toBeNull();
    expect(screen.getByText('+2 more lines')).toBeDefined();
  });

  it('forwards focusProps and click events when interactive', () => {
    const onClick = mock(() => {});
    const { container } = render(
      <WodBlockCard
        dialect="time"
        title="Fran"
        content={'21-15-9\n  Thrusters 95lb\n  Pull-ups'}
        focusProps={{
          'data-nav-id': 'preview-block-0',
          'data-nav-focused': true,
          tabIndex: 0,
          ref: () => {},
          onFocus: () => {},
        }}
        onClick={onClick}
      />,
    );

    const button = container.querySelector('button[data-nav-id="preview-block-0"]');
    expect(button).not.toBeNull();
    fireEvent.click(button!);
    expect(onClick.mock.calls.length).toBe(1);
  });
});
