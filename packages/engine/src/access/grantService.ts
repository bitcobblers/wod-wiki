/**
 * AccessGrantService — Headless domain service managing directional,
 * revocable `AccessGrant` records and `ResourceVisibility` updates over
 * `IStorage` (ADR 0015).
 *
 * Domain-neutral: never hardcodes coach/athlete/gym concepts; downstream
 * projects may store grants here or supply a custom `IAccessPolicy`.
 */

import {
  DEFAULT_PRINCIPAL_ID,
  isAccessGrantActive,
  type AccessCapability,
  type AccessGrant,
  type AccessGrantStatus,
  type AccessTarget,
  type Note,
  type PrincipalId,
  type ResourceVisibility,
  type Session,
} from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';

function mintUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface CreateAccessGrantInput {
  id?: string;
  grantorId?: PrincipalId;
  granteeId: PrincipalId;
  target: AccessTarget;
  capabilities: readonly AccessCapability[];
  relationKind?: string;
  status?: Extract<AccessGrantStatus, 'pending' | 'active'>;
  expiresAt?: number;
  now?: number;
}

export async function createAccessGrant(
  storage: IStorage,
  input: CreateAccessGrantInput,
): Promise<AccessGrant> {
  const grantorId = input.grantorId?.trim() || DEFAULT_PRINCIPAL_ID;
  const granteeId = input.granteeId.trim();
  if (!granteeId) throw new Error('AccessGrant requires a non-empty granteeId.');
  if (!input.capabilities.length) throw new Error('AccessGrant requires at least one capability.');

  const now = input.now ?? Date.now();
  const grant: AccessGrant = {
    id: input.id ?? mintUuid(),
    grantorId,
    granteeId,
    target: input.target,
    capabilities: [...new Set(input.capabilities)],
    ...(input.relationKind?.trim() ? { relationKind: input.relationKind.trim() } : {}),
    status: input.status ?? 'active',
    createdAt: now,
    updatedAt: now,
    ...(input.expiresAt !== undefined ? { expiresAt: input.expiresAt } : {}),
  };

  await storage.transaction(['access_grants'], 'readwrite', async (tx) => {
    await tx.readwrite('access_grants').put(grant);
  });

  return grant;
}

export async function acceptAccessGrant(
  storage: IStorage,
  grantId: string,
  now = Date.now(),
): Promise<AccessGrant> {
  return storage.transaction(['access_grants'], 'readwrite', async (tx) => {
    const existing = await tx.readonly('access_grants').get(grantId);
    if (!existing) throw new Error(`AccessGrant not found: ${grantId}`);
    if (existing.status === 'revoked') {
      throw new Error(`Revoked AccessGrant '${grantId}' cannot be accepted.`);
    }
    const updated: AccessGrant = {
      ...existing,
      status: 'active',
      updatedAt: now,
    };
    await tx.readwrite('access_grants').put(updated);
    return updated;
  });
}

export async function revokeAccessGrant(
  storage: IStorage,
  grantId: string,
  now = Date.now(),
): Promise<AccessGrant> {
  return storage.transaction(['access_grants'], 'readwrite', async (tx) => {
    const existing = await tx.readonly('access_grants').get(grantId);
    if (!existing) throw new Error(`AccessGrant not found: ${grantId}`);
    const updated: AccessGrant = {
      ...existing,
      status: 'revoked',
      revokedAt: now,
      updatedAt: now,
    };
    await tx.readwrite('access_grants').put(updated);
    return updated;
  });
}

export async function listGrantsByGrantor(
  storage: IStorage,
  grantorId: PrincipalId,
  options: { activeOnly?: boolean; now?: number } = {},
): Promise<AccessGrant[]> {
  let rows: AccessGrant[];
  try {
    rows = await storage.readonly('access_grants').getAllFromIndex('by-grantor', grantorId);
  } catch {
    rows = (await storage.readonly('access_grants').getAll()).filter((g) => g.grantorId === grantorId);
  }
  if (!options.activeOnly) return rows;
  const ts = options.now ?? Date.now();
  return rows.filter((g) => isAccessGrantActive(g, ts));
}

export async function listGrantsForGrantee(
  storage: IStorage,
  granteeIds: PrincipalId | readonly PrincipalId[],
  options: { activeOnly?: boolean; now?: number } = {},
): Promise<AccessGrant[]> {
  const ids = Array.isArray(granteeIds) ? [...granteeIds] : [granteeIds];
  let rows: AccessGrant[];
  try {
    rows = (await storage.readonly('access_grants').getAllFromIndexMany('by-grantee', ids)).flat();
  } catch {
    const set = new Set(ids);
    rows = (await storage.readonly('access_grants').getAll()).filter((g) => set.has(g.granteeId));
  }
  const deduped = new Map<string, AccessGrant>();
  const ts = options.now ?? Date.now();
  for (const row of rows) {
    if (options.activeOnly && !isAccessGrantActive(row, ts)) continue;
    deduped.set(row.id, row);
  }
  return [...deduped.values()];
}

export async function setResourceVisibility(
  storage: IStorage,
  input: {
    store: 'notes' | 'sessions';
    id: string;
    visibility: ResourceVisibility;
  },
): Promise<Note | Session> {
  if (input.store === 'notes') {
    return storage.transaction(['notes'], 'readwrite', async (tx) => {
      const existing = await tx.readonly('notes').get(input.id);
      if (!existing) throw new Error(`Note not found: ${input.id}`);
      const updated: Note = {
        ...existing,
        visibility: input.visibility,
        public: input.visibility === 'public',
      };
      await tx.readwrite('notes').put(updated);
      return updated;
    });
  }
  return storage.transaction(['sessions'], 'readwrite', async (tx) => {
    const existing = await tx.readonly('sessions').get(input.id);
    if (!existing) throw new Error(`Session not found: ${input.id}`);
    const updated: Session = {
      ...existing,
      visibility: input.visibility,
      public: input.visibility === 'public',
    };
    await tx.readwrite('sessions').put(updated);
    return updated;
  });
}
