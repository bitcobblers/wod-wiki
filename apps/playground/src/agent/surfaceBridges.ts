import { useSyncExternalStore } from 'react';
import type { EditorView } from '@codemirror/view';
import type { ScriptBlock } from '@/components/Editor/types';
import type { EntityPeekTarget } from '../../app/nav/navTypes';

export interface EditorInspectorSnapshot {
  drawerOpen: boolean;
  popoverOpen: boolean;
  mode: string;
  contextKind: 'workout' | 'query' | 'markdown';
  lineNum: number;
  selectedTokenId: string | null;
  tokens: Array<{ id: string; kind: string; raw: string; from: number; to: number }>;
  lintFixes: Array<{ id: string; raw: string; fixes: string[] }>;
}

export type PeekBridgeTarget = EntityPeekTarget;

export interface ActivePeekBridge {
  getTarget: () => PeekBridgeTarget | null;
  openPeek: (target: PeekBridgeTarget) => void;
  closePeek: () => void;
}

export interface ActiveEditorBridge {
  noteId?: string;
  readonly: boolean;
  sourceRevision?: number;
  getValue: () => string;
  getView: () => EditorView | null;
  getBlocks: () => ScriptBlock[];
  applyEdit: (nextDoc: string, commit?: boolean) => Promise<void>;
  undoEdit: () => boolean;
  startLiveWorkout: (blockId?: string, autoStart?: boolean) => Promise<{
    started: boolean;
    blockId?: string;
    error?: string;
  }>;
  getInspectorState?: () => EditorInspectorSnapshot;
  setInspectorDrawer?: (open: boolean) => void;
  openTokenInspector?: (options?: { mode?: string; tokenIndex?: number }) => void;
  closeTokenInspector?: () => void;
  peekEntity?: (target: PeekBridgeTarget) => void;
  closePeek?: () => void;
}

export interface ActiveStreamBridge {
  route: string;
  defaultQuery: string;
  query: string;
  /** Rejected/in-progress draft query when queryError is active (WW-248). */
  draftQuery?: string;
  /** Structured parse or runtime query error when the draft query failed (WW-248). */
  queryError?: string | null;
  loading: boolean;
  layout: string;
  availableLayouts: readonly string[];
  groupBy?: string;
  month?: string;
  /** Active `/notebook/:slug` detail metadata & capabilities (WW-128). */
  notebookDetail?: {
    slug: string;
    isPublic: boolean;
    canTogglePublic: boolean;
    canEdit: boolean;
    canDelete: boolean;
  };
  setQuery: (nextQuery: string) => void;
  setLayout: (layout: string) => void;
  setGroupBy: (groupBy?: string) => void;
  setMonth?: (month: string) => void;
}

export interface ActiveExplorerBridge {
  draft: string;
  submitted: string;
  weeks: 4 | 8 | 16 | 'all';
  loading: boolean;
  saveReady: boolean;
  setDraft: (wql: string) => void;
  submit: (wql?: string) => void;
  setWeeks: (weeks: 4 | 8 | 16 | 'all') => void;
  openSaveDialog: () => void;
  openQuerySettings: () => void;
}

export interface ActiveResultsBridge {
  resultId: string;
  activeTab: 'splits' | 'movement' | 'compare' | 'raw';
  mobileViewMode: 'grid' | 'cards';
  sourceDrawerOpen: boolean;
  addToDashboardOpen: boolean;
  setTab: (tab: 'splits' | 'movement' | 'compare' | 'raw') => void;
  setMobileViewMode: (mode: 'grid' | 'cards') => void;
  openSourceDrawer: (open?: boolean) => void;
  openAddToDashboard: () => void;
  closeModals: () => void;
}

let currentEditor: ActiveEditorBridge | null = null;
const editorListeners = new Set<() => void>();
let editorStateVersion = 0;
const editorStateListeners = new Set<() => void>();

export function notifyActiveEditorStateChanged(): void {
  editorStateVersion += 1;
  for (const l of editorStateListeners) l();
}

function subscribeActiveEditorVersion(listener: () => void): () => void {
  editorStateListeners.add(listener);
  return () => {
    editorStateListeners.delete(listener);
  };
}

function getActiveEditorVersion(): number {
  return editorStateVersion;
}

export function useActiveEditorVersion(): number {
  return useSyncExternalStore(subscribeActiveEditorVersion, getActiveEditorVersion, () => 0);
}

