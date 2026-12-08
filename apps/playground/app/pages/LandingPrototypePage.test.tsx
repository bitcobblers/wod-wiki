import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ThemeProvider } from '@/contexts/ThemeProvider';
import type { NoteEditorProps } from '@/components/organisms/editor/NoteEditor';
import { LandingPrototypePage } from './LandingPrototypePage';

function MockNoteEditor(props: NoteEditorProps): ReactElement {
  return (
    <textarea
      data-testid="mock-landing-editor"
      aria-label={props.ariaLabel ?? 'Markdown editor'}
      value={props.value}
      onChange={(e) => props.onChange(e.target.value)}
    />
  );
}

function installMatchMedia(desktop: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((query: string) => ({
      matches: query.includes('min-width: 1024px') ? desktop : false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
  });
}

function renderLanding(desktop = true) {
  installMatchMedia(desktop);
  return render(
    <MemoryRouter initialEntries={['/proto/landing']}>
      <ThemeProvider defaultTheme="light" storageKey="test-landing-theme">
        <LandingPrototypePage editorSlot={MockNoteEditor} />
      </ThemeProvider>
    </MemoryRouter>,
  );
}

function parseRecordCount(text: string | null | undefined): number {
  const match = /(\d+)\s+records?/.exec(text ?? '');
  return match ? Number(match[1]) : 0;
}

describe('LandingPrototypePage (/proto/landing)', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('renders all 3 live phases and 3 aligned pills on desktop and streams records on Start + Next', async () => {
    renderLanding(true);

    expect(screen.getByTestId('landing-desktop-stage')).toBeTruthy();
    expect(screen.getByTestId('landing-phase-markdown')).toBeTruthy();
    expect(screen.getByTestId('landing-phase-timer')).toBeTruthy();
    expect(screen.getByTestId('landing-phase-data')).toBeTruthy();

    expect(screen.getByTestId('landing-pill-markdown').textContent).toContain('Plan It');
    expect(screen.getByTestId('landing-pill-timer').textContent).toContain('Time It');
    expect(screen.getByTestId('landing-pill-data').textContent).toContain('Drill Down');
    expect(screen.getByTestId('landing-data-record-count').textContent).toContain('0 records');

    // Start the shared runtime and verify Markdown tracks the active execution line
    fireEvent.click(screen.getByTestId('landing-timer-play-pause'));

    await waitFor(() => {
      const overlay = screen.getByTestId('landing-phase-markdown');
      expect(overlay.getAttribute('data-active-lines')).toBeTruthy();
    });

    const afterStartCount = parseRecordCount(
      screen.getByTestId('landing-data-record-count').textContent,
    );
    expect(afterStartCount).toBeGreaterThanOrEqual(1);

    // Click Next twice -> record count grows monotonically in Data
    fireEvent.click(screen.getByTestId('landing-timer-next'));
    await waitFor(() => {
      expect(
        parseRecordCount(screen.getByTestId('landing-data-record-count').textContent),
      ).toBeGreaterThan(afterStartCount);
    });
    const afterFirstNext = parseRecordCount(
      screen.getByTestId('landing-data-record-count').textContent,
    );

    fireEvent.click(screen.getByTestId('landing-timer-next'));
    await waitFor(() => {
      expect(
        parseRecordCount(screen.getByTestId('landing-data-record-count').textContent),
      ).toBeGreaterThan(afterFirstNext);
    });
    expect(screen.getAllByTestId('landing-data-record-row').length).toBeGreaterThanOrEqual(2);

    // Pause so interval cleans up cleanly
    fireEvent.click(screen.getByTestId('landing-timer-play-pause'));
  });

  it('expands each phase to full view and preserves shared runtime state across collapse', async () => {
    renderLanding(true);

    fireEvent.click(screen.getByTestId('landing-timer-play-pause'));
    fireEvent.click(screen.getByTestId('landing-timer-next'));

    let countBeforeExpand = 0;
    await waitFor(() => {
      countBeforeExpand = parseRecordCount(
        screen.getByTestId('landing-data-record-count').textContent,
      );
      expect(countBeforeExpand).toBeGreaterThanOrEqual(2);
    });

    // Expand Data via Drill Down pill
    fireEvent.click(screen.getByTestId('landing-pill-data'));
    expect(screen.getByTestId('landing-phase-data-expanded')).toBeTruthy();
    expect(screen.getByText(`Event Stream (${countBeforeExpand})`)).toBeTruthy();

    // Step Next directly from expanded Data view -> record count increases strictly
    fireEvent.click(screen.getByTestId('landing-data-step-next'));
    let countAfterStep = countBeforeExpand;
    await waitFor(() => {
      const tabText = screen.getByRole('tab', { name: /Event Stream \(/i }).textContent ?? '';
      const match = /Event Stream \((\d+)\)/.exec(tabText);
      countAfterStep = match ? Number(match[1]) : 0;
      expect(countAfterStep).toBeGreaterThan(countBeforeExpand);
    });

    // Expand Plan It via pill -> mounts desktop horizontal carousel & CodeMirror editor slot
    fireEvent.click(screen.getByTestId('landing-pill-markdown'));
    expect(screen.getByTestId('landing-desktop-carousel')).toBeTruthy();
    expect(screen.getByTestId('landing-phase-markdown-expanded')).toBeTruthy();
    expect(screen.getByTestId('mock-landing-editor')).toBeTruthy();
    expect(screen.queryByTestId('landing-desktop-carousel-prev')).toBeNull();
    expect(screen.getByTestId('landing-desktop-carousel-next')).toBeTruthy();

    // Click peeking next slide -> glides to Time It with both prev & next peeking edges
    fireEvent.click(screen.getByTestId('landing-desktop-carousel-next'));
    expect(screen.getByTestId('landing-phase-timer-expanded')).toBeTruthy();
    expect(screen.getByText('Live RuntimeStack')).toBeTruthy();
    expect(screen.getByTestId('landing-desktop-carousel-prev')).toBeTruthy();
    expect(screen.getByTestId('landing-desktop-carousel-next')).toBeTruthy();

    // Click peeking next slide -> glides to Drill Down with only prev peeking edge
    fireEvent.click(screen.getByTestId('landing-desktop-carousel-next'));
    expect(screen.getByTestId('landing-phase-data-expanded')).toBeTruthy();
    expect(screen.getByTestId('landing-desktop-carousel-prev')).toBeTruthy();
    expect(screen.queryByTestId('landing-desktop-carousel-next')).toBeNull();

    // Click peeking prev slide -> glides back to Time It
    fireEvent.click(screen.getByTestId('landing-desktop-carousel-prev'));
    expect(screen.getByTestId('landing-phase-timer-expanded')).toBeTruthy();

    // Escape collapses back to 3-slice overview with the exact emitted record count intact
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByTestId('landing-desktop-carousel')).toBeNull();
      expect(screen.getByTestId('landing-data-record-count').textContent).toContain(
        `${countAfterStep} records`,
      );
    });

    fireEvent.click(screen.getByTestId('landing-timer-play-pause'));
  });

  it('switches starter examples and supports interruptible Auto-Demo', async () => {
    renderLanding(true);

    fireEvent.click(screen.getByTestId('landing-example-emom-conditioning'));
    await waitFor(() => {
      const editor = screen.getByTestId('mock-landing-editor') as HTMLTextAreaElement;
      expect(editor.value).toContain('EMOM Conditioning');
    });

    // Start Auto-Demo and confirm it can be interrupted by user interaction
    vi.useFakeTimers();
    fireEvent.click(screen.getByTestId('landing-auto-demo-toggle'));
    expect(screen.getByTestId('landing-auto-demo-toggle').textContent).toContain('Stop Demo');

    await act(async () => {
      vi.advanceTimersByTime(300);
    });

    // Clicking Plan It cancels Auto-Demo immediately
    fireEvent.click(screen.getByTestId('landing-pill-markdown'));
    expect(screen.getByTestId('landing-auto-demo-toggle').textContent).toContain('Auto-Demo');
  });

  it('renders mobile swipe carousel with persistent runtime bar and no bottom dock buttons below lg', async () => {
    renderLanding(false);

    const stage = screen.getByTestId('landing-mobile-stage');
    const runtimeBar = screen.getByTestId('landing-mobile-runtime-bar');
    const carousel = screen.getByTestId('landing-mobile-carousel');
    expect(stage).toBeTruthy();
    expect(runtimeBar).toBeTruthy();
    expect(carousel).toBeTruthy();
    // Runtime control pill sits below the 3-slide carousel in the thumb zone
    expect(
      carousel.compareDocumentPosition(runtimeBar) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(screen.getByTestId('landing-mobile-slide-markdown')).toBeTruthy();
    expect(screen.getByTestId('landing-mobile-slide-timer')).toBeTruthy();
    expect(screen.getByTestId('landing-mobile-slide-data')).toBeTruthy();

    // Bottom fixed 3-pill dock is removed on mobile — swipe is the primary navigation
    expect(screen.queryByTestId('landing-mobile-pill-markdown')).toBeNull();
    expect(screen.queryByTestId('landing-mobile-pill-timer')).toBeNull();
    expect(screen.queryByTestId('landing-mobile-pill-data')).toBeNull();

    // Persistent runtime bar Start + Next drives shared state across Markdown and Data slides
    fireEvent.click(screen.getByTestId('landing-mobile-runtime-primary'));
    await waitFor(() => {
      expect(
        screen.getByTestId('landing-mobile-slide-markdown').getAttribute('data-active-lines'),
      ).toBeTruthy();
    });

    const countAfterStart = parseRecordCount(
      screen.getByTestId('landing-data-record-count').textContent,
    );
    expect(countAfterStart).toBeGreaterThanOrEqual(1);

    fireEvent.click(screen.getByTestId('landing-mobile-runtime-primary'));
    await waitFor(() => {
      expect(
        parseRecordCount(screen.getByTestId('landing-data-record-count').textContent),
      ).toBeGreaterThan(countAfterStart);
    });
    expect(screen.getAllByTestId('landing-data-record-row').length).toBeGreaterThanOrEqual(1);

    // Toggle Timer Stack view and back to Clock, and toggle Markdown Edit mode
    fireEvent.click(screen.getByTestId('landing-mobile-timer-stack-toggle'));
    expect(screen.getByTestId('landing-mobile-timer-stack-toggle').textContent).toContain('Clock');
    fireEvent.click(screen.getByTestId('landing-mobile-timer-stack-toggle'));
    expect(screen.getByTestId('landing-timer-play-pause')).toBeTruthy();

    fireEvent.click(screen.getByTestId('landing-mobile-edit-toggle'));
    expect(screen.getByTestId('landing-mobile-edit-toggle').textContent).toContain('Done');

    // Pause timer cleanly
    fireEvent.click(screen.getByTestId('landing-timer-play-pause'));
  });
});
