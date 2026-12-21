import { afterEach, describe, expect, it, mock, spyOn } from 'bun:test';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { storageService } from '@/services/storage';
import { NavigationDrawerProvider } from '../NavigationDrawerContext';
import { DashboardsNavPanel } from './DashboardsNavPanel';
import type { DashboardListItem } from '../../hooks/useDashboards';
import * as dashboardNotesModule from '../../services/dashboardNotes';
import { dashboardNotes } from '../../services/dashboardNotes';
import { buildDashboardSeeds } from '../../lib/dashboardSeeds';

const ITEMS: DashboardListItem[] = [
  { slug: 'pr-board', title: 'PR Board', editable: true },
  { slug: 'strength-trends', title: 'Strength Trends', editable: false },
];

afterEach(() => {
  cleanup();
  mock.restore();
});

const LOCATION = { pathname: '/dashboards', search: '', hash: '', state: null, key: 'test' };

function renderPanel(at: string) {
  return render(
    <MemoryRouter initialEntries={[at]} initialIndex={0}>
      <DashboardsNavPanel itemsOverride={ITEMS} currentPath="/dashboards" location={LOCATION} />
    </MemoryRouter>,
  );
}

describe('DashboardsNavPanel', () => {
  it('renders unified SidebarItem rows on /dashboards without 13 inline examples or 9px prebuilt badges', () => {
    const { container } = renderPanel('/dashboards');

    const explorerBtn = screen.getByText('Explorer').closest('button')!;
    expect(explorerBtn.getAttribute('aria-current')).toBe('page');
    expect(explorerBtn.getAttribute('data-current')).toBe('true');

    // Examples moved into the inline Explorer bar on AnalyticsExplorerPage.
    expect(screen.queryByText('TIS by round')).toBeNull();
    expect(screen.queryByText('Reps by lift')).toBeNull();

    // Saved dashboards, Prebuilt boards, and New dashboard footer are cleanly listed without 9px badges.
    expect(screen.getByTestId('dashboards-nav-saved')).toBeDefined();
    expect(screen.getByTestId('dashboards-nav-prebuilt')).toBeDefined();
    expect(screen.getByText('PR Board')).toBeDefined();
    expect(screen.getByText('Strength Trends')).toBeDefined();
    expect(screen.queryByText('prebuilt')).toBeNull();
    expect(container.innerHTML).not.toContain('text-[9px]');
    expect(container.innerHTML).not.toContain('text-[10px]');

    // Mobile 44px touch target floor enforced on New dashboard CTA and SidebarItems.
    const newBtn = screen.getByTestId('dashboards-nav-new');
    expect(newBtn.className).toContain('max-lg:min-h-11');
    expect(explorerBtn.className).toContain('min-h-11');
  });

  it('highlights the active dashboard row via SidebarItem on detail paths', () => {
    renderPanel('/dashboard/pr-board');

    expect(screen.getByTestId('dashboards-nav-saved')).toBeDefined();
    expect(screen.getByTestId('dashboards-nav-prebuilt')).toBeDefined();
    expect(screen.getByText('PR Board').closest('button')!.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Strength Trends').closest('button')!.getAttribute('aria-current')).toBeNull();
    expect(screen.getByTestId('dashboards-nav-new')).toBeDefined();
  });

  it('closes mobile drawer on navigation click', () => {
    let closed = 0;
    render(
      <MemoryRouter initialEntries={['/dashboards']}>
        <NavigationDrawerProvider close={() => { closed += 1; }}>
          <DashboardsNavPanel itemsOverride={ITEMS} currentPath="/dashboards" location={LOCATION} />
        </NavigationDrawerProvider>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByText('PR Board'));
    expect(closed).toBe(1);
  });

  it('enforces single-winner active highlight even when saved and prebuilt boards share slugs or transition', () => {
    const duplicateItems: DashboardListItem[] = [
      { slug: 'new-dashboard', title: 'New Dashboard', editable: true },
      { slug: 'training-block-review', title: 'Training Block Review', editable: true },
      { slug: 'training-block-review', title: 'Training Block Review', editable: false },
    ];
    const { container } = render(
      <MemoryRouter initialEntries={['/dashboard/new-dashboard']}>
        <DashboardsNavPanel itemsOverride={duplicateItems} currentPath="/dashboard/new-dashboard" location={LOCATION} />
      </MemoryRouter>,
    );

    const activeItems = container.querySelectorAll('[aria-current="page"]');
    expect(activeItems).toHaveLength(1);
    expect(screen.getByText('New Dashboard').closest('button')!.getAttribute('aria-current')).toBe('page');
    expect(screen.getByText('Training Block Review').closest('button')!.getAttribute('aria-current')).toBeNull();
  });

  it('opens quick-start dialog from + New dashboard with Blank, From Template, and From Recent Workout choices', async () => {
    const created: Array<{ title?: string }> = [];
    const cloned: Array<{ slug: string; title?: string; allocateNewSlug?: boolean }> = [];
    const createdWorkout: Array<{ title: string; resultId: string }> = [];

    spyOn(dashboardNotesModule, 'usePrebuiltDashboardSeeds').mockReturnValue(
      buildDashboardSeeds({
        'markdown/dashboards/training-block-review.md':
          '---\ndashboard: true\ntitle: Training Block Review\nslug: training-block-review\n---\n# Training Block Review\n',
      }),
    );
    spyOn(storageService, 'getRecentSessions').mockResolvedValue([
      {
        id: 'sess-99',
        noteId: 'note-fran',
        blockId: 'wod-1',
        blockVersion: 1,
        blockContentId: 'bc-fran',
        startTime: Date.now() - 3600_000,
        endTime: Date.now() - 3500_000,
        duration: 100_000,
        completed: true,
        createdAt: Date.now() - 3500_000,
      },
    ]);
    spyOn(storageService, 'getNotesByIds').mockResolvedValue([
      {
        id: 'note-fran',
        title: 'Fran Benchmark',
        rawContent: '# Fran Benchmark\n',
        blocks: {},
        createdAt: Date.now(),
        sourceRevision: 1,
      },
    ]);
    spyOn(dashboardNotes, 'createDashboard').mockImplementation((async (title?: string) => {
      created.push({ title });
      return { id: 'd1', slug: 'spring-squat-block', rawContent: '---\nslug: spring-squat-block\n---\n' };
    }) as never);
    spyOn(dashboardNotes, 'cloneDashboard').mockImplementation((async (slug, _raw, opts) => {
      const title = typeof opts === 'object' ? opts?.title : opts;
      const allocateNewSlug = typeof opts === 'object' ? opts?.allocateNewSlug : undefined;
      cloned.push({ slug, title, allocateNewSlug });
      return { id: 'd2', slug: 'my-template-copy', rawContent: '---\nslug: my-template-copy\n---\n' };
    }) as never);
    spyOn(dashboardNotes, 'createWorkoutDashboard').mockImplementation((async (opts) => {
      createdWorkout.push({ title: opts.title, resultId: opts.resultId });
      return { id: 'd3', slug: 'fran-board', rawContent: '---\nslug: fran-board\n---\n' };
    }) as never);

    renderPanel('/dashboards');
    fireEvent.click(screen.getByTestId('dashboards-nav-new'));

    expect(await screen.findByTestId('new-dashboard-quickstart')).toBeDefined();
    expect(screen.getByTestId('new-dashboard-mode-blank')).toBeDefined();
    expect(screen.getByTestId('new-dashboard-mode-template')).toBeDefined();
    expect(screen.getByTestId('new-dashboard-mode-workout')).toBeDefined();

    // 1. Blank with custom title
    fireEvent.change(screen.getByTestId('new-dashboard-title'), {
      target: { value: 'Spring Squat Block' },
    });
    fireEvent.click(screen.getByTestId('new-dashboard-create'));
    await waitFor(() => expect(created).toHaveLength(1));
    expect(created[0]!.title).toBe('Spring Squat Block');

    // 2. From Template allocates a fresh slug instead of shadowing the prebuilt template
    fireEvent.click(screen.getByTestId('dashboards-nav-new'));
    fireEvent.click(await screen.findByTestId('new-dashboard-mode-template'));
    fireEvent.click(screen.getByTestId('new-dashboard-create'));
    await waitFor(() => expect(cloned).toHaveLength(1));
    expect(cloned[0]!.slug).toBe('training-block-review');
    expect(cloned[0]!.allocateNewSlug).toBe(true);

    // 3. From Recent Workout
    fireEvent.click(screen.getByTestId('dashboards-nav-new'));
    fireEvent.click(await screen.findByTestId('new-dashboard-mode-workout'));
    await screen.findByText('Fran Benchmark');
    fireEvent.click(screen.getByTestId('new-dashboard-create'));
    await waitFor(() => expect(createdWorkout).toHaveLength(1));
    expect(createdWorkout[0]!.resultId).toBe('sess-99');
  });
});
