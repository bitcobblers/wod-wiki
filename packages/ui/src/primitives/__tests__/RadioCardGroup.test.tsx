import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, test } from 'vitest';
import { RadioCardGroup, type RadioCardOption } from '../index';

const OPTIONS: RadioCardOption<'system' | 'light' | 'dark'>[] = [
  { value: 'system', label: 'System', description: 'Follow OS', testId: 'opt-system' },
  { value: 'light', label: 'Light', description: 'Crisp light', testId: 'opt-light' },
  { value: 'dark', label: 'Dark', description: 'Relaxed dark', testId: 'opt-dark' },
];

function Harness() {
  const [val, setVal] = useState<'system' | 'light' | 'dark'>('system');
  return (
    <div>
      <h2 id="theme-heading">Interface Theme</h2>
      <RadioCardGroup
        ariaLabelledBy="theme-heading"
        options={OPTIONS}
        value={val}
        onValueChange={setVal}
        renderOption={(opt, { selected }) => (
          <div>
            <span>{opt.label}</span>
            <span>{selected ? 'active' : 'inactive'}</span>
          </div>
        )}
      />
    </div>
  );
}

describe('RadioCardGroup (WW-237)', () => {
  test('renders radiogroup with WAI-ARIA radio semantics, roving tabIndex, and keyboard wrap navigation', () => {
    render(<Harness />);

    const group = screen.getByRole('radiogroup', { name: 'Interface Theme' });
    expect(group.getAttribute('aria-labelledby')).toBe('theme-heading');

    const system = screen.getByTestId('opt-system');
    const light = screen.getByTestId('opt-light');
    const dark = screen.getByTestId('opt-dark');

    expect(system.getAttribute('role')).toBe('radio');
    expect(system.getAttribute('aria-checked')).toBe('true');
    expect(system.getAttribute('tabindex')).toBe('0');
    expect(light.getAttribute('aria-checked')).toBe('false');
    expect(light.getAttribute('tabindex')).toBe('-1');
    expect(dark.getAttribute('aria-checked')).toBe('false');
    expect(dark.getAttribute('tabindex')).toBe('-1');

    system.focus();
    fireEvent.keyDown(system, { key: 'ArrowRight' });
    expect(light.getAttribute('aria-checked')).toBe('true');
    expect(light.getAttribute('tabindex')).toBe('0');
    expect(document.activeElement).toBe(light);

    fireEvent.keyDown(light, { key: 'ArrowDown' });
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(dark);

    // Wraps from last -> first
    fireEvent.keyDown(dark, { key: 'ArrowRight' });
    expect(system.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(system);

    // Wraps from first -> last
    fireEvent.keyDown(system, { key: 'ArrowLeft' });
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(dark);

    fireEvent.keyDown(dark, { key: 'Home' });
    expect(system.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(system);

    fireEvent.keyDown(system, { key: 'End' });
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(dark);
  });
});
