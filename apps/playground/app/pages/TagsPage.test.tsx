import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { TagsPage } from './TagsPage';
import { InMemoryStorage } from '@/services/storage/InMemoryStorage';
import { setStorageForTesting, resetStorageForTesting, storageService } from '@/services/storage';

afterEach(() => {
    cleanup();
    resetStorageForTesting();
});

function renderTags(initialTag?: string, route = '/t/general/heavy') {
    return render(
        <MemoryRouter initialEntries={[route]}>
            <TagsPage initialTag={initialTag} />
        </MemoryRouter>
    );
}

/** Mirrors AppContent's tagDetail wiring: the router param is passed through
 *  verbatim — React Router already decodes it once. */
function TagRouteMirror() {
    const { type, tag } = useParams();
    return <TagsPage key={`${type ?? ''}/${tag ?? ''}`} initialType={type} initialTag={tag} />;
}

function renderTagRoute(route: string) {
    return render(
        <MemoryRouter initialEntries={[route]}>
            <Routes>
                <Route path="/t/:type" element={<TagRouteMirror />} />
                <Route path="/t/:type/:tag" element={<TagRouteMirror />} />
            </Routes>
        </MemoryRouter>
    );
}

describe('TagsPage — the tag editor at /t/:type/:tag', () => {
    beforeEach(async () => {
        setStorageForTesting(new InMemoryStorage());
    });

    it('opens the requested tag in the editor', async () => {
        await storageService.putTag({ id: 'tag-1', label: 'heavy', createdAt: 1000 });

        renderTags('heavy');

        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit heavy' })).toBeTruthy(), { timeout: 5000 });
    });

    it('opens the tag a ?tag= link points at', async () => {
        await storageService.putTag({ id: 'tag-1', label: 'heavy', createdAt: 1000 });

        renderTags(undefined, `/t/general/heavy?tag=heavy`);

        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit heavy' })).toBeTruthy(), { timeout: 5000 });
    });

    it('opens the built-in tonnage tag with its contributions in clean storage', async () => {
        renderTags('tonnage', '/t/tag/tonnage');

        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit tonnage' })).toBeTruthy(), { timeout: 5000 });
        await waitFor(() => expect(screen.getByDisplayValue('resistance')).toBeTruthy(), { timeout: 5000 });
        await waitFor(() => expect(screen.getByDisplayValue('24')).toBeTruthy(), { timeout: 5000 });
        await waitFor(() => expect(screen.getByDisplayValue('reps * resistance')).toBeTruthy(), { timeout: 5000 });
        expect(screen.queryByText('This tag contributes nothing yet.')).toBeNull();
    });

    it('renders a percent-containing tag route without a URIError', async () => {
        // Row/editor links encode '%' as %25; the router decodes the param
        // exactly once. A second decode (decodeURIComponent('%')) throws —
        // the param must be passed through verbatim.
        await storageService.putTag({ id: 'tag-1', label: '50%', createdAt: 1000 });

        renderTagRoute('/t/general/50%25');
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit 50%' })).toBeTruthy(), { timeout: 5000 });
    });

    it('resolves a slash-containing label as one route segment', async () => {
        // '%2F' must not split into an extra path segment — the whole
        // decoded label names the edited tag.
        await storageService.putTag({ id: 'tag-1', label: 'a/b', createdAt: 1000 });

        renderTagRoute('/t/general/a%2Fb');
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit a/b' })).toBeTruthy(), { timeout: 5000 });
    });

    it('creates a tag and selects it', async () => {
        renderTags();
        const input = await waitFor(() => screen.getByPlaceholderText('heavy'), { timeout: 5000 });
        fireEvent.change(input, { target: { value: 'sprint' } });
        fireEvent.click(screen.getByText('Add Tag'));

        await waitFor(async () => {
            const tags = await storageService.getAllTags();
            expect(tags.map(tag => tag.label)).toEqual(['sprint']);
        }, { timeout: 5000 });
        // The new tag is the edited one.
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit sprint' })).toBeTruthy(), { timeout: 5000 });
    });

    it('saves the contributions a tag carries', async () => {
        await storageService.putTag({ id: 'tag-1', label: 'heavy', createdAt: 1000 });

        renderTags('heavy');

        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit heavy' })).toBeTruthy(), { timeout: 5000 });
        const metricBtn = await waitFor(() => screen.getByRole('button', { name: /metric/i }), { timeout: 5000 });
        fireEvent.click(metricBtn);

        const typeInput = await waitFor(() => screen.getByLabelText('Metric type'), { timeout: 5000 });
        fireEvent.change(typeInput, { target: { value: 'intensity' } });
        const valueInput = screen.getByLabelText('Metric value');
        fireEvent.change(valueInput, { target: { value: 'heavy' } });

        fireEvent.click(screen.getByText('Save'));

        await waitFor(async () => {
            const tags = await storageService.getAllTags();
            expect(tags[0].contributions).toEqual([
                { kind: 'metric', type: 'intensity', value: 'heavy' },
            ]);
        }, { timeout: 5000 });
        await waitFor(async () => {
            const note = await storageService.getNote('t/tag/heavy');
            expect(note).toBeTruthy();
            expect(note!.rawContent).toContain('metrics.intensity: heavy');
            expect(note!.rawContent).toContain('```query');
        }, { timeout: 5000 });
    });

    it('refuses a second tag with the same name', async () => {
        await storageService.putTag({ id: 'tag-1', label: 'heavy', createdAt: 1000 });

        renderTags('heavy');
        const input = await waitFor(() => screen.getByPlaceholderText('heavy'), { timeout: 5000 });
        fireEvent.change(input, { target: { value: 'heavy' } });
        fireEvent.click(screen.getByText('Add Tag'));

        await waitFor(() => expect(screen.getByText(/already exists/)).toBeTruthy(), { timeout: 5000 });
    });

    it('points at the catalogue when no tag is selected', async () => {
        await storageService.putTag({ id: 'tag-1', label: 'heavy', createdAt: 1000 });

        renderTags(undefined, '/t/general/');

        await waitFor(() => expect(screen.getByText(/tag catalogue/)).toBeTruthy(), { timeout: 5000 });
    });

    it('renders Tag Category Property Note and child tags list at /t/:type', async () => {
        await storageService.putTagType({ id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 1000 });
        await storageService.putTag({ id: 'tag-cf', label: 'crossfit', type: 'domain', createdAt: 1001 });
        await storageService.putTag({ id: 'tag-pk', label: 'parkour', type: 'domain', createdAt: 1002 });

        renderTagRoute('/t/domain');

        await waitFor(() => expect(screen.getByText('Category: Domain')).toBeTruthy(), { timeout: 5000 });
        await waitFor(() => expect(screen.getByText('#crossfit')).toBeTruthy(), { timeout: 5000 });
        expect(screen.getByText('#parkour')).toBeTruthy();
    });

    it('persists the category note when Save Category Note is clicked', async () => {
        // Dogfood finding 4: on /t/domain, Save Category Note silently lost
        // the whole save (the synthesized ```query widget aborted the commit),
        // so the added frontmatter metric vanished and the category
        // contribution was absent after reload.
        await storageService.putTagType({ id: 'type-domain', name: 'domain', label: 'Domain', createdAt: 1000 });

        renderTagRoute('/t/domain');

        const saveButton = await waitFor(
            () => screen.getByRole('button', { name: 'Save Category Note' }),
            { timeout: 5000 },
        );
        fireEvent.click(saveButton);

        await waitFor(async () => {
            const stored = await storageService.getNote('t/domain');
            expect(stored).toBeTruthy();
            expect(stored!.rawContent).toContain('```query');
        }, { timeout: 5000 });
    });

    it('keeps 375px viewports overflow-free — no fixed-width form floors (WW-037)', async () => {
        renderTags();

        // The page shell clamps itself: full-width, capped content, horizontal
        // overflow hidden inside the scroll container.
        const shell = await waitFor(() =>
            document.querySelector('main .space-y-8, body .space-y-8'),
        ) as HTMLElement;
        expect(shell.className).toContain('w-full');
        expect(shell.className).toContain('min-w-0');
        expect(shell.className).toContain('overflow-x-hidden');
        expect(shell.className).toContain('px-4');
        expect(shell.classList.contains('p-6')).toBe(false);

        // The New tag form no longer carries the 200px Name floor or the
        // fixed 160px Kind column — both collapse to full width on mobile.
        const newTagSection = shell.querySelector('#tags-new')!;
        expect(newTagSection.querySelector('.min-w-\\[200px\\]')).toBeNull();
        expect(newTagSection.querySelector('.w-40')).toBeNull();
    });

    it('WW-122: clicking Create #<tag> on the not-found panel creates the tag and opens its editor', async () => {
        renderTagRoute('/t/general/e2e-heavy-2099');

        const createBtn = await waitFor(
            () => screen.getByTestId('tag-not-found-create-btn'),
            { timeout: 5000 },
        );
        expect(createBtn.textContent).toContain('Create #e2e-heavy-2099');

        fireEvent.click(createBtn);

        await waitFor(async () => {
            const tags = await storageService.getAllTags();
            expect(tags.map(tag => tag.label)).toContain('e2e-heavy-2099');
        }, { timeout: 5000 });
        await waitFor(
            () => expect(screen.getByRole('heading', { name: 'Edit e2e-heavy-2099' })).toBeTruthy(),
            { timeout: 5000 },
        );
        expect(screen.queryByTestId('tag-not-found')).toBeNull();
    });

    it('WW-122: creating from a categorized not-found route preserves the category kind', async () => {
        renderTagRoute('/t/domain/e2e-domain-2099');

        const createBtn = await waitFor(
            () => screen.getByTestId('tag-not-found-create-btn'),
            { timeout: 5000 },
        );
        fireEvent.click(createBtn);

        await waitFor(async () => {
            const tags = await storageService.getAllTags();
            const created = tags.find(tag => tag.label === 'e2e-domain-2099');
            expect(created).toBeTruthy();
            expect(created?.type).toBe('domain');
        }, { timeout: 5000 });
        await waitFor(
            () => expect(screen.getByRole('heading', { name: 'Edit e2e-domain-2099' })).toBeTruthy(),
            { timeout: 5000 },
        );
    });

    it('WW-148: renders tag detail heading and tagged entries drill-down for /t/quality/:tag and /t/domain/:tag instead of generic Tags hub', async () => {
        await storageService.putTag({ id: 'tag-strength', label: 'strength', type: 'quality', createdAt: 1000 });
        await storageService.saveNoteSource({
            noteId: 'note-strength-1',
            rawContent: '---\ntitle: Heavy Back Squat\nquality: strength\n---\n5x5 Back Squat\n',
            blocks: {},
            expectedSourceRevision: 0,
            metadata: { title: 'Heavy Back Squat', type: 'note', tags: ['strength'] },
        });
        await storageService.storage.transaction(['note_tags'], 'readwrite', async (tx) => {
            await tx.readwrite('note_tags').put({
                id: 'note-strength-1:tag-strength',
                noteId: 'note-strength-1',
                tagId: 'tag-strength',
            });
        });

        renderTagRoute('/t/quality/strength');

        await waitFor(
            () => expect(screen.getByRole('heading', { level: 1, name: '#strength' })).toBeTruthy(),
            { timeout: 5000 },
        );
        expect(screen.queryByText(/A tag is a named bundle/)).toBeNull();
        const drilldown = await waitFor(() => screen.getByTestId('tag-detail-notes-list'), { timeout: 5000 });
        expect(drilldown.textContent).toContain('Heavy Back Squat');
    });

    it('WW-124: renders /t/discipline/rowing and /t/intensitytier/high detail views without falling back to generic Tags hub', async () => {
        await storageService.putTag({ id: 'tag-rowing', label: 'rowing', type: 'discipline', createdAt: 1000 });
        await storageService.putTag({ id: 'tag-high', label: 'high', type: 'intensitytier', createdAt: 1000 });

        const discView = renderTagRoute('/t/discipline/rowing');
        await waitFor(
            () => expect(screen.getByRole('heading', { level: 1, name: '#rowing' })).toBeTruthy(),
            { timeout: 5000 },
        );
        discView.unmount();

        renderTagRoute('/t/intensitytier/high');
        await waitFor(
            () => expect(screen.getByRole('heading', { level: 1, name: '#high' })).toBeTruthy(),
            { timeout: 5000 },
        );
    });

    it('hides Delete on built-in tags, confirms deletion of user tags with AlertDialog, and supports Global Override', async () => {
        // 1. Built-in tag shows Override globally instead of Delete
        const builtinView = renderTags('tonnage', '/t/tag/tonnage');
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit tonnage' })).toBeTruthy(), { timeout: 5000 });
        await waitFor(() => expect(screen.getByTestId('property-layer-strip')).toBeTruthy(), { timeout: 5000 });
        expect(screen.queryByTestId('tag-delete-btn')).toBeNull();
        expect(screen.getAllByRole('button', { name: /Override globally/i }).length).toBeGreaterThan(0);
        builtinView.unmount();

        // 2. User tag requires AlertDialog confirmation before deleting
        await storageService.putTag({ id: 'tag-custom-1', label: 'temp-tag', createdAt: 1000 });
        renderTags('temp-tag', '/t/general/temp-tag');
        await waitFor(() => expect(screen.getByRole('heading', { name: 'Edit temp-tag' })).toBeTruthy(), { timeout: 5000 });
        fireEvent.click(screen.getByTestId('tag-delete-btn'));
        const dialog = await screen.findByTestId('tag-delete-dialog');
        expect(dialog).toBeTruthy();
        fireEvent.click(screen.getByTestId('tag-delete-confirm'));
        await waitFor(async () => {
            const tags = await storageService.getAllTags();
            expect(tags.some(t => t.label === 'temp-tag')).toBe(false);
        }, { timeout: 5000 });
    });
});
