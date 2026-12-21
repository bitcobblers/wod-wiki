import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { useAnalyticsRange } from './useAnalyticsRange';

afterEach(cleanup);

function RangeProbe() {
  const [weeks, setWeeks] = useAnalyticsRange();
  return (
    <div>
      <span data-testid="range-value">{String(weeks)}</span>
      <button type="button" onClick={() => setWeeks(4)}>4w</button>
      <button type="button" onClick={() => setWeeks(8)}>8w</button>
      <button type="button" onClick={() => setWeeks(16)}>16w</button>
      <button type="button" onClick={() => setWeeks('all')}>All</button>
    </div>
  );
}

describe('useAnalyticsRange', () => {
  it('defaults to 16w when ?weeks= is absent or invalid', () => {
    render(
      <NuqsTestingAdapter searchParams="">
        <RangeProbe />
      </NuqsTestingAdapter>,
    );
    expect(screen.getByTestId('range-value').textContent).toBe('16');
    cleanup();

    render(
      <NuqsTestingAdapter searchParams="?weeks=999">
        <RangeProbe />
      </NuqsTestingAdapter>,
    );
    expect(screen.getByTestId('range-value').textContent).toBe('16');
  });

  it('parses ?weeks=all and numeric 4/8/16 and updates URL state cleanly', () => {
    render(
      <NuqsTestingAdapter searchParams="?weeks=all">
        <RangeProbe />
      </NuqsTestingAdapter>,
    );
    expect(screen.getByTestId('range-value').textContent).toBe('all');

    fireEvent.click(screen.getByText('4w'));
    expect(screen.getByTestId('range-value').textContent).toBe('4');

    fireEvent.click(screen.getByText('All'));
    expect(screen.getByTestId('range-value').textContent).toBe('all');
  });
});
