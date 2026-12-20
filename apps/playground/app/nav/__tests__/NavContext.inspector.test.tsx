import { afterEach, describe, expect, it } from 'bun:test';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import {
  NavProvider,
  initialNavState,
  navReducer,
  useNav,
  useOptionalNav,
  type EntityPeekTarget,
  type NavContextValue,
} from '../NavContext';
import { NavSidebar } from '../NavSidebar';
import { buildNoteContextSpec } from '../../pages/shared/noteContextLinks';
import type { NavItem } from '../navTypes';

function OptionalNavProbe({ onCapture }: { onCapture: (val: NavContextValue | null) => void }) {
  onCapture(useOptionalNav());
  return null;
}

function NavCaptureProbe({ onCapture }: { onCapture: (val: NavContextValue) => void }) {
  onCapture(useNav());
  return null;
}

describe('NavContext inspector/peek coordination & steady L2 contract', () => {
  afterEach(() => {
    cleanup();
  });

  it('initializes inspectorDrawerOpen and peekTarget and coordinates mutually exclusively with rightDrawerOpen', () => {
    expect(initialNavState.inspectorDrawerOpen).toBe(false);
    expect(initialNavState.peekTarget).toBeNull();

    const target: EntityPeekTarget = { kind: 'effort', slug: 'fran', label: 'Fran' };

    // Opening peek sets inspectorDrawerOpen: true, rightDrawerOpen: false, peekTarget: target
    const withRightFirst = navReducer(initialNavState, { type: 'SET_RIGHT_DRAWER', open: true });
    expect(withRightFirst.rightDrawerOpen).toBe(true);

    const withPeek = navReducer(withRightFirst, { type: 'OPEN_PEEK', target });
    expect(withPeek.peekTarget).toEqual(target);
    expect(withPeek.inspectorDrawerOpen).toBe(true);
    expect(withPeek.rightDrawerOpen).toBe(false);
    // Equality guard on identical target
    expect(navReducer(withPeek, { type: 'OPEN_PEEK', target })).toBe(withPeek);

    // Opening L3 right drawer closes inspectorDrawerOpen and clears peekTarget
    const withRightAgain = navReducer(withPeek, { type: 'SET_RIGHT_DRAWER', open: true });
    expect(withRightAgain.rightDrawerOpen).toBe(true);
    expect(withRightAgain.inspectorDrawerOpen).toBe(false);
    expect(withRightAgain.peekTarget).toBeNull();

    // Re-open peek, then opening an external inspector drawer (e.g. WhiteboardInspectorDrawer
    // or SchedulePeekDrawer) clears peekTarget so the two right-edge drawers never stack.
    const peekBeforeInspector = navReducer(withRightAgain, { type: 'OPEN_PEEK', target });
    expect(peekBeforeInspector.peekTarget).toEqual(target);
    const afterExternalInspector = navReducer(peekBeforeInspector, { type: 'SET_INSPECTOR_DRAWER', open: true });
    expect(afterExternalInspector.inspectorDrawerOpen).toBe(true);
    expect(afterExternalInspector.rightDrawerOpen).toBe(false);
    expect(afterExternalInspector.peekTarget).toBeNull();
    // Equality guard holds once peekTarget is already null
    expect(navReducer(afterExternalInspector, { type: 'SET_INSPECTOR_DRAWER', open: true })).toBe(afterExternalInspector);

    // Re-open peek, then SET_INSPECTOR_DRAWER false clears peekTarget
    const peekAgain = navReducer(withRightAgain, { type: 'OPEN_PEEK', target: { kind: 'day', date: '2026-11-26' } });
    expect(peekAgain.peekTarget).toEqual({ kind: 'day', date: '2026-11-26' });
    const afterInspectorFalse = navReducer(peekAgain, { type: 'SET_INSPECTOR_DRAWER', open: false });
    expect(afterInspectorFalse.inspectorDrawerOpen).toBe(false);
    expect(afterInspectorFalse.peekTarget).toBeNull();
    expect(navReducer(afterInspectorFalse, { type: 'SET_INSPECTOR_DRAWER', open: false })).toBe(afterInspectorFalse);

    // CLOSE_PEEK closes peek + inspectorDrawerOpen when peek was active,
    // and is a safe no-op when WhiteboardInspectorDrawer is open with peekTarget === null.
    const withTokenInspector = navReducer(initialNavState, { type: 'SET_INSPECTOR_DRAWER', open: true });
    expect(withTokenInspector.inspectorDrawerOpen).toBe(true);
    expect(withTokenInspector.peekTarget).toBeNull();
    expect(navReducer(withTokenInspector, { type: 'CLOSE_PEEK' })).toBe(withTokenInspector);

    const closedPeek = navReducer(peekAgain, { type: 'CLOSE_PEEK' });
    expect(closedPeek.peekTarget).toBeNull();
    expect(closedPeek.inspectorDrawerOpen).toBe(false);
  });

  it('exposes openPeek / closePeek and bridges deprecated setContextNav into l3Connections without wiping L2', () => {
    const tree: NavItem[] = [
      {
        id: 'notes',
        label: 'Notes',
        level: 1,
        action: { type: 'route', to: '/note' },
        isActive: (loc) => loc.pathname.startsWith('/note'),
        children: [
          { id: 'all-notes', label: 'All Notes', level: 2, action: { type: 'route', to: '/notes' } },
        ],
      },
    ];

    let captured: NavContextValue | null = null;
    render(
      <MemoryRouter initialEntries={['/note/abc']}>
        <NavProvider tree={tree}>
          <NavCaptureProbe onCapture={(v) => { captured = v; }} />
          <NavSidebar />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(screen.getByText('All Notes')).toBeTruthy();

    // Legacy caller publishing contextNav must route to l3Connections AND leave L2 steady
    act(() => {
      captured!.setContextNav({
        pathname: '/note/abc',
        spec: [{ kind: 'link', id: 'rel-1', label: 'Fran Effort', to: '/effort/fran' }],
      });
    });

    expect(screen.getByText('All Notes')).toBeTruthy();
    expect(screen.queryByText('Fran Effort')).toBeNull();
    expect(captured!.l3Connections).toHaveLength(1);
    expect(captured!.l3Connections?.[0]).toMatchObject({ id: 'rel-1', label: 'Fran Effort' });

    // Direct setL3Connections takes precedence and openPeek / closePeek update live state
    act(() => {
      captured!.setL3Connections?.([{ kind: 'link', id: 'conn-2', label: 'Strength Cycle', to: '/notebook/strength' }]);
      captured!.openPeek?.({ kind: 'notebook', slug: 'strength', title: 'Strength Cycle' });
    });

    expect(captured!.l3Connections).toHaveLength(1);
    expect(captured!.l3Connections?.[0]).toMatchObject({ id: 'conn-2' });
    expect(captured!.peekTarget).toEqual({ kind: 'notebook', slug: 'strength', title: 'Strength Cycle' });
    expect(captured!.navState.inspectorDrawerOpen).toBe(true);

    act(() => {
      captured!.closePeek?.();
    });
    expect(captured!.peekTarget).toBeNull();
    expect(captured!.navState.inspectorDrawerOpen).toBe(false);
  });

  it('useOptionalNav returns null outside NavProvider and returns context inside NavProvider', () => {
    let outside: NavContextValue | null = undefined as unknown as NavContextValue | null;
    render(<OptionalNavProbe onCapture={(val) => { outside = val; }} />);
    expect(outside).toBeNull();

    cleanup();

    let inside: NavContextValue | null = null;
    render(
      <MemoryRouter>
        <NavProvider tree={[]}>
          <OptionalNavProbe onCapture={(val) => { inside = val; }} />
        </NavProvider>
      </MemoryRouter>,
    );
    expect(inside).not.toBeNull();
    expect(inside?.navState.inspectorDrawerOpen).toBe(false);
    expect(inside?.peekTarget).toBeNull();
  });

  it('routes note-context-unrecognized into L3 Connections with onPeekEntity instead of mutating L2', () => {
    const peeked: unknown[] = [];
    const spec = buildNoteContextSpec({
      data: {
        efforts: [{ id: 'fran', title: 'Fran', to: '/effort/fran' }],
        unrecognized: [{ id: 'tag:custom', title: '#custom', badge: 'define' }],
        related: [],
        backlinks: [],
      },
      onPeekEntity: (target) => peeked.push(target),
    });
    expect(spec.map(s => s.id)).toEqual(['note-context-efforts', 'note-context-unrecognized']);
    const unrec = spec.find(s => s.id === 'note-context-unrecognized');
    expect(unrec?.kind).toBe('section');
    if (unrec?.kind === 'section' && unrec.entries[0]?.kind === 'link') {
      unrec.entries[0].onSelect?.();
    }
    expect(peeked).toEqual([{ kind: 'unrecognized', term: '#custom' }]);
  });

  it('does not throw when rendering consumer outside NavProvider', () => {
    expect(() =>
      render(<OptionalNavProbe onCapture={() => {}} />),
    ).not.toThrow();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('pushes ?peek= to router history on open, preserves ?q=, closes on Browser Back, and hydrates deep-links', () => {
    let capturedNav: NavContextValue | null = null;
    let latestLocation = '';
    let goBack: (() => void) | null = null;

    function UrlProbe() {
      const nav = useNav();
      const loc = useLocation();
      const navigate = useNavigate();
      capturedNav = nav;
      latestLocation = `${loc.pathname}${loc.search}`;
      goBack = () => void navigate(-1);
      return null;
    }

    // 1. Open from /efforts?q=:effort{} -> pushes ?peek=effort:back-squat -> Back restores /efforts?q=:effort{}
    const { unmount } = render(
      <MemoryRouter initialEntries={['/efforts?q=%3Aeffort%7B%7D']}>
        <NavProvider tree={[]}>
          <UrlProbe />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(capturedNav!.peekTarget).toBeNull();
    expect(latestLocation).toBe('/efforts?q=%3Aeffort%7B%7D');

    act(() => {
      capturedNav!.openPeek?.({ kind: 'effort', slug: 'back-squat', label: 'Back Squat' });
    });

    expect(capturedNav!.peekTarget).toEqual({ kind: 'effort', slug: 'back-squat', label: 'Back Squat' });
    expect(latestLocation).toBe('/efforts?q=%3Aeffort%7B%7D&peek=effort:back-squat');

    // Simulate Browser Back popping the pushed ?peek= history entry
    act(() => {
      goBack!();
    });

    expect(latestLocation).toBe('/efforts?q=%3Aeffort%7B%7D');
    expect(capturedNav!.peekTarget).toBeNull();
    unmount();

    // 2. Deep-link directly to /journal?peek=day:2026-12-06 -> hydrates immediately & close replaces URL in place
    render(
      <MemoryRouter initialEntries={['/journal?peek=day:2026-12-06']}>
        <NavProvider tree={[]}>
          <UrlProbe />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(capturedNav!.peekTarget).toEqual({ kind: 'day', date: '2026-12-06' });
    expect(latestLocation).toBe('/journal?peek=day:2026-12-06');

    act(() => {
      capturedNav!.closePeek?.();
    });

    expect(capturedNav!.peekTarget).toBeNull();
    expect(latestLocation).toBe('/journal');
  });

  it('re-syncs ?peek= on popstate even when closePeekSilent ran before an interrupted navigation committed', () => {
    let capturedNav: NavContextValue | null = null;

    function PeekProbe() {
      capturedNav = useNav();
      return null;
    }

    render(
      <MemoryRouter initialEntries={['/note/nbk03-note?edit=1&peek=effort:zottman-curl']}>
        <NavProvider tree={[]}>
          <PeekProbe />
        </NavProvider>
      </MemoryRouter>,
    );

    expect(capturedNav!.peekTarget).toEqual({ kind: 'effort', slug: 'zottman-curl' });

    // Simulate clicking a <Link> inside EntityPeekDrawer (closePeekSilent + closePeek)
    // followed immediately by browser Back before the destination route commits.
    act(() => {
      capturedNav!.closePeekSilent?.();
      capturedNav!.closePeek?.();
    });
    expect(capturedNav!.peekTarget).toBeNull();

    act(() => {
      window.dispatchEvent(new window.PopStateEvent('popstate'));
    });
    expect(capturedNav!.peekTarget).toEqual({ kind: 'effort', slug: 'zottman-curl' });
  });

  it('supports closePeek({ updateHistory: false }) and resets closePeekSilent after microtask without staying sticky', async () => {
    let capturedNav: NavContextValue | null = null;
    let latestLocation = '';

    function UrlProbe() {
      const nav = useNav();
      const loc = useLocation();
      capturedNav = nav;
      latestLocation = `${loc.pathname}${loc.search}`;
      return null;
    }

    render(
      <MemoryRouter initialEntries={['/efforts']}>
        <NavProvider tree={[]}>
          <UrlProbe />
        </NavProvider>
      </MemoryRouter>,
    );

    act(() => {
      capturedNav!.openPeek?.({ kind: 'effort', slug: 'back-squat' });
    });
    expect(latestLocation).toBe('/efforts?peek=effort:back-squat');

    // Calling closePeekSilent alone (without an immediate closePeek) must NOT poison later closes
    act(() => {
      capturedNav!.closePeekSilent?.();
    });
    expect(capturedNav!.peekTarget).toBeNull();
    expect(latestLocation).toBe('/efforts?peek=effort:back-squat');

    await Promise.resolve();

    // Open a different peek and close it normally -> URL must return to /efforts
    act(() => {
      capturedNav!.openPeek?.({ kind: 'effort', slug: 'front-squat' });
    });
    expect(latestLocation).toBe('/efforts?peek=effort:front-squat');

    act(() => {
      capturedNav!.closePeek?.();
    });
    expect(capturedNav!.peekTarget).toBeNull();
    expect(latestLocation).toBe('/efforts');

    // Explicit closePeek({ updateHistory: false }) clears peek without mutating URL
    act(() => {
      capturedNav!.openPeek?.({ kind: 'effort', slug: 'back-squat' });
    });
    expect(latestLocation).toBe('/efforts?peek=effort:back-squat');
    act(() => {
      capturedNav!.closePeek?.({ updateHistory: false });
    });
    expect(capturedNav!.peekTarget).toBeNull();
    expect(latestLocation).toBe('/efforts?peek=effort:back-squat');
  });
});
