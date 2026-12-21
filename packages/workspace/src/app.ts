import type { ComponentType, ReactElement, ReactNode } from 'react';
import type { ActorContext, PrincipalId } from '@bitcobblers/wod-wiki-core';
import type { IStorage } from '@bitcobblers/wod-wiki-storage';

/** Optional nested child link rendered inside the desktop L2 sidebar and mobile drill-down drawer. */
export interface HostNavChildItem {
  id: string;
  label: string;
  to: string;
  icon?: ComponentType<{ className?: string }>;
  /** Additional pathname prefixes that highlight this item as active. */
  matchPaths?: readonly string[];
}

/** Domain-neutral top-level navigation item injected into the WOD Wiki rail and mobile drawer. */
export interface HostNavItem {
  id: string;
  label: string;
  to: string;
  icon: ComponentType<{ className?: string }>;
  /** Visual rail group used to insert hairline dividers (defaults to `'host'`). */
  railGroup?: 'workspace' | 'analytics' | 'catalog' | 'learn' | 'host';
  /** Additional pathname prefixes that highlight this L1 item as active. */
  matchPaths?: readonly string[];
  /** Optional L2 child links shown in the sidebar when this zone is active. */
  children?: readonly HostNavChildItem[];
}

/** Domain-neutral custom route mounted inside WOD Wiki's BrowserRouter and SidebarLayout chrome. */
export interface HostRoute {
  path: string;
  element: ReactNode;
  /** Breadcrumb & document title shown in the shell header. */
  title?: string;
  /** Optional L1 navigation item id to mark active when this route matches. */
  navId?: string;
  /** `'sidebar'` (default) renders inside WOD Wiki's SidebarLayout; `'none'` renders bare. */
  shell?: 'sidebar' | 'none';
}

/**
 * Domain-neutral configuration for embedding the full WOD Wiki application inside
 * a downstream multi-user or custom host shell.
 */
export interface WodHostConfig {
  /** Custom `IStorage` backend (for example `ApiStorage` bound to an authenticated server). */
  storage?: IStorage;
  /** Authenticated principal context evaluated for ownership, writes, and shared-note UX. */
  actor?: ActorContext;
  /** Optional display name for the active actor (used for profile defaults when absent in storage). */
  actorDisplayName?: string;
  /** Optional resolver turning opaque `PrincipalId`s into human-readable labels. */
  resolvePrincipalLabel?: (principalId: PrincipalId) => string | undefined;
  /**
   * Skip browser-side core seed sync (`startFeedBootstrap`) and mark readiness immediately
   * ready. Enable when the backend server owns core corpus seeding.
   */
  skipClientSeedSync?: boolean;
  /** Redirect `/` to this route (e.g. `'/journal'`) instead of the public landing tour. */
  defaultHomeRoute?: string;
  /** Custom brand mark or header widget rendered in the top rail and mobile drawer. */
  brandSlot?: ReactNode;
  /** Accessible brand label and document title prefix (defaults to `'Wod.Wiki'`). */
  brandLabel?: string;
  /** Custom account / workspace switcher slot rendered in the rail footer and mobile drawer. */
  accountSlot?: ReactNode;
  /** Additional top-level navigation items appended to the L1 rail and mobile drawer. */
  extraNavItems?: readonly HostNavItem[];
  /** Additional routes mounted alongside WOD Wiki's built-in routes. */
  extraRoutes?: readonly HostRoute[];
  /** Optional router basename (defaults to `'/'`). */
  basename?: string;
  /** Hide public standalone promo links (such as donation links) when embedded. */
  hidePromoLinks?: boolean;
}

export type WodWikiAppProps = WodHostConfig;

/**
 * Full, mountable WOD Wiki application (CodeMirror 6 editor, JIT workout
 * runtime & wall clock, Journal/Notebook/Wiki streams, Entity Peek Drawer,
 * Command Palette, Dashboards, and Catalogs) wired to host-supplied storage,
 * actor context, navigation items, and extra routes.
 *
 * Runtime implementation is bundled into `@bitcobblers/wod-wiki-workspace/dist/app/index.js`
 * alongside its stylesheet `@bitcobblers/wod-wiki-workspace/app.css`.
 */
export declare function WodWikiApp(props: WodWikiAppProps): ReactElement;
export declare function WodHostProvider(props: { value?: WodHostConfig; children: ReactNode }): ReactElement;
export declare function useWodHost(): WodHostConfig;
