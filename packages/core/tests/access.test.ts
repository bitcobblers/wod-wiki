import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PRINCIPAL_ID,
  SYSTEM_PRINCIPAL_ID,
  actorPrincipalIds,
  derivePublicationStatusLabel,
  derivePublicationVisibility,
  isAccessGrantActive,
  isNoteEditable,
  isNotebookLanding,
  isPublishableNotebookLanding,
  isScopedNotebookId,
  notebookSlugFromId,
  parseScopedNotebookId,
  resolveNoteOwnership,
  resolveRecordOwnerId,
  resolveResourceVisibility,
  toScopedNotebookId,
  type AccessGrant,
} from '../src';

describe('Principal & AccessGrant contracts (ADR 0015)', () => {
  it('deduplicates actorPrincipalIds across actorId and memberOf groups', () => {
    expect(actorPrincipalIds({ actorId: 'u1' })).toEqual(['u1']);
    expect(
      actorPrincipalIds({ actorId: 'u1', memberOf: ['g1', 'u1', 'g2', 'g1', ''] }),
    ).toEqual(['u1', 'g1', 'g2']);
  });

  it('evaluates AccessGrant active, revoked, and expired lifecycle states', () => {
    const base: AccessGrant = {
      id: 'g-1',
      grantorId: 'u1',
      granteeId: 'u2',
      target: { kind: 'notebook', notebookId: 'nb:u1:strength', ownerId: 'u1' },
      capabilities: ['notebook:read', 'note:read'],
      status: 'active',
      createdAt: 1000,
    };

    expect(isAccessGrantActive(base, 2000)).toBe(true);
    expect(isAccessGrantActive({ ...base, status: 'pending' }, 2000)).toBe(false);
    expect(isAccessGrantActive({ ...base, status: 'revoked' }, 2000)).toBe(false);
    expect(isAccessGrantActive({ ...base, revokedAt: 1500 }, 2000)).toBe(false);
    expect(isAccessGrantActive({ ...base, expiresAt: 1500 }, 2000)).toBe(false);
    expect(isAccessGrantActive({ ...base, expiresAt: 3000 }, 2000)).toBe(true);
  });

  it('normalizes legacy public boolean and ResourceVisibility cleanly', () => {
    expect(resolveResourceVisibility({})).toBe('private');
    expect(resolveResourceVisibility({ public: true })).toBe('public');
    expect(resolveResourceVisibility({ visibility: 'shared' })).toBe('shared');
    expect(resolveResourceVisibility({ visibility: 'private', public: true })).toBe('private');
  });

  it('resolves effective record ownerId from ownerId, legacy userId, or provenance', () => {
    expect(resolveRecordOwnerId({ ownerId: 'u1', userId: 'u2' })).toBe('u1');
    expect(resolveRecordOwnerId({ userId: 'u2' })).toBe('u2');
    expect(resolveRecordOwnerId({ seedOrigin: 'seed' })).toBe(SYSTEM_PRINCIPAL_ID);
    expect(resolveRecordOwnerId({})).toBe(DEFAULT_PRINCIPAL_ID);
  });
});

describe('Owner-scoped Notebook IDs & multi-principal ownership classification', () => {
  it('formats and parses owner-qualified and legacy Notebook IDs', () => {
    expect(toScopedNotebookId('strength')).toBe('notebook/strength');
    expect(toScopedNotebookId('strength', DEFAULT_PRINCIPAL_ID)).toBe('notebook/strength');
    expect(toScopedNotebookId('defaults', 'u1')).toBe('notebook/defaults');
    expect(toScopedNotebookId('strength', 'u1')).toBe('nb:u1:strength');
    expect(toScopedNotebookId('journal', 'u1')).toBe('nb:u1:journal');
    expect(toScopedNotebookId('gym-program', 'gym:iron')).toBe('nb:gym:iron:gym-program');

    expect(isScopedNotebookId('nb:u1:strength')).toBe(true);
    expect(isScopedNotebookId('nb:gym:iron:gym-program')).toBe(true);
    expect(isScopedNotebookId('notebook/strength')).toBe(false);

    expect(parseScopedNotebookId('nb:gym:iron:gym-program')).toEqual({
      ownerId: 'gym:iron',
      slug: 'gym-program',
    });
    expect(notebookSlugFromId('nb:gym:iron:gym-program')).toBe('gym-program');
    expect(notebookSlugFromId('notebook/strength')).toBe('strength');
  });

  it('recognizes scoped notebook landings as publishable landings', () => {
    const landing = {
      id: 'nb:u1:strength',
      notebookId: 'nb:u1:strength',
      seedOrigin: 'user' as const,
    };
    expect(isNotebookLanding(landing)).toBe(true);
    expect(isPublishableNotebookLanding(landing)).toBe(true);
    expect(
      isPublishableNotebookLanding({
        id: 'nb:u1:defaults',
        notebookId: 'nb:u1:defaults',
        seedOrigin: 'user',
      }),
    ).toBe(false);
  });

  it('classifies notes owned by another principal as shared with capability-driven editability', () => {
    const note = {
      id: 'note-1',
      ownerId: 'principal-a',
      notebookId: 'nb:principal-a:program',
      seedOrigin: 'user' as const,
    };

    // Legacy single-user call (no actorContext) remains editable user note
    expect(resolveNoteOwnership(note).kind).toBe('user');
    expect(isNoteEditable(note)).toBe(true);

    // Same principal acting -> user owned, editable, publishable
    const asOwner = resolveNoteOwnership(note, 'user', note.notebookId, { actorId: 'principal-a' });
    expect(asOwner.kind).toBe('user');
    expect(asOwner.editable).toBe(true);
    expect(asOwner.canPublish).toBe(true);

    // Another principal with read+fork -> shared, read-only, forkable, not publishable
    const asReader = resolveNoteOwnership(note, 'user', note.notebookId, {
      actorId: 'principal-b',
      grantedCapabilities: ['notebook:read', 'note:read', 'note:fork'],
    });
    expect(asReader.kind).toBe('shared');
    expect(asReader.editable).toBe(false);
    expect(asReader.canPublish).toBe(false);
    expect(asReader.canFork).toBe(true);
    expect(isNoteEditable(note, 'user', note.notebookId, { actorId: 'principal-b' })).toBe(false);

    // Co-author principal with note:write -> shared, editable
    const asWriter = resolveNoteOwnership(note, 'user', note.notebookId, {
      actorId: 'principal-c',
      grantedCapabilities: ['notebook:read', 'note:write'],
    });
    expect(asWriter.kind).toBe('shared');
    expect(asWriter.editable).toBe(true);
    expect(
      isNoteEditable(note, 'user', note.notebookId, {
        actorId: 'principal-c',
        grantedCapabilities: ['note:write'],
      }),
    ).toBe(true);
  });

  it('derives Shared visibility and Shared Notebook status label cleanly', () => {
    const sharedOwner = derivePublicationVisibility({
      notebookShared: true,
      publicSessions: 0,
      totalSessions: 2,
    });
    expect(sharedOwner.visibility).toBe('Shared');
    expect(sharedOwner.displayLabel).toBe('Shared');

    const sharedGrantee = derivePublicationVisibility({
      notebookShared: true,
      publicSessions: 0,
      totalSessions: 0,
      ownership: { kind: 'shared', editable: false, canPublish: false },
    });
    expect(sharedGrantee.visibility).toBe('Private');
    expect(sharedGrantee.displayLabel).toBe('Shared Notebook');
    expect(derivePublicationStatusLabel('Shared', { kind: 'shared' })).toBe('Shared Notebook');
  });
});
