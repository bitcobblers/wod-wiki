import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ChromecastRemoteControl } from './ChromecastRemoteControl';

describe('ChromecastRemoteControl', () => {
  afterEach(() => {
    cleanup();
  });

  it('invokes direction, select, back, home, play/pause, and stop callbacks when clicked', () => {
    const onDirection = vi.fn();
    const onSelect = vi.fn();
    const onBack = vi.fn();
    const onHome = vi.fn();
    const onPlayPause = vi.fn();
    const onStop = vi.fn();

    render(
      <ChromecastRemoteControl
        variant="full"
        focusedLabel="library-0"
        isPlaying={true}
        onDirection={onDirection}
        onSelect={onSelect}
        onBack={onBack}
        onHome={onHome}
        onPlayPause={onPlayPause}
        onStop={onStop}
      />,
    );

    expect(screen.getByText('library-0')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Remote Up' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remote Down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remote Left' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remote Right' }));
    expect(onDirection.mock.calls.map((c) => c[0])).toEqual([
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]);

    fireEvent.click(screen.getByRole('button', { name: 'Remote Select' }));
    expect(onSelect).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remote Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remote Home' }));
    expect(onHome).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remote Pause' }));
    expect(onPlayPause).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Remote Stop' }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('dispatches document keydown events when callbacks are omitted', () => {
    const keys: string[] = [];
    const listener = (e: KeyboardEvent) => {
      keys.push(e.key);
    };
    document.addEventListener('keydown', listener);

    render(<ChromecastRemoteControl variant="compact" />);
    fireEvent.click(screen.getByRole('button', { name: 'Remote Down' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remote Select' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remote Back' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remote Play' }));

    document.removeEventListener('keydown', listener);
    expect(keys).toEqual(['ArrowDown', 'Enter', 'Escape', 'MediaPlayPause']);
  });

  it.each(['full', 'compact'] as const)('WW-384: action buttons carry min-h-11 touch target sizing in %s variant', (variant) => {
    render(
      <ChromecastRemoteControl
        variant={variant}
        isPlaying={false}
        onHome={vi.fn()}
        onPlayPause={vi.fn()}
        onStop={vi.fn()}
      />,
    );

    for (const name of ['Remote Back', 'Remote Home', 'Remote Play', 'Remote Stop']) {
      const btn = screen.getByRole('button', { name });
      expect(btn.className.split(/\s+/)).toContain('min-h-11');
      expect(btn.className.split(/\s+/)).not.toContain('h-10');
      expect(btn.className.split(/\s+/)).not.toContain('h-9');
    }
  });

  it('WW-384: compact D-pad Up/Down buttons use min-h-11 instead of h-9', () => {
    render(<ChromecastRemoteControl variant="compact" />);
    for (const name of ['Remote Up', 'Remote Down']) {
      const btn = screen.getByRole('button', { name });
      expect(btn.className.split(/\s+/)).toContain('min-h-11');
      expect(btn.className.split(/\s+/)).not.toContain('h-9');
    }
  });
});
