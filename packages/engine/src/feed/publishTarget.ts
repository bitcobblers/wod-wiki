/**
 * Three-Plane Feed Publishing target abstraction & namespace-safe URL resolution.
 *
 * Strictly headless (0 DOM / React imports) so CLI, Web Workers, `wod server`,
 * and Playground UI share one canonical contract:
 *   1. `self-hosted` — `wod server` serving `/feed/*` with `POST /api/v1/feed/publish`
 *   2. `github-zip`  — Browser-local IndexedDB repository `.zip` / Folder export + `README.md`
 *   3. `cloud`       — Cloud-hosted API with `@<username>` account routing
 *                      (`https://<host>/@<username>/feed/` and `/@<username>/<notebook-slug>`)
 */

import { notebookSlugFromId } from '@bitcobblers/wod-wiki-core';

export type PublishTargetKind = 'self-hosted' | 'github-zip' | 'cloud';

export interface PublishTarget {
  kind: PublishTargetKind;
  label: string;
  available: boolean;
  active?: boolean;
  feedUrl?: string;
  subscribeUrl?: string;
  username?: string;
  origin?: string;
  unavailableReason?: string;
}

export const CLOUD_USERNAME_REGEX = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?$/;

const SAFE_NOTEBOOK_SLUG_REGEX = /^[a-z0-9][a-z0-9_-]{0,127}$/i;

export const RESERVED_CLOUD_USERNAMES: ReadonlySet<string> = new Set([
  'api',
  'app',
  'admin',
  'assets',
  'auth',
  'cloud',
  'dashboard',
  'dashboards',
  'day',
  'efforts',
  'equipment',
  'feed',
  'feeds',
  'guide',
  'home',
  'journal',
  'load',
  'login',
  'logout',
  'mcp',
  'note',
  'notebook',
  'notebooks',
  'notes',
  'page',
  'pages',
  'plan',
  'playground',
  'playgrounds',
  'profile',
  'review',
  'run',
  'search',
  'session',
  'sessions',
  'settings',
  'signup',
  'static',
  'subscribe',
  'syntax',
  'system',
  'tag',
  'tags',
  'tracker',
  'well-known',
  'wod',
  'www',
]);

/** Strip leading `@` characters, trim whitespace, and lowercase a cloud username. */
export function normalizeCloudUsername(raw: string): string {
  return raw.trim().replace(/^@+/, '').toLowerCase();
}

/** Validate a cloud username against the namespace-safe pattern and reserved route list. */
export function isValidCloudUsername(raw: string): boolean {
  const clean = normalizeCloudUsername(raw);
  if (!CLOUD_USERNAME_REGEX.test(clean)) return false;
  if (RESERVED_CLOUD_USERNAMES.has(clean)) return false;
  return true;
}

