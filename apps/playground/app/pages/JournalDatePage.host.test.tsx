import { afterEach, describe, expect, it } from 'bun:test';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import {
  renderWithPlaygroundHost,
  setupPlaygroundTestHost,
  type PlaygroundRenderResult,
} from '@/testing/host';
import { TEST_IDS } from '@/lib/testIds';
import { ResponsiveActionsProvider } from '../nav/ResponsiveActions';
import { useNav, type L3ActionItem } from '../nav/NavContext';
import { SecondaryNav } from '../nav/SecondaryNav';
import { JournalDatePage } from './JournalDatePage';

function L3ActionsProbe({ onActions }: { onActions: (items: L3ActionItem[]) => void }) {
  const { l3Actions } = useNav();
  onActions(l3Actions ?? []);
  return null;
}

describe('JournalDatePage empty day L3 Page options (WW-059)', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    cleanup();
    for (const host of activeHosts.splice(0)) {
      await host.cleanup();
    }
  });

  it('mounts the L3 Page options panel on an empty /day/:date with date-level actions enabled and note-specific actions disabled', async () => {
    let latestActions: L3ActionItem[] = [];

    const host = await renderWithPlaygroundHost(
      <ResponsiveActionsProvider>
        <L3ActionsProbe
          onActions={(items) => {
            latestActions = items;
          }}
        />
        <JournalDatePage journalDate="2099-05-01" theme="light" />
        <SecondaryNav />
      </ResponsiveActionsProvider>,
      { route: '/day/2099-05-01' },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(screen.queryByText('Loading…')).toBeNull();
    });

    await waitFor(() => {
      expect(latestActions.length).toBeGreaterThan(0);
    });

    const panel = await screen.findByTestId(TEST_IDS.L3_ACTIONS);
    expect(panel).toBeTruthy();

    // Date-level actions are present and enabled.
    const byId = new Map(latestActions.map((a) => [a.id, a]));
    expect(byId.get('day-add-note')?.disabled).toBeFalsy();
    expect(byId.get('day-pick-workout')?.disabled).toBeFalsy();
    expect(byId.get('day-copy-link')?.disabled).toBeFalsy();
    expect(byId.get('day-jump-today')?.disabled).toBeFalsy();
    expect(byId.get('day-open-journal')?.disabled).toBeFalsy();

    // Note-specific actions are visible in the panel but disabled on an empty day.
    expect(byId.get('day-empty-notebooks')?.disabled).toBe(true);
    expect(byId.get('day-empty-clone')?.disabled).toBe(true);
    expect(byId.get('day-empty-export')?.disabled).toBe(true);
    expect(byId.get('day-empty-delete')?.disabled).toBe(true);

    // The primary Add note CTA and disabled Delete note button are rendered in SecondaryNav.
    expect(within(panel).getByRole('button', { name: 'Add note' })).toBeTruthy();
    const deleteBtn = within(panel).getByTestId('l3-delete-note') as HTMLButtonElement;
    expect(deleteBtn.disabled).toBe(true);
  });

  it('WW-239: clicking Add timer on a /day/:date note card mutates the live editor and persists to storage', async () => {
    const setup = await setupPlaygroundTestHost();
    const noteId = '01950000-0000-7000-8000-000000000239';
    const created = await setup.notePersistence.createNote({
      id: noteId,
      targetDate: Date.parse('2099-05-02T12:00:00Z'),
      journalDate: '2099-05-02',
      title: 'Morning Mobility Seed',
      rawContent: '# Morning Mobility Seed\n\nLight warmup.\n',
      type: 'note',
    });

    const host = await renderWithPlaygroundHost(
      <ResponsiveActionsProvider>
        <JournalDatePage journalDate="2099-05-02" theme="light" />
        <SecondaryNav />
      </ResponsiveActionsProvider>,
      { route: '/day/2099-05-02', storage: setup.storage },
    );
    activeHosts.push(host);

    const optionsBtn = await waitFor(() =>
      screen.getByTestId(`note-card-options-${created.id}`),
    );
    fireEvent.click(optionsBtn);

    const addTimerItem = await waitFor(() =>
      screen.getByRole('menuitem', { name: 'Add timer' }),
    );
    fireEvent.click(addTimerItem);

    await waitFor(async () => {
      const updated = await setup.storage.readonly('notes').get(created.id);
      expect(updated?.rawContent).toContain('```time\nLight warmup.\n```');
      expect((updated?.sourceRevision ?? 0)).toBeGreaterThanOrEqual(2);
    });

    await waitFor(() => {
      const editors = screen.getAllByRole('textbox', { name: 'Note editor' });
      expect(editors.some((el) => el.textContent?.includes('Light warmup.'))).toBe(true);
    });
  });

  it('WW-227: removes Scheduled Plans strip immediately when a scheduled note is deleted without reload', async () => {
    const { journalNotes } = await import('../services/journalNotes');
    const { journalSchedule } = await import('../services/journalSchedule');
    const setup = await setupPlaygroundTestHost();
    const noteId = '01950000-0000-7000-8000-000000000227';
    await setup.notePersistence.createNote({
      id: noteId,
      targetDate: Date.parse('2099-05-03T12:00:00Z'),
      journalDate: '2099-05-03',
      title: 'Scheduled Fran Plan',
      rawContent: '# Scheduled Fran Plan\n\n```wod\n21-15-9 Thrusters & Pull-ups\n```\n',
      type: 'note',
    });

    const host = await renderWithPlaygroundHost(
      <ResponsiveActionsProvider>
        <JournalDatePage journalDate="2099-05-03" theme="light" />
        <SecondaryNav />
      </ResponsiveActionsProvider>,
      { route: '/day/2099-05-03', storage: setup.storage },
    );
    activeHosts.push(host);

    await journalSchedule.scheduleNote({
      noteId,
      date: '2099-05-03',
    });

    const scheduledSection = await waitFor(() =>
      screen.getByTestId(TEST_IDS.DAY_SCHEDULED_SECTION),
    );
    expect(scheduledSection.textContent).toContain('Scheduled Plans (1)');
    expect(scheduledSection.textContent).toContain('Scheduled Fran Plan');

    await journalNotes.delete(noteId);

    await waitFor(() => {
      expect(screen.queryByTestId(TEST_IDS.DAY_SCHEDULED_SECTION)).toBeNull();
    });
  });
});

