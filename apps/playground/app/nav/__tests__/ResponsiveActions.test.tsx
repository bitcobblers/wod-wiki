import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, mock } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { memo } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { TEST_IDS } from '@/lib/testIds';
import { NavContext, initialNavState, type NavContextValue } from '../NavContext';
import {
  ResponsiveActions,
  ResponsiveActionsProvider,
  ResponsiveActionsHeaderControls,
  NavbarActions,
} from '../ResponsiveActions';

let isMobile = true;
let originalMatchMedia: typeof window.matchMedia;

function installMobileMatchMedia(): void {
  window.matchMedia = ((query: string) => ({
    matches: isMobile,
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

beforeAll(() => {
  originalMatchMedia = window.matchMedia;
  installMobileMatchMedia();
});

afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

function Shell({ children, onSearch = () => {} }: { children: React.ReactNode; onSearch?: () => void }) {
  return (
    <MemoryRouter>
      <ResponsiveActionsProvider onSearch={onSearch}>
        {/* Mirrors SidebarLayout's 64px mobile top header: NavbarActions + Search + ⋮ */}
        <header data-testid="app-header">
          <div data-testid="app-navbar">
            <NavbarActions />
          </div>
          <ResponsiveActionsHeaderControls />
        </header>
        {children}
      </ResponsiveActionsProvider>
    </MemoryRouter>
  );
}

describe('ResponsiveActions navbar slot', () => {
  beforeEach(() => {
    installMobileMatchMedia();
  });
  afterEach(() => {
    cleanup();
    isMobile = true;
  });

  it('pins the navbar action beside the cast button on mobile instead of the overflow sheet', () => {
    render(
      <Shell>
        <ResponsiveActions navbar={<button>Edit</button>} />
      </Shell>,
    );

    const navbar = screen.getByTestId('app-navbar');
    expect(navbar.querySelector('button')?.textContent).toBe('Edit');
    expect(screen.getAllByText('Edit')).toHaveLength(1);
  });

  it('renders the navbar action inline in the page header on desktop', () => {
    isMobile = false;
    render(
      <Shell>
        <ResponsiveActions navbar={<button>Edit</button>} />
      </Shell>,
    );

    expect(screen.getByTestId('app-navbar').querySelector('button')).toBeNull();
    expect(screen.getByText('Edit')).toBeTruthy();
  });

  it('surfaces the most recent page registration when several are mounted', () => {
    render(
      <Shell>
        <ResponsiveActions navbar={<button>First</button>} />
        <ResponsiveActions navbar={<button>Second</button>} />
      </Shell>,
    );

    const navbar = screen.getByTestId('app-navbar');
    expect(navbar.textContent).toBe('Second');
  });

  it('preserves registration order when an earlier registration updates its content', () => {
    const Child = memo(() => <ResponsiveActions navbar={<button>Modal Child</button>} />);
    function TestComponent({ parentLabel }: { parentLabel: string }) {
      return (
        <Shell>
          <ResponsiveActions navbar={<button>{parentLabel}</button>} />
          <Child />
        </Shell>
      );
    }

    const { rerender } = render(<TestComponent parentLabel="Parent v1" />);
    const navbar = screen.getByTestId('app-navbar');
    expect(navbar.textContent).toBe('Modal Child');

    rerender(<TestComponent parentLabel="Parent v2" />);
    expect(navbar.textContent).toBe('Modal Child');
  });

  it('renders nothing when the active page pins no navbar action', () => {
    render(
      <Shell>
        <ResponsiveActions navbar={<button>Edit</button>} />
        <ResponsiveActions />
      </Shell>,
    );

    expect(screen.getByTestId('app-navbar').textContent).toBe('');
  });
});

describe('ResponsiveActions mobile header controls & bottom sheet (zero floating FABs)', () => {
  beforeEach(() => {
    installMobileMatchMedia();
  });
  afterEach(() => {
    cleanup();
  });

  it('places Search and ⋮ Page options cleanly in the mobile top header with 44×44px touch targets and hides ⋮ when empty', () => {
    const onSearch = mock(() => {});
    const { rerender } = render(
      <Shell onSearch={onSearch}>
        <ResponsiveActions>{false}</ResponsiveActions>
        <ResponsiveActions fallback label="Page options" />
      </Shell>,
    );

    const header = screen.getByTestId('app-header');
    const searchBtn = within(header).getByTestId('search-fab');
    expect(searchBtn.className).toContain('min-h-11');
    expect(searchBtn.className).toContain('min-w-11');
    expect(screen.queryByTestId(TEST_IDS.ACTIONS_OVERFLOW)).toBeNull();
    expect(screen.queryByTestId(TEST_IDS.ACTIONS_DOCK)).toBeNull();

    fireEvent.click(searchBtn);
    expect(onSearch).toHaveBeenCalledTimes(1);

    rerender(
      <Shell onSearch={onSearch}>
        <ResponsiveActions fallback label="Page options">
          <button type="button">Download</button>
        </ResponsiveActions>
      </Shell>,
    );

    const trigger = within(header).getByTestId(TEST_IDS.ACTIONS_OVERFLOW);
    expect(trigger.className).toContain('min-h-11');
    expect(trigger.className).toContain('min-w-11');

    // Closed sheet stays hidden without exposing role="dialog" (WW-087)
    const dock = screen.getByTestId(TEST_IDS.ACTIONS_DOCK);
    expect(dock.querySelector('[role="dialog"]')).toBeNull();
    const sheetId = trigger.getAttribute('aria-controls');
    expect(sheetId).toBeTruthy();
    const sheet = document.getElementById(sheetId!);
    expect(sheet).not.toBeNull();
    expect(sheet!.hidden).toBe(true);

    // Opening ⋮ exposes a full-width bottom sheet dialog
    fireEvent.click(trigger);
    const openSheet = dock.querySelector<HTMLElement>('[role="dialog"]');
    expect(openSheet).toBe(sheet);
    expect(openSheet!.hidden).toBe(false);
    expect(openSheet!.getAttribute('aria-modal')).toBe('true');
    expect(openSheet!.className).toContain('rounded-t-2xl');
    expect(openSheet!.className).toContain('inset-x-0');
    expect(openSheet!.className).toContain('bottom-0');
  });

  it('auto-yields (invisible pointer-events-none) and closes sheet when mobile-wheel-composer or mobile-typing-bar mounts', async () => {
    function Harness({ showWheel, showTyping }: { showWheel?: boolean; showTyping?: boolean }) {
      return (
        <Shell>
          <ResponsiveActions fallback label="Page options">
            <button type="button">Download</button>
          </ResponsiveActions>
          {showWheel && <div data-testid="mobile-wheel-composer">Wheel</div>}
          {showTyping && <div data-testid="mobile-typing-bar">Typing</div>}
        </Shell>
      );
    }

    const { rerender } = render(<Harness />);
    const dock = screen.getByTestId(TEST_IDS.ACTIONS_DOCK);
    const trigger = screen.getByTestId(TEST_IDS.ACTIONS_OVERFLOW);

    expect(dock.className).not.toContain('invisible');
    fireEvent.click(trigger);
    const sheet = document.getElementById(trigger.getAttribute('aria-controls')!)!;
    expect(sheet.hidden).toBe(false);

    rerender(<Harness showWheel />);
    await waitFor(() => {
      expect(dock.className).toContain('invisible');
      expect(dock.className).toContain('pointer-events-none');
      expect(sheet.hidden).toBe(true);
    });

    rerender(<Harness />);
    await waitFor(() => {
      expect(dock.className).not.toContain('invisible');
    });

    rerender(<Harness showTyping />);
    await waitFor(() => {
      expect(dock.className).toContain('invisible');
      expect(dock.className).toContain('pointer-events-none');
    });
  });

  it('WW-141: auto-yields when the live timer overlay or clock command board is mounted', async () => {
    function TimerHarness({ showOverlay, showBoard }: { showOverlay?: boolean; showBoard?: boolean }) {
      return (
        <Shell>
          <ResponsiveActions fallback label="Page options">
            <button type="button">Download</button>
          </ResponsiveActions>
          {showOverlay && <div data-testid={TEST_IDS.TIMER_FULLSCREEN_OVERLAY}>Timer</div>}
          {showBoard && <div data-testid={TEST_IDS.CLOCK_COMMAND_BOARD}>Keypad</div>}
        </Shell>
      );
    }

    const { rerender } = render(<TimerHarness />);
    const dock = screen.getByTestId(TEST_IDS.ACTIONS_DOCK);
    expect(dock.className).not.toContain('invisible');

    rerender(<TimerHarness showOverlay />);
    await waitFor(() => {
      expect(dock.className).toContain('invisible');
      expect(dock.className).toContain('pointer-events-none');
      expect(dock.getAttribute('aria-hidden')).toBe('true');
    });

    rerender(<TimerHarness />);
    await waitFor(() => {
      expect(dock.className).not.toContain('invisible');
    });

    rerender(<TimerHarness showBoard />);
    await waitFor(() => {
      expect(dock.className).toContain('invisible');
      expect(dock.className).toContain('pointer-events-none');
    });
  });

  it('auto-yields when results-mobile-bar is visible in the DOM', async () => {
    function Harness({ showResultsBar, hidden }: { showResultsBar: boolean; hidden?: boolean }) {
      return (
        <Shell>
          <ResponsiveActions fallback label="Page options">
            <button type="button">Download</button>
          </ResponsiveActions>
          {showResultsBar && (
            <div data-testid="results-mobile-bar" hidden={hidden}>
              Results Bar
            </div>
          )}
        </Shell>
      );
    }

    const { rerender } = render(<Harness showResultsBar={false} />);
    const dock = screen.getByTestId(TEST_IDS.ACTIONS_DOCK);
    expect(dock.className).not.toContain('invisible');

    rerender(<Harness showResultsBar={true} />);
    await waitFor(() => {
      expect(dock.className).toContain('invisible');
      expect(dock.className).toContain('pointer-events-none');
    });

    rerender(<Harness showResultsBar={true} hidden />);
    await waitFor(() => {
      expect(dock.className).not.toContain('invisible');
    });
  });

  it('unifies detail/board SecondaryNav L3 lazily inside the mobile bottom sheet with honest Done/Reset and yields on peek', async () => {
    const onRun = mock(() => {});
    const onReset = mock(() => {});
    const baseNav = (over: Partial<NavContextValue> = {}): NavContextValue => ({
      tree: [],
      navState: initialNavState,
      dispatch: () => {},
      peekTarget: null,
      openPeek: () => {},
      closePeek: () => {},
      l3Items: [{ id: 'intro', label: 'Intro', level: 3, action: { type: 'scroll', sectionId: 'intro' } }],
      setL3Items: () => {},
      l3Connections: [
        {
          kind: 'section',
          id: 'efforts',
          label: 'Efforts',
          entries: [{ kind: 'link', id: 'fran', label: 'Fran', to: '/effort/fran' }],
        },
      ],
      setL3Connections: () => {},
      l3Actions: [{ id: 'run', label: 'Run Workout', group: 'primary', onRun }],
      setL3Actions: () => {},
      analyticsControls: { weeks: 8, onWeeksChange: () => {}, onReset },
      setAnalyticsControls: () => {},
      secondarySpec: undefined,
      setSecondarySpec: () => {},
      streamControls: null,
      setStreamControls: () => {},
      scrollToSection: () => {},
      registerScrollFn: () => {},
      openCreateJournal: () => {},
      registerCreateJournal: () => {},
      setContextNav: () => {},
      ...over,
    });

    function L3Harness({ peekActive = false }: { peekActive?: boolean }) {
      const target = peekActive ? ({ kind: 'effort', slug: 'fran', label: 'Fran' } as const) : null;
      return (
        <MemoryRouter initialEntries={['/note/1']}>
          <NuqsAdapter>
            <NavContext.Provider
              value={baseNav({
                navState: { ...initialNavState, inspectorDrawerOpen: peekActive, peekTarget: target },
                peekTarget: target,
              })}
            >
              <ResponsiveActionsProvider onSearch={() => {}}>
                <ResponsiveActionsHeaderControls />
                <div>Note</div>
              </ResponsiveActionsProvider>
            </NavContext.Provider>
          </NuqsAdapter>
        </MemoryRouter>
      );
    }

    const { rerender } = render(<L3Harness />);

    const trigger = screen.getByTestId(TEST_IDS.ACTIONS_OVERFLOW);
    expect(screen.queryByTestId(TEST_IDS.ACTIONS_SHEET_L3)).toBeNull();

    fireEvent.click(trigger);
    const l3Sheet = screen.getByTestId(TEST_IDS.ACTIONS_SHEET_L3);
    expect(within(l3Sheet).getByText('On this page')).toBeTruthy();
    expect(within(l3Sheet).getByTestId(TEST_IDS.L3_CONNECTIONS)).toBeTruthy();
    expect(within(l3Sheet).getByTestId(TEST_IDS.L3_ACTIONS_PRIMARY)).toBeTruthy();

    fireEvent.click(screen.getByTestId(TEST_IDS.L3_DRAWER_RESET_BTN));
    expect(onReset).toHaveBeenCalledTimes(1);

    fireEvent.click(within(l3Sheet).getByRole('button', { name: 'Run Workout' }));
    expect(onRun).toHaveBeenCalledTimes(1);
    expect(screen.queryByTestId(TEST_IDS.ACTIONS_SHEET_L3)).toBeNull();

    rerender(<L3Harness peekActive />);
    const dock = screen.getByTestId(TEST_IDS.ACTIONS_DOCK);
    await waitFor(() => {
      expect(dock.className).toContain('invisible');
      expect(dock.className).toContain('pointer-events-none');
    });
  });
});