function normalizeHttpOrigin(rawOrigin: string): string {
  const trimmed = rawOrigin.trim();
  if (!trimmed) {
    throw new Error('Origin is required to resolve a publish URL.');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error(`Invalid origin URL: "${rawOrigin}"`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL scheme "${parsed.protocol}" in origin "${rawOrigin}"`);
  }
  return parsed.origin;
}

/** Resolve the self-hosted feed root URL (`https://<host>/feed/`). */
export function resolveSelfHostedFeedUrl(origin: string): string {
  return `${normalizeHttpOrigin(origin)}/feed/`;
}

/** Resolve a cloud-hosted user's feed root URL (`https://<host>/@<username>/feed/`). */
export function resolveCloudFeedUrl(origin: string, username: string): string {
  const clean = normalizeCloudUsername(username);
  if (!isValidCloudUsername(clean)) {
    throw new Error(
      `Invalid cloud username "${username}". Use 1-39 lowercase letters, digits, or hyphens (cannot start/end with hyphen or use a reserved route).`,
    );
  }
  return `${normalizeHttpOrigin(origin)}/@${clean}/feed/`;
}

/** Resolve a cloud-hosted user's notebook URL (`https://<host>/@<username>/<notebook-slug>`). */
export function resolveCloudNotebookUrl(
  origin: string,
  username: string,
  notebookSlug: string,
): string {
  const cleanUser = normalizeCloudUsername(username);
  if (!isValidCloudUsername(cleanUser)) {
    throw new Error(
      `Invalid cloud username "${username}". Use 1-39 lowercase letters, digits, or hyphens.`,
    );
  }
  const cleanSlug = notebookSlugFromId(notebookSlug.trim());
  if (!cleanSlug || !SAFE_NOTEBOOK_SLUG_REGEX.test(cleanSlug)) {
    throw new Error(`Invalid notebook slug "${notebookSlug}".`);
  }
  return `${normalizeHttpOrigin(origin)}/@${cleanUser}/${encodeURIComponent(cleanSlug)}`;
}

/** Resolve a WOD Wiki `/subscribe?url=...` link for any published feed URL. */
export function resolveSubscribeUrl(appOrigin: string, feedUrl: string): string {
  return `${normalizeHttpOrigin(appOrigin)}/subscribe?url=${encodeURIComponent(feedUrl)}`;
}

export function isAllowedFeedAssetSubpath(sub: string): boolean {
  if (!sub || sub.includes('..') || sub.startsWith('/')) return false;
  return (
    sub === 'index.html' ||
    sub === 'manifest.json' ||
    sub === 'README.md' ||
    sub === 'report.html' ||
    sub.startsWith('chunks/') ||
    sub.startsWith('indexes/') ||
    sub.startsWith('markdown/')
  );
}

export type ParsedCloudHandlePath =
  | { username: string; kind: 'feed'; assetPath: string }
  | { username: string; kind: 'notebook'; notebookSlug: string };

/**
 * Parse a cloud-hosted `/@<username>/...` pathname into either a static feed asset
 * route (`/@<username>/feed/*`) or a notebook landing route (`/@<username>/<slug>`).
 * Returns `null` for non-matching paths, traversal attempts, or invalid/reserved usernames.
 */
export function parseCloudHandlePath(pathname: string): ParsedCloudHandlePath | null {
  if (!pathname.startsWith('/@')) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const segments = decoded.slice(1).split('/');
  if (segments.some((seg) => seg === '..' || seg === '.')) return null;

  const rawHandle = segments[0] ?? '';
  if (!rawHandle.startsWith('@')) return null;
  const username = normalizeCloudUsername(rawHandle);
  if (!isValidCloudUsername(username)) return null;

  const rest = segments.slice(1);
  if (rest.length === 0 || (rest.length === 1 && rest[0] === '')) return null;

  if (rest[0] === 'feed') {
    const assetSub = rest.slice(1).join('/');
    if (assetSub === '' || assetSub === '/') {
      return { username, kind: 'feed', assetPath: 'index.html' };
    }
    if (!isAllowedFeedAssetSubpath(assetSub)) return null;
    return { username, kind: 'feed', assetPath: assetSub };
  }

  // `/@<username>/<notebook-slug>` (optional trailing slash)
  if (rest.length === 1 || (rest.length === 2 && rest[1] === '')) {
    const notebookSlug = rest[0] ?? '';
    if (!SAFE_NOTEBOOK_SLUG_REGEX.test(notebookSlug)) return null;
    return { username, kind: 'notebook', notebookSlug };
  }

  return null;
}

export interface ResolvePublishTargetsOptions {
  activeKind: PublishTargetKind;
  origin?: string;
  cloudOrigin?: string;
  cloudUsername?: string;
  hasApiBackend?: boolean;
  supportsZipExport?: boolean;
}

/**
 * Build the ordered list of all three publish targets, placing `activeKind` first
 * so the Playground Publish Feed drawer adapts cleanly to whichever hosting mode is active.
 */
export function resolvePublishTargets(options: ResolvePublishTargetsOptions): PublishTarget[] {
  const {
    activeKind,
    origin,
    cloudOrigin,
    cloudUsername,
    hasApiBackend = false,
    supportsZipExport = true,
  } = options;

  const safeOrigin = (() => {
    if (!origin) return undefined;
    try {
      return normalizeHttpOrigin(origin);
    } catch {
      return undefined;
    }
  })();

  const safeCloudOrigin = (() => {
    const candidate = cloudOrigin ?? origin;
    if (!candidate) return undefined;
    try {
      return normalizeHttpOrigin(candidate);
    } catch {
      return undefined;
    }
  })();

  const cleanUsername = cloudUsername ? normalizeCloudUsername(cloudUsername) : undefined;
  const validUsername = cleanUsername && isValidCloudUsername(cleanUsername) ? cleanUsername : undefined;

  const selfHostedFeedUrl = safeOrigin ? resolveSelfHostedFeedUrl(safeOrigin) : undefined;
  const cloudFeedUrl =
    safeCloudOrigin && validUsername ? resolveCloudFeedUrl(safeCloudOrigin, validUsername) : undefined;

  const targets: Record<PublishTargetKind, PublishTarget> = {
    'self-hosted': {
      kind: 'self-hosted',
      label: 'Self-Hosted Server',
      available: hasApiBackend,
      active: activeKind === 'self-hosted',
      ...(safeOrigin ? { origin: safeOrigin } : {}),
      ...(selfHostedFeedUrl ? { feedUrl: selfHostedFeedUrl } : {}),
      ...(safeOrigin && selfHostedFeedUrl
        ? { subscribeUrl: resolveSubscribeUrl(safeOrigin, selfHostedFeedUrl) }
        : {}),
      ...(!hasApiBackend
        ? {
            unavailableReason:
              'Running in browser-local mode. Start `wod server` or deploy the API server to publish directly to `/feed/`.',
          }
        : {}),
    },
    'github-zip': {
      kind: 'github-zip',
      label: 'GitHub Pages (.zip)',
      available: supportsZipExport,
      active: activeKind === 'github-zip',
      ...(safeOrigin ? { origin: safeOrigin } : {}),
      ...(!supportsZipExport
        ? { unavailableReason: 'Browser archive export is not available in this environment.' }
        : {}),
    },
    cloud: {
      kind: 'cloud',
      label: 'Cloud (@username)',
      available: hasApiBackend && Boolean(validUsername),
      active: activeKind === 'cloud',
      ...(safeCloudOrigin ? { origin: safeCloudOrigin } : {}),
      ...(validUsername ? { username: validUsername } : {}),
      ...(cloudFeedUrl ? { feedUrl: cloudFeedUrl } : {}),
      ...(safeCloudOrigin && cloudFeedUrl
        ? { subscribeUrl: resolveSubscribeUrl(safeCloudOrigin, cloudFeedUrl) }
        : {}),
      ...(!(hasApiBackend && validUsername)
        ? {
            unavailableReason: !hasApiBackend
              ? 'Connect to a WOD Wiki Cloud API deployment with your `@username` handle to publish directly to `/@username/feed/`.'
              : 'Configure a valid `@username` handle on your Cloud API server to enable `/@username/feed/` publishing.',
          }
        : {}),
    },
  };

  const order: PublishTargetKind[] = [
    activeKind,
    ...(['self-hosted', 'github-zip', 'cloud'] as const).filter((k) => k !== activeKind),
  ];
  return order.map((kind) => targets[kind]);
}
