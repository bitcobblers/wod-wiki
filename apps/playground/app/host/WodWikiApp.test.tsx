import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { Flame } from 'lucide-react';
import { toScopedNotebookId, type ActorContext } from '@bitcobblers/wod-wiki-core';
import { buildTestNote } from '@bitcobblers/wod-wiki-core/testing';
import { InMemoryStorage } from '@bitcobblers/wod-wiki-storage';
import { GrantBasedAccessPolicy, ScopedStorage } from '@bitcobblers/wod-wiki-storage/access';
import { createAccessGrant } from '@bitcobblers/wod-wiki-engine';
import { WodWikiApp } from './WodWikiApp';
import { resetStorageForTesting } from '@/services/storage';
import { resetHostRuntimeSnapshot } from '@/services/hostRuntime';
import { resetFeedReadinessForTest } from '@/services/feed/feedReadiness';

afterEach(() => {
  cleanup();
  resetHostRuntimeSnapshot();
  resetStorageForTesting();
  resetFeedReadinessForTest();
  window.history.replaceState({}, '', '/');
});

describe('WodWikiApp mountable host', () => {
  it('mounts with injected ScopedStorage, custom brand/account/nav/routes, and skips client seed sync', async () => {
    const raw = new InMemoryStorage();
    const policy = new GrantBasedAccessPolicy(raw);
    const author: ActorContext = { actorId: 'principal:author', memberOf: [] };
    const member: ActorContext = { actorId: 'principal:member', memberOf: ['group:track-1'] };
    const authorStorage = new ScopedStorage(raw, author, policy);
    const memberStorage = new ScopedStorage(raw, member, policy);

    const sharedNb = toScopedNotebookId('shared-program', author.actorId);
    const shared = buildTestNote({
      id: 'shared-note-1',
      title: 'Threshold Row',
      rawContent: '# Threshold Row\n\n```wod\n3 rounds:\n  500m Row\n  15 Burpees\n```\n',
      notebookId: sharedNb,
      notebookIds: [sharedNb],
      ownerId: author.actorId,
      visibility: 'shared',
    });

    await authorStorage.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(shared.note);
      await tx.readwrite('block_revisions').putMany(shared.revisions);
    });

    await createAccessGrant(authorStorage, {
      grantorId: author.actorId,
      granteeId: 'group:track-1',
      target: { kind: 'notebook', notebookId: sharedNb, ownerId: author.actorId },
      capabilities: ['note:read', 'notebook:subscribe'],
    });

    window.history.replaceState({}, '', '/host-custom');

    render(
      <WodWikiApp
        storage={memberStorage}
        actor={member}
        actorDisplayName="Taylor Member"
        resolvePrincipalLabel={(id) => (id === 'principal:author' ? 'Alex Author' : id)}
        skipClientSeedSync
        defaultHomeRoute="/journal"
        brandLabel="Custom Host"
        brandSlot={<span data-testid="custom-brand-mark">CH</span>}
        accountSlot={<div data-testid="custom-account-slot">Taylor Member</div>}
        hidePromoLinks
        extraNavItems={[
          {
            id: 'host-studio',
            label: 'Studio',
            to: '/host-custom',
            icon: Flame,
          },
        ]}
        extraRoutes={[
          {
            path: '/host-custom',
            title: 'Custom Studio',
            element: <div data-testid="custom-host-page">Hosted Workspace Content</div>,
          },
        ]}
      />,
    );

    await waitFor(() => {
      expect(screen.getByTestId('custom-host-page')).toBeTruthy();
    });

    expect(screen.getByTestId('custom-brand-mark')).toBeTruthy();
    expect(screen.getByTestId('custom-account-slot')).toBeTruthy();
    expect(screen.getByTestId('nav-l1-host-studio')).toBeTruthy();
    // Client seed sync was skipped so the readiness gate settled cleanly without errors
    expect(document.documentElement.dataset.feedState).toBe('ready');
  });

  it('opens a shared note read-only with resolved author principal label inside WodWikiApp', async () => {
    const raw = new InMemoryStorage();
    const policy = new GrantBasedAccessPolicy(raw);
    const author: ActorContext = { actorId: 'principal:author', memberOf: [] };
    const member: ActorContext = { actorId: 'principal:member', memberOf: ['group:track-1'] };
    const authorStorage = new ScopedStorage(raw, author, policy);
    const memberStorage = new ScopedStorage(raw, member, policy);

    const sharedNb = toScopedNotebookId('shared-program', author.actorId);
    const shared = buildTestNote({
      id: 'shared-note-readonly',
      title: 'Shared Track Session',
      rawContent: '# Shared Track Session\n\n```wod\n10:00 AMRAP\n  10 Air Squats\n  10 Push-ups\n```\n',
      notebookId: sharedNb,
      notebookIds: [sharedNb],
      ownerId: author.actorId,
      visibility: 'shared',
    });

    await authorStorage.transaction(['notes', 'block_revisions'], 'readwrite', async (tx) => {
      await tx.readwrite('notes').put(shared.note);
      await tx.readwrite('block_revisions').putMany(shared.revisions);
    });

    await createAccessGrant(authorStorage, {
      grantorId: author.actorId,
      granteeId: 'group:track-1',
      target: { kind: 'notebook', notebookId: sharedNb, ownerId: author.actorId },
      capabilities: ['note:read', 'notebook:subscribe'],
    });

    window.history.replaceState({}, '', '/note/shared-note-readonly');

    render(
      <WodWikiApp
        storage={memberStorage}
        actor={member}
        actorDisplayName="Taylor Member"
        resolvePrincipalLabel={(id) => (id === 'principal:author' ? 'Alex Author' : id)}
        skipClientSeedSync
      />,
    );

    await waitFor(
      () => {
        expect(screen.getByTestId('publication-pill').getAttribute('aria-label')).toBe(
          'Public note: Shared by Alex Author · Read-only',
        );
      },
      { timeout: 10000 },
    );
  });
});