describe('JournalDatePage primary Add note action (WW-297)', () => {
  const activeHosts: PlaygroundRenderResult[] = [];

  afterEach(async () => {
    cleanup();
    for (const host of activeHosts.splice(0)) {
      await host.cleanup();
    }
  });

  it('renders the primary + Add note action on desktop when notes already exist', async () => {
    const setup = await setupPlaygroundTestHost();
    await setup.notePersistence.createNote({
      id: '01950000-0000-7000-8000-000000000297',
      targetDate: Date.parse('2099-05-04T12:00:00Z'),
      journalDate: '2099-05-04',
      title: 'Existing Morning Session',
      rawContent: '# Existing Morning Session\n\nAlready logged.\n',
      type: 'note',
    });

    const host = await renderWithPlaygroundHost(
      <ResponsiveActionsProvider>
        <JournalDatePage journalDate="2099-05-04" theme="light" />
      </ResponsiveActionsProvider>,
      { route: '/day/2099-05-04', storage: setup.storage },
    );
    activeHosts.push(host);

    // Desktop test environment (no mobile media match) — ResponsiveActions
    // renders inline, so the action must be present even with notes on the day.
    await waitFor(() => {
      expect(screen.queryByText('Loading…')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText('Existing Morning Session')).toBeTruthy();
    });

    const addBtn = screen.getByRole('button', { name: '+ Add note' });
    expect(addBtn).toBeTruthy();
  });

  it('opens CreateJournalNoteDialog prefilled with the day when + Add note is clicked', async () => {
    const setup = await setupPlaygroundTestHost();
    await setup.notePersistence.createNote({
      id: '01950000-0000-7000-8000-000000000298',
      targetDate: Date.parse('2099-05-05T12:00:00Z'),
      journalDate: '2099-05-05',
      title: 'Existing Evening Session',
      rawContent: '# Existing Evening Session\n\nAlready logged.\n',
      type: 'note',
    });

    const host = await renderWithPlaygroundHost(
      <ResponsiveActionsProvider>
        <JournalDatePage journalDate="2099-05-05" theme="light" />
      </ResponsiveActionsProvider>,
      { route: '/day/2099-05-05', storage: setup.storage },
    );
    activeHosts.push(host);

    await waitFor(() => {
      expect(screen.queryByText('Loading…')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.getByText('Existing Evening Session')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: '+ Add note' }));

    const dialog = await screen.findByRole('dialog');
    const dateInput = within(dialog).getByLabelText('Date') as HTMLInputElement;
    expect(dateInput.value).toBe('2099-05-05');
  });
});
