import type { ActorContext, PrincipalId } from '@bitcobblers/wod-wiki-core';

export interface HostRuntimeSnapshot {
  actor?: ActorContext;
  actorDisplayName?: string;
  resolvePrincipalLabel?: (principalId: PrincipalId) => string | undefined;
  skipClientSeedSync?: boolean;
}

let snapshot: HostRuntimeSnapshot = {};

export function setHostRuntimeSnapshot(next: HostRuntimeSnapshot | undefined): void {
  snapshot = next ?? {};
}

export function resetHostRuntimeSnapshot(): void {
  snapshot = {};
}

export function getHostRuntimeSnapshot(): HostRuntimeSnapshot {
  return snapshot;
}

export function getHostActor(): ActorContext | undefined {
  return snapshot.actor;
}

export function getHostActorDisplayName(): string | undefined {
  const explicit = snapshot.actorDisplayName?.trim();
  if (explicit) return explicit;
  const actor = snapshot.actor;
  if (!actor) return undefined;
  const fromClaims = actor.claims?.name ?? actor.claims?.displayName ?? actor.claims?.preferred_username;
  if (typeof fromClaims === 'string' && fromClaims.trim()) return fromClaims.trim();
  return snapshot.resolvePrincipalLabel?.(actor.actorId);
}

export function resolveHostPrincipalLabel(principalId: PrincipalId): string | undefined {
  return snapshot.resolvePrincipalLabel?.(principalId);
}