export function registerActiveEditorBridge(bridge: ActiveEditorBridge): () => void {
  currentEditor = bridge;
  editorStateVersion += 1;
  for (const l of editorListeners) l();
  for (const l of editorStateListeners) l();
  return () => {
    if (currentEditor === bridge) {
      currentEditor = null;
      editorStateVersion += 1;
      for (const l of editorListeners) l();
      for (const l of editorStateListeners) l();
    }
  };
}

export function getActiveEditorBridge(): ActiveEditorBridge | null {
  return currentEditor;
}

function subscribeActiveEditorBridge(listener: () => void): () => void {
  editorListeners.add(listener);
  return () => {
    editorListeners.delete(listener);
  };
}

export function useActiveEditorBridge(): ActiveEditorBridge | null {
  return useSyncExternalStore(subscribeActiveEditorBridge, getActiveEditorBridge, () => null);
}

let currentStream: ActiveStreamBridge | null = null;
const streamListeners = new Set<() => void>();

export function registerActiveStreamBridge(bridge: ActiveStreamBridge): () => void {
  currentStream = bridge;
  for (const l of streamListeners) l();
  return () => {
    if (currentStream === bridge) {
      currentStream = null;
      for (const l of streamListeners) l();
    }
  };
}

export function getActiveStreamBridge(): ActiveStreamBridge | null {
  return currentStream;
}

function subscribeActiveStreamBridge(listener: () => void): () => void {
  streamListeners.add(listener);
  return () => {
    streamListeners.delete(listener);
  };
}

export function useActiveStreamBridge(): ActiveStreamBridge | null {
  return useSyncExternalStore(subscribeActiveStreamBridge, getActiveStreamBridge, () => null);
}

let currentExplorer: ActiveExplorerBridge | null = null;
const explorerListeners = new Set<() => void>();

export function registerActiveExplorerBridge(bridge: ActiveExplorerBridge): () => void {
  currentExplorer = bridge;
  for (const l of explorerListeners) l();
  return () => {
    if (currentExplorer === bridge) {
      currentExplorer = null;
      for (const l of explorerListeners) l();
    }
  };
}

export function getActiveExplorerBridge(): ActiveExplorerBridge | null {
  return currentExplorer;
}

function subscribeActiveExplorerBridge(listener: () => void): () => void {
  explorerListeners.add(listener);
  return () => {
    explorerListeners.delete(listener);
  };
}

export function useActiveExplorerBridge(): ActiveExplorerBridge | null {
  return useSyncExternalStore(subscribeActiveExplorerBridge, getActiveExplorerBridge, () => null);
}

let currentResults: ActiveResultsBridge | null = null;
const resultsListeners = new Set<() => void>();

export function registerActiveResultsBridge(bridge: ActiveResultsBridge): () => void {
  currentResults = bridge;
  for (const l of resultsListeners) l();
  return () => {
    if (currentResults === bridge) {
      currentResults = null;
      for (const l of resultsListeners) l();
    }
  };
}

export function getActiveResultsBridge(): ActiveResultsBridge | null {
  return currentResults;
}

function subscribeActiveResultsBridge(listener: () => void): () => void {
  resultsListeners.add(listener);
  return () => {
    resultsListeners.delete(listener);
  };
}

export function useActiveResultsBridge(): ActiveResultsBridge | null {
  return useSyncExternalStore(subscribeActiveResultsBridge, getActiveResultsBridge, () => null);
}

const peekHostStack: ActivePeekBridge[] = [];
let renderedPeekTarget: PeekBridgeTarget | null = null;
let renderedPeekClose: (() => void) | null = null;
let cachedPeekBridge: ActivePeekBridge | null = null;
const peekListeners = new Set<() => void>();

function recomputePeekBridge(): void {
  const host = peekHostStack.length > 0 ? peekHostStack[peekHostStack.length - 1]! : null;
  if (!host && !renderedPeekTarget && !renderedPeekClose) {
    cachedPeekBridge = null;
  } else {
    const liveTarget = renderedPeekTarget;
    const liveClose = renderedPeekClose;
    cachedPeekBridge = {
      getTarget: () => (host ? host.getTarget() : liveTarget) ?? null,
      openPeek: (target: PeekBridgeTarget) => {
        if (host) {
          host.openPeek(target);
        } else {
          throw new Error('No Entity Peek host is registered to open new targets.');
        }
      },
      closePeek: () => {
        liveClose?.();
        host?.closePeek();
      },
    };
  }
  for (const l of peekListeners) l();
}

