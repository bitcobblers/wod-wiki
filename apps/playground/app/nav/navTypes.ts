export * from '@/nav/navTypes';

import type React from 'react';
import type {
  NavItem as BaseNavItem,
  NavState as BaseNavState,
  NavStateAction as BaseNavStateAction,
} from '@/nav/navTypes';

/** Visual section grouping for top-level L1 rail items (dividers render between groups). */
export type L1RailGroup = 'workspace' | 'analytics' | 'catalog' | 'learn' | 'host';

export interface NavItem extends BaseNavItem {
  /** Optional L1 rail section group; AppRail inserts a horizontal divider between adjacent groups. */
  railGroup?: L1RailGroup;
  /** When true, NavSidebar renders this item's children under a flat labeled section heading instead of a collapsible accordion. */
  staticGroup?: boolean;
  children?: NavItem[];
}

export type EntityPeekTarget =
  | { kind: 'effort'; slug: string; label?: string }
  | { kind: 'equipment'; slug: string; label?: string }
  | { kind: 'tag'; tagType?: string; label: string }
  | { kind: 'unrecognized'; term: string }
  | { kind: 'note'; noteId: string; title?: string; href?: string }
  | { kind: 'notebook'; slug: string; title?: string }
  | { kind: 'schedule'; scheduleId?: string; entry?: unknown }
  | { kind: 'day'; date: string }
  | { kind: 'session'; sessionId: string; title?: string }
  | { kind: 'guide'; slug: string; title?: string };

/** Grouping bucket for L3 Slot 3 ("Actions") rendered by SecondaryNav. */
export type L3ActionGroup = 'primary' | 'author' | 'organize' | 'share' | 'danger';

export interface NavState extends BaseNavState {
  inspectorDrawerOpen: boolean;
  peekTarget?: EntityPeekTarget | null;
}

export type NavStateAction =
  | BaseNavStateAction
  | { type: 'SET_INSPECTOR_DRAWER'; open: boolean }
  | { type: 'OPEN_PEEK'; target: EntityPeekTarget }
  | { type: 'CLOSE_PEEK' };

export type NavDispatch = React.Dispatch<NavStateAction>;
