import { afterEach, describe, expect, it, vi } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { AppRail } from '../AppRail';
import { NavProvider } from '../NavContext';
import { NavigationDrawerProvider } from '../NavigationDrawerContext';
import { appNavTree } from '../appNavTree';

afterEach(() => {
  cleanup();
});

describe('AppRail accessibility & 5-zone labeled rail', () => {
  it('places all primary rail links and utilities inside a single <nav aria-label="Primary"> landmark', () => {
    const { container, getByRole, getByTestId } = render(
      <MemoryRouter initialEntries={['/']}>
        <NavProvider tree={appNavTree}>
          <AppRail onSearch={() => {}} />
        </NavProvider>
      </MemoryRouter>,
    );

    const primary = getByRole('navigation', { name: 'Primary' });
    const allControls = Array.from(container.querySelectorAll('button, a'));
    const navControls = Array.from(primary.querySelectorAll('button, a'));

    // Every interactive rail control lives inside `<nav aria-label="Primary">` (no fragmented links outside nav)
    expect(navControls.length).toBeGreaterThan(0);
    expect(navControls.length).toBe(allControls.length);

    for (const el of navControls) {
      const name = el.getAttribute('aria-label') || el.textContent;
      expect(name).toBeTruthy();
      expect(el.getAttribute('title')).toBeTruthy();
    }

    // Active destination carries aria-current="page" (single winner)
    const activeControls = container.querySelectorAll('[aria-current="page"]');
    expect(activeControls).toHaveLength(1);
    expect(activeControls[0]).toBe(getByTestId('nav-l1-home'));
  });

  it('renders 5 labeled task zones (Journal, Library, Analyze, Catalog, Guides) + bottom utility footer without Buy Me a Coffee', () => {
    const { container, getByRole, getByTestId } = render(
      <MemoryRouter initialEntries={['/']}>
        <NavProvider tree={appNavTree}>
          <AppRail onSearch={() => {}} />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('[data-testid="nav-l1-home"]')).toHaveLength(1);
    expect(getByTestId('nav-l1-divider-home')).toBeTruthy();

    const primary = getByRole('navigation', { name: 'Primary' });
    const buttons = Array.from(primary.querySelectorAll('button'));
    const testIds = buttons.map(b => b.getAttribute('data-testid'));

    expect(testIds).toEqual([
      'nav-l1-home',
      'nav-l1-journal',
      'nav-l1-library',
      'nav-l1-analyze',
      'nav-l1-catalog',
      'nav-l1-guides',
      'nav-l1-search',
      'nav-quick-utilities',
      'nav-settings',
    ]);

    // Visible labels on all 5 primary task zones
    for (const [testId, expectedLabel] of [
      ['nav-l1-journal', 'Journal'],
      ['nav-l1-library', 'Library'],
      ['nav-l1-analyze', 'Analyze'],
      ['nav-l1-catalog', 'Catalog'],
      ['nav-l1-guides', 'Guides'],
      ['nav-l1-search', 'Find'],
      ['nav-quick-utilities', 'Quick'],
      ['nav-settings', 'Settings'],
    ] as const) {
      expect(getByTestId(testId).textContent).toContain(expectedLabel);
    }

    // Buy Me a Coffee moved out of L1 into Settings -> System / About
    expect(container.querySelector('a[href*="buymeacoffee"]')).toBeNull();

    // Settings preserves bottom-anchored version tooltip for smoke checks
    const settingsBtn = getByTestId('nav-settings');
    const settingsTooltip = settingsBtn.querySelector('[role="tooltip"]');
    expect(settingsTooltip).not.toBeNull();
    expect(settingsTooltip?.textContent).toMatch(/v.+/);
  });

  it('clears previous L1 active highlight cleanly after visiting /equipment or /tags', () => {
    const { container, getByTestId } = render(
      <MemoryRouter initialEntries={['/equipment']}>
        <NavProvider tree={appNavTree}>
          <AppRail onSearch={() => {}} />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(getByTestId('nav-l1-catalog').getAttribute('aria-current')).toBe('page');
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);

    // Navigate to Journal — Catalog highlight must clear completely
    fireEvent.click(getByTestId('nav-l1-journal'));
    expect(getByTestId('nav-l1-journal').getAttribute('aria-current')).toBe('page');
    expect(getByTestId('nav-l1-catalog').getAttribute('aria-current')).toBeNull();
    expect(container.querySelectorAll('[aria-current="page"]')).toHaveLength(1);
  });

  it('opens the Quick Utility Popover with Theme and Units controls', async () => {
    const { getByTestId } = render(
      <MemoryRouter initialEntries={['/journal']}>
        <NavProvider tree={appNavTree}>
          <AppRail onSearch={() => {}} />
        </NavProvider>
      </MemoryRouter>,
    );

    fireEvent.click(getByTestId('nav-quick-utilities'));
    await waitFor(() => {
      expect(screen.getByTestId('nav-quick-utilities-popover')).toBeTruthy();
    });
    expect(screen.getByTestId('quick-theme-light')).toBeTruthy();
    expect(screen.getByTestId('quick-theme-dark')).toBeTruthy();
    expect(screen.getByTestId('quick-unit-kg')).toBeTruthy();
    expect(screen.getByTestId('quick-unit-lb')).toBeTruthy();
  });

  it('renders visible labels, >=44px rows, dividers, and no floating tooltips in mobile-list mode', () => {
    const { container, getByTestId } = render(
      <MemoryRouter initialEntries={['/']}>
        <NavProvider tree={appNavTree}>
          <AppRail variant="mobile-list" onSearch={() => {}} />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(container.querySelectorAll('[role="tooltip"]')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="nav-l1-home"]')).toHaveLength(1);
    expect(getByTestId('nav-l1-divider-home')).toBeTruthy();
    expect(getByTestId('nav-l1-divider-analytics')).toBeTruthy();
    expect(getByTestId('nav-l1-divider-catalog')).toBeTruthy();
    expect(getByTestId('nav-l1-divider-learn')).toBeTruthy();

    const controls = Array.from(container.querySelectorAll('button, a'));
    expect(controls.length).toBeGreaterThan(0);
    for (const el of controls) {
      expect(el.className).toContain('min-h-11');
      expect(el.textContent?.trim()).toBeTruthy();
    }

    for (const [testId, expectedText] of [
      ['nav-l1-home', 'Home'],
      ['nav-l1-journal', 'Journal'],
      ['nav-l1-library', 'Library'],
      ['nav-l1-analyze', 'Analyze'],
      ['nav-l1-catalog', 'Catalog'],
      ['nav-l1-guides', 'Guides'],
      ['nav-l1-search', 'Find'],
      ['nav-quick-utilities', 'Quick'],
      ['nav-settings', 'Settings'],
    ] as const) {
      expect(getByTestId(testId).textContent).toContain(expectedText);
    }

    const homeBtn = getByTestId('nav-l1-home');
    expect(homeBtn.getAttribute('aria-current')).toBe('page');
    expect(homeBtn.className).toContain('bg-primary/12');
  });

  it('keeps MobileSidebar open when tapping an inactive L1 section with an L2 panel and closes on active/Settings tap', () => {
    const closeSpy = vi.fn();
    const { getByTestId } = render(
      <MemoryRouter initialEntries={['/']}>
        <NavProvider tree={appNavTree}>
          <NavigationDrawerProvider close={closeSpy}>
            <AppRail variant="mobile-list" onSearch={() => {}} />
          </NavigationDrawerProvider>
        </NavProvider>
      </MemoryRouter>,
    );

    fireEvent.click(getByTestId('nav-l1-library'));
    expect(closeSpy).not.toHaveBeenCalled();

    fireEvent.click(getByTestId('nav-settings'));
    expect(closeSpy).toHaveBeenCalledTimes(1);
  });
});