export function registerActivePeekBridge(bridge: ActivePeekBridge): () => void {
  peekHostStack.push(bridge);
  recomputePeekBridge();
  return () => {
    const idx = peekHostStack.lastIndexOf(bridge);
    if (idx !== -1) {
      peekHostStack.splice(idx, 1);
      recomputePeekBridge();
    }
  };
}

export function registerRenderedPeekState(
  target: PeekBridgeTarget | null,
  onClose: () => void,
): () => void {
  renderedPeekTarget = target;
  renderedPeekClose = target ? onClose : null;
  recomputePeekBridge();
  return () => {
    if (renderedPeekTarget === target) {
      renderedPeekTarget = null;
      renderedPeekClose = null;
      recomputePeekBridge();
    }
  };
}

export function getActivePeekBridge(): ActivePeekBridge | null {
  return cachedPeekBridge;
}

function subscribeActivePeekBridge(listener: () => void): () => void {
  peekListeners.add(listener);
  return () => {
    peekListeners.delete(listener);
  };
}

export function useActivePeekBridge(): ActivePeekBridge | null {
  return useSyncExternalStore(subscribeActivePeekBridge, getActivePeekBridge, () => null);
}

let busyCounter = 0;
const busyListeners = new Set<() => void>();

export function setSurfaceBusy(active: boolean): () => void {
  if (!active) return () => {};
  busyCounter += 1;
  for (const l of busyListeners) l();
  let released = false;
  return () => {
    if (!released) {
      released = true;
      busyCounter = Math.max(0, busyCounter - 1);
      for (const l of busyListeners) l();
    }
  };
}

export function getSurfaceBusy(): boolean {
  return busyCounter > 0;
}

function subscribeSurfaceBusy(listener: () => void): () => void {
  busyListeners.add(listener);
  return () => {
    busyListeners.delete(listener);
  };
}

export function useSurfaceBusy(): boolean {
  return useSyncExternalStore(subscribeSurfaceBusy, getSurfaceBusy, () => false);
}

let agentBridgeReady = false;
const agentBridgeReadyListeners = new Set<() => void>();

export function markAgentBridgeReady(): void {
  if (agentBridgeReady) return;
  agentBridgeReady = true;
  for (const l of agentBridgeReadyListeners) l();
}

function getAgentBridgeReady(): boolean {
  return agentBridgeReady;
}

function subscribeAgentBridgeReady(listener: () => void): () => void {
  agentBridgeReadyListeners.add(listener);
  return () => {
    agentBridgeReadyListeners.delete(listener);
  };
}

export function useAgentBridgeReady(): boolean {
  return useSyncExternalStore(subscribeAgentBridgeReady, getAgentBridgeReady, () => false);
}

export interface SettingsIntrospectionSnapshot {
  section: string;
  theme: string;
  fabAlignment: string;
  audioEnabled: boolean;
  debugMode: boolean;
  telemetryConsent: boolean;
  storageBackend: string;
  resetTarget: string | null;
  resetDialogOpen: boolean;
  webMcpToolCount: number;
  webMcpLogCount: number;
  recentTools: Array<{ name: string; scope: string; tier: number }>;
}

interface ActiveSettingsBridge {
  getSnapshot: () => SettingsIntrospectionSnapshot;
}

let currentSettings: ActiveSettingsBridge | null = null;
const settingsListeners = new Set<() => void>();

export function registerActiveSettingsBridge(bridge: ActiveSettingsBridge): () => void {
  currentSettings = bridge;
  for (const l of settingsListeners) l();
  return () => {
    if (currentSettings === bridge) {
      currentSettings = null;
      for (const l of settingsListeners) l();
    }
  };
}

export function getActiveSettingsBridge(): ActiveSettingsBridge | null {
  return currentSettings;
}

function subscribeActiveSettingsBridge(listener: () => void): () => void {
  settingsListeners.add(listener);
  return () => {
    settingsListeners.delete(listener);
  };
}

export function useActiveSettingsBridge(): ActiveSettingsBridge | null {
  return useSyncExternalStore(subscribeActiveSettingsBridge, getActiveSettingsBridge, () => null);
}
