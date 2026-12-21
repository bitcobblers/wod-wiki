/**
 * membership.ts — identity contract shared by both backends.
 *
 * The single local membership (id 'default') is the owner of every
 * user-created record: adapters stamp `userId` onto rows on write (see
 * stampUserOwned), and the by-user index in STORE_DEFS is the ownership
 * crosswalk per store. Seed rows (seedOrigin === 'seed') stay unowned —
 * they are bundled content, not user data.
 */

import type { StoreName } from './contract';
import type { Membership } from './entities';

export const DEFAULT_MEMBERSHIP_ID = 'default';

export function createDefaultMembership(now: number = Date.now()): Membership {
  return { id: DEFAULT_MEMBERSHIP_ID, displayName: 'Anonymous', createdAt: now };
}

/** Stores that can hold user-created rows. Excluded: instance-wide `meta`,
 *  `memberships`, `principal_meta` (has explicit PK ownerId), and `access_grants`.
 *  The by-owner / by-user indexes in STORE_DEFS mirror this list — keep in lockstep. */
export const USER_OWNED_STORES: readonly StoreName[] = [
  'notes', 'page', 'page_notes', 'tags', 'tag_types', 'note_tags',
  'block_revisions', 'note_revisions',
  'sessions', 'attachments', 'events',
  'field_catalog', 'field_sources', 'field_values', 'field_catalog_meta',
  'efforts', 'block_index', 'block_efforts',
  'equipment', 'block_equipment',
  'notebook_links', 'property_overrides', 'schedule_items',
];

const STAMPABLE: Record<string, true> = Object.fromEntries(
  USER_OWNED_STORES.map((s) => [s, true as const])
);

/** Stamps `ownerId` (and legacy `userId` mirror) onto a user-owned row. Seed
 *  rows pass through untouched; rows carrying a pre-validated explicit
 *  `ownerId` (for delegated writes like `assignedById` / `recordedById`)
 *  preserve that ownerId. Values in non-user-owned stores are returned unchanged. */
export function stampUserOwned(store: StoreName, value: unknown, userId: string): unknown {
  if (!STAMPABLE[store]) return value;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const row = value as Record<string, unknown>;
  if (row.seedOrigin === 'seed') return value;
  const explicitOwner = typeof row.ownerId === 'string' && row.ownerId.trim().length > 0
    ? row.ownerId.trim()
    : undefined;
  const targetOwner = explicitOwner ?? userId;
  if (row.ownerId === targetOwner && row.userId === targetOwner) return value;
  return { ...row, ownerId: targetOwner, userId: targetOwner };
}
