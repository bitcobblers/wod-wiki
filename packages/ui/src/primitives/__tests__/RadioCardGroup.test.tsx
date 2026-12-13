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

    // ArrowUp moves backward and wraps from first -> last
    fireEvent.keyDown(dark, { key: 'ArrowUp' });
    expect(light.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(light);

    fireEvent.keyDown(light, { key: 'ArrowUp' });
    expect(system.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(system);

    fireEvent.keyDown(system, { key: 'ArrowUp' });
    expect(dark.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(dark);

    // ArrowDown wraps from last -> first
    fireEvent.keyDown(dark, { key: 'ArrowDown' });
    expect(system.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(system);
  });

  test('skips disabled options during ArrowUp/ArrowDown/Home/End navigation and ignores disabled clicks', () => {
    const disabledOptions: RadioCardOption<'a' | 'b' | 'c' | 'd'>[] = [
      { value: 'a', label: 'Alpha', testId: 'opt-a', disabled: true },
      { value: 'b', label: 'Beta', testId: 'opt-b' },
      { value: 'c', label: 'Gamma', testId: 'opt-c', disabled: true },
      { value: 'd', label: 'Delta', testId: 'opt-d' },
    ];

    function DisabledHarness() {
      const [val, setVal] = useState<'a' | 'b' | 'c' | 'd'>('b');
      return (
        <RadioCardGroup
          ariaLabel="Disabled options test"
          options={disabledOptions}
          value={val}
          onValueChange={setVal}
        />
      );
    }

    render(<DisabledHarness />);

    const a = screen.getByTestId('opt-a');
    const b = screen.getByTestId('opt-b');
    const c = screen.getByTestId('opt-c');
    const d = screen.getByTestId('opt-d');

    expect(a.getAttribute('aria-disabled')).toBe('true');
    expect(a.hasAttribute('disabled')).toBe(true);
    expect(c.getAttribute('aria-disabled')).toBe('true');
    expect(b.getAttribute('tabindex')).toBe('0');
    expect(d.getAttribute('tabindex')).toBe('-1');

    // Clicking disabled option does not change selection
    fireEvent.click(c);
    expect(b.getAttribute('aria-checked')).toBe('true');
    expect(c.getAttribute('aria-checked')).toBe('false');

    // ArrowDown skips disabled 'c' and lands on 'd'
    b.focus();
    fireEvent.keyDown(b, { key: 'ArrowDown' });
    expect(d.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(d);

    // ArrowDown wraps past disabled 'a' to 'b'
    fireEvent.keyDown(d, { key: 'ArrowDown' });
    expect(b.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(b);

    // ArrowUp wraps past disabled 'a' to 'd'
    fireEvent.keyDown(b, { key: 'ArrowUp' });
    expect(d.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(d);

    // Home jumps to first enabled option ('b'), skipping disabled 'a'
    fireEvent.keyDown(d, { key: 'Home' });
    expect(b.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(b);

    // End jumps to last enabled option ('d')
    fireEvent.keyDown(b, { key: 'End' });
    expect(d.getAttribute('aria-checked')).toBe('true');
    expect(document.activeElement).toBe(d);
  });
});

