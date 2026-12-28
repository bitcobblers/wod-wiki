import React, { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { NavbarBreadcrumb } from '../../app/nav/NavbarBreadcrumb';
import type { NavItem } from '../../app/nav/navTypes';
import { JournalPageShell } from '@/panels/page-shells/JournalPageShell';
import { PropertyOverrideSheet } from '@/components/organisms/notebook/PropertyOverrideSheet';
import { WallClockPage } from '../../app/pages/WallClockPage';
import {
  clearHaltedRun,
  clearLiveRunCheckpoint,
  getHaltedRun,
  getLiveRunCheckpoint,
  saveLiveRunCheckpoint,
} from '@/stores/activeRunStore';

afterEach(() => {
  cleanup();
  clearLiveRunCheckpoint();
  clearHaltedRun();
});

describe('WW-308: mobile NavbarBreadcrumb allows 2-line wrap on narrow viewports', () => {
  it('uses line-clamp-2 on mobile and sm:truncate on sm+ viewports', () => {
    const notebooksL1: NavItem = {
      id: 'nav-notebooks',
      label: 'Notebooks',
      action: { type: 'route', to: '/notebooks' },
    } as unknown as NavItem;

    render(
      <NavbarBreadcrumb
        activeL1={notebooksL1}
        crumbTitle="qa-kettlebell-cycle-wk1-steel-club-mace-long-title-probe"
        onNavigate={vi.fn()}
      />,
    );

    const crumb = screen.getByText('qa-kettlebell-cycle-wk1-steel-club-mace-long-title-probe');
    expect(crumb.className).toContain('line-clamp-2');
    expect(crumb.className).toContain('sm:truncate');
  });
});

describe('WW-357: JournalPageShell preserves mobile parent notebook context', () => {
  it('renders a mobile-visible Parent context breadcrumb link when parent is supplied', () => {
    render(
      <MemoryRouter initialEntries={['/notebook/qa-kettlebell-cycle/note-1']}>
        <JournalPageShell
          parent={{ label: 'QA Kettlebell Cycle', to: '/notebook/qa-kettlebell-cycle' }}
          title="Wk1 Steel Club Mace"
          editor={<div>Body</div>}
        />
      </MemoryRouter>,
    );

    const mobileParentNav = screen.getByRole('navigation', { name: 'Parent context' });
    expect(mobileParentNav.className).toContain('lg:hidden');
    const link = mobileParentNav.querySelector('a[href="/notebook/qa-kettlebell-cycle"]');
    expect(link).not.toBeNull();
    expect(link?.textContent).toContain('QA Kettlebell Cycle');
  });
});

describe('WW-358: PropertyOverrideSheet restores trigger focus on close', () => {
  it('returns focus to the trigger button after closing the sheet', async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setOpen(true)}>
            Override in notebook…
          </button>
          <PropertyOverrideSheet
            open={open}
            onOpenChange={setOpen}
            kind="equipment"
            slug="kettlebell"
            label="Kettlebell"
            rawContent="---\nslug: kettlebell\nlabel: Kettlebell\n---\n"
          />
        </div>
      );
    }

    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Override in notebook…' });
    trigger.focus();
    expect(document.activeElement).toBe(trigger);

    fireEvent.click(trigger);
    const closeBtn = await screen.findByRole('button', { name: 'Close override sheet' });
    fireEvent.click(closeBtn);

    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });
    expect(document.activeElement).toBe(trigger);
  });
});

describe('WW-348: WallClockPage hydrates matching LiveRunCheckpoint on cold reload', () => {
  it('restores the timer instead of the not-found interstitial when a matching checkpoint exists', () => {
    saveLiveRunCheckpoint({
      sessionId: 'run-reload-348',
      noteId: 'note-fran',
      blockId: 'block-1',
      blockContent: '5:00\n  10 Burpees',
      workoutTitle: 'Fran Reload Test',
      status: 'running',
      elapsedMs: 39_000,
      startedAt: Date.now() - 39_000,
      lastCheckpointAt: Date.now(),
      stepCount: 1,
      advanceCount: 1,
    });

    render(
      <MemoryRouter initialEntries={['/run/run-reload-348']}>
        <Routes>
          <Route path="/run/:runtimeId" element={<WallClockPage />} />
        </Routes>
      </MemoryRouter>,
    );

    expect(screen.queryByText('Workout session not found')).toBeNull();
    expect(screen.queryByText('Workout paused on reload')).toBeNull();
    expect(getLiveRunCheckpoint()?.sessionId).toBe('run-reload-348');
    expect(getHaltedRun()).toBeNull();
  });
});
