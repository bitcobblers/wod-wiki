import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { NavbarBreadcrumb } from '../NavbarBreadcrumb';
import type { NavItem } from '../navTypes';

afterEach(cleanup);

const analyzeL1: NavItem = {
  id: 'nav-analyze',
  label: 'Analyze',
  action: { type: 'route', to: '/analytics' },
} as unknown as NavItem;

function renderBreadcrumb(overrides: Partial<Parameters<typeof NavbarBreadcrumb>[0]> = {}) {
  const onNavigate = vi.fn();
  render(
    <NavbarBreadcrumb
      activeL1={analyzeL1}
      crumbTitle="Recovery & Readiness"
      onNavigate={onNavigate}
      {...overrides}
    />,
  );
  return { onNavigate };
}

describe('NavbarBreadcrumb (WW-308 mobile compaction)', () => {
  it('renders full Analyze › Recovery & Readiness trail for sm+ with accessible L1 name', () => {
    const { onNavigate } = renderBreadcrumb();

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const l1Button = within(nav).getByRole('button', { name: 'Analyze' });
    expect(l1Button.getAttribute('aria-current')).toBeNull();
    expect(l1Button.getAttribute('aria-label')).toBe('Analyze');
    // Compaction is CSS-only: label stays in the DOM, hidden below sm.
    expect(l1Button.className).toContain('sm:min-w-11');
    expect(l1Button.textContent).toContain('Analyze');
    expect(within(nav).getByText('›')).toBeTruthy();
    expect(within(nav).getByText('Recovery & Readiness')).toBeTruthy();

    fireEvent.click(l1Button);
    expect(onNavigate).toHaveBeenCalledWith('/analytics');
  });

  it('marks the L1 crumb aria-current="page" when no distinct sub-crumb title exists', () => {
    renderBreadcrumb({ crumbTitle: 'Analyze' });

    const l1Button = screen.getByRole('button', { name: 'Analyze' });
    expect(l1Button.getAttribute('aria-current')).toBe('page');
    expect(l1Button.getAttribute('aria-label')).toBeNull();
    // No hidden-sm classes when the L1 is the page itself.
    expect(l1Button.className).not.toContain('hidden sm:inline');
    expect(screen.queryByText('›')).toBeNull();
  });

  it('keeps crumbTitle rendering when no activeL1 exists (bare pages)', () => {
    renderBreadcrumb({ activeL1: null });

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(within(nav).queryByRole('button')).toBeNull();
    expect(within(nav).getByText('Recovery & Readiness')).toBeTruthy();
  });

  it('mobile compaction classes present: chevron sm:hidden, label hidden sm:inline, separator hidden sm:inline', () => {
    renderBreadcrumb();

    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    const chevron = nav.querySelector('svg.lucide-chevron-left');
    expect(chevron).toBeTruthy();
    expect(chevron!.getAttribute('class')).toContain('sm:hidden');
    expect(chevron!.getAttribute('aria-hidden')).toBe('true');

    const l1Button = within(nav).getByRole('button', { name: 'Analyze' });
    const label = Array.from(l1Button.querySelectorAll('span')).find((el) => el.textContent === 'Analyze');
    expect(label).toBeTruthy();
    expect(label!.className).toContain('hidden sm:inline');

    const separator = within(nav).getByText('›');
    expect(separator.className).toContain('hidden sm:inline');
  });

  it('mobile-compacted L1 keeps min touch target height (min-h-11)', () => {
    renderBreadcrumb();
    const l1Button = screen.getByRole('button', { name: 'Analyze' });
    expect(l1Button.className).toContain('min-h-11');
  });

  it('WW-308: mobile compaction classes keep Recovery & Readiness untruncated at 375px', () => {
    renderBreadcrumb();

    // Tighter gap on mobile, restored on sm+.
    const nav = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(nav.className).toContain('gap-0.5 sm:gap-1');

    // Tighter L1 paddings/min-width on mobile; touch height preserved.
    const l1Button = screen.getByRole('button', { name: 'Analyze' });
    expect(l1Button.className).toContain('px-0.5 sm:px-1.5');
    expect(l1Button.className).toContain('min-w-8 sm:min-w-11');
    expect(l1Button.className).toContain('min-h-11');

    // 13px mobile crumb title claims full remaining flex width; text-sm restored on sm+.
    const title = within(nav).getByText('Recovery & Readiness');
    expect(title.className).toContain('text-[13px] sm:text-sm');
    expect(title.className).toContain('flex-1');
    expect(title.className).toContain('truncate');
  });

  it('WW-320: uses backTo override when navigating from dashboard sub-views', () => {
    const { onNavigate } = renderBreadcrumb({ backTo: '/dashboards' });
    const l1Button = screen.getByRole('button', { name: 'Analyze' });
    fireEvent.click(l1Button);
    expect(onNavigate).toHaveBeenCalledWith('/dashboards');
  });
});
