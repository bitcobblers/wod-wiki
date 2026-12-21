import { afterEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import type { Location } from 'react-router-dom';
import { MenuList } from '../MenuList';
import type { MenuSpec } from '../menuModel';

let currentLoc: Location | null = null;
function LocProbe() {
  currentLoc = useLocation();
  return null;
}

function renderMenu(entries: MenuSpec, activeId?: string) {
  currentLoc = null;
  return render(
    <MemoryRouter initialEntries={['/note/1']}>
      <LocProbe />
      <MenuList entries={entries} activeId={activeId} />
    </MemoryRouter>,
  );
}

describe('MenuList', () => {
  afterEach(() => {
    cleanup();
  });

  it('invokes onRun when a run-affordance link row is clicked', () => {
    const onRun = mock(() => {});
    renderMenu([{ kind: 'link', id: 'workout-1', label: 'Fran', onRun, runIcon: 'play' }]);

    screen.getByText('Fran').click();
    expect(onRun).toHaveBeenCalled();
  });

  it('renders section labels above their entries', () => {
    renderMenu([
      {
        kind: 'section',
        id: 'sec',
        label: 'Recent entries',
        entries: [{ kind: 'link', id: 'e1', label: 'Fran' }],
      },
    ]);

    expect(screen.getByText('Recent entries')).toBeTruthy();
    expect(screen.getByText('Fran')).toBeTruthy();
  });

  it('hides WQL sections that resolved with no rows', () => {
    renderMenu([
      { kind: 'section', id: 'empty', label: 'Recent entries', entries: [] },
      { kind: 'link', id: 'plain', label: 'Plain link' },
    ]);

    expect(screen.queryByText('Recent entries')).toBeNull();
    expect(screen.getByText('Plain link')).toBeTruthy();
  });

  it('highlights exactly the row whose section id is active', () => {
    // The rail marks the current section by section id (the same id space
    // the scroll-spy dispatches). One row is highlighted; the rest share one
    // inactive style, so "dimmed" only ever means "not the current section".
    renderMenu(
      [
        { kind: 'link', id: 'welcome', label: 'Welcome', sectionId: 'tour-hero' },
        { kind: 'link', id: 'insights', label: 'Session Insights', sectionId: 'tour-section-insights' },
      ],
      'tour-section-insights',
    );

    const active = screen.getByText('Session Insights').closest('button')!;
    expect(active.getAttribute('aria-current')).toBe('page');
    expect(active.className).toContain('bg-primary/10');
    expect(active.className).toContain('font-semibold');
    expect(active.className).toContain('text-primary');

    const inactive = screen.getByText('Welcome').closest('button')!;
    expect(inactive.getAttribute('aria-current')).toBeNull();
    expect(inactive.className).not.toContain('bg-primary/10');
    expect(inactive.className).not.toContain('text-primary');
    expect(inactive.className).toContain('text-muted-foreground');
  });

  it('renders 2-part facet links as real <Link> + sibling filter button and supports onSelect', () => {
    const onSelect = mock(() => {});
    renderMenu([
      {
        kind: 'link',
        id: 'effort:fran',
        label: 'Fran',
        to: '/effort/fran',
        filterTo: '/notes?q=%3Anote%7Beffort%3Afran%7D',
        filterLabel: 'Filter notes by effort Fran',
      },
      {
        kind: 'link',
        id: 'unrecognized:zottman-curl',
        label: 'Zottman Curl',
        badge: 'define',
        onSelect,
        filterTo: '/notes?q=%3Anote%7Btext%3A%22Zottman%20Curl%22%7D',
      },
    ]);

    const primaryLink = screen.getByText('Fran').closest('a')!;
    expect(primaryLink.getAttribute('href')).toBe('/effort/fran');
    const filterBtn = screen.getByTestId('menu-filter-effort:fran');
    // Accessible siblings — never nested inside each other.
    expect(primaryLink.contains(filterBtn)).toBe(false);

    fireEvent.click(primaryLink);
    expect(currentLoc?.pathname).toBe('/effort/fran');

    fireEvent.click(filterBtn);
    expect(currentLoc?.pathname).toBe('/notes');
    expect(currentLoc?.search).toBe('?q=%3Anote%7Beffort%3Afran%7D');

    fireEvent.click(screen.getByText('Zottman Curl').closest('button')!);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it('enforces >=44px mobile touch targets and 12px section headings', () => {
    const onRun = mock(() => {});
    renderMenu([
      {
        kind: 'section',
        id: 'sec-touch',
        label: 'Efforts',
        entries: [
          {
            kind: 'link',
            id: 'effort:grace',
            label: 'Grace',
            to: '/effort/grace',
            filterTo: '/notes?q=%3Anote%7Beffort%3Agrace%7D',
            onRun,
          },
        ],
      },
    ]);

    const heading = screen.getByText('Efforts');
    expect(heading.className).toContain('text-xs');
    expect(heading.className).not.toContain('text-[10px]');

    const rowLink = screen.getByText('Grace').closest('a')!;
    expect(rowLink.className).toContain('max-lg:min-h-11');

    const filterBtn = screen.getByTestId('menu-filter-effort:grace');
    expect(filterBtn.className).toContain('max-lg:min-h-11');
    expect(filterBtn.className).toContain('max-lg:min-w-11');
    expect(filterBtn.className).toContain('text-foreground/75');
    expect(filterBtn.className).not.toContain('text-muted-foreground/55');

    const runBtn = screen.getByTitle('Start workout');
    expect(runBtn.className).toContain('max-lg:min-h-11');
    expect(runBtn.className).toContain('max-lg:min-w-11');
    expect(runBtn.className).toContain('focus-visible:opacity-100');
    expect(runBtn.className).toContain('group-focus-within:opacity-100');
  });

  it('supports real <Link> with Peek signifier, intercepts unmodified left-click, and preserves Cmd/Ctrl/middle-click natively', () => {
    const onPeek = mock(() => {});
    render(
      <MemoryRouter initialEntries={['/note/1']}>
        <LocProbe />
        <MenuList
          entries={[
            {
              kind: 'link',
              id: 'effort:fran',
              label: 'Fran',
              to: '/effort/fran',
              isPeek: true,
              muted: true,
              timestamp: '08:30',
              badge: 'PR',
            },
          ]}
          onSelect={onPeek}
        />
      </MemoryRouter>,
    );

    const rowLink = screen.getByText('Fran').closest('a')!;
    expect(rowLink.getAttribute('href')).toBe('/effort/fran');
    expect(rowLink.getAttribute('title')).toBe('Preview in side panel');
    expect(rowLink.querySelector('svg[aria-hidden="true"]')).toBeTruthy();
    expect(rowLink.className).toContain('text-xs');
    expect(rowLink.className).not.toContain('text-[11.5px]');
    expect(screen.getByText('08:30').className).toContain('text-xs');
    expect(screen.getByText('PR').className).toContain('text-xs');

    // Modified clicks (Cmd/Ctrl/Shift/Alt/middle-click) must NOT invoke peek or preventDefault
    fireEvent.click(rowLink, { metaKey: true });
    fireEvent.click(rowLink, { ctrlKey: true });
    fireEvent.click(rowLink, { shiftKey: true });
    fireEvent.click(rowLink, { altKey: true });
    fireEvent.click(rowLink, { button: 1 });
    expect(onPeek).not.toHaveBeenCalled();

    // Unmodified left-click invokes peek without navigating away
    fireEvent.click(rowLink, { button: 0 });
    expect(onPeek).toHaveBeenCalledTimes(1);
    expect(currentLoc?.pathname).toBe('/note/1');
  });
});
