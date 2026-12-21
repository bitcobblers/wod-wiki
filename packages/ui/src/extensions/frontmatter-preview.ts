import { Decoration, EditorView, showPanel, WidgetType, keymap } from "@codemirror/view";
import type { DecorationSet, Panel, ViewUpdate } from "@codemirror/view";
import { StateField, StateEffect, EditorState, RangeSetBuilder, Facet, Prec } from "@codemirror/state";
import type { Extension, Transaction } from "@codemirror/state";
import { parseFrontmatterBody, type ParsedFrontmatter } from "@bitcobblers/wod-wiki-wql";
import { extractFrontmatterBlock, patchFrontmatterProperty } from "@bitcobblers/wod-wiki-core";
import { EFFORT_DISCIPLINES } from "@bitcobblers/wod-wiki-lang";
import { sectionField } from "./section-state";
import { SuggestionPanel } from "./frontmatter-suggestions";
import {
  createFrontmatterChipElement,
  isAliasProperty,
  isTagProperty,
  resolveFrontmatterChips,
  TAG_CATEGORY_SUMMARY_KEYS,
  type FrontmatterChipModel,
} from "./frontmatter-chips";

// ponytail: flat scalar and string-list properties with inline commit; add schema types / drag-to-reorder when multi-type nested schemas are required.
export interface FrontmatterCatalogEntry {
  slug: string;
  label: string;
  aliases: readonly string[];
}

export type FrontmatterSuggestionCatalog = {
  types: readonly string[];
  tags: readonly { label: string; type?: string }[];
  /** Effort catalog for reference lookups and chip suggestions (optional — providers without a registry omit it). */
  efforts?: readonly FrontmatterCatalogEntry[];
  /** Equipment catalog for reference lookups and chip suggestions. */
  equipment?: readonly FrontmatterCatalogEntry[];
};

export const frontmatterSuggestions = Facet.define<
  () => Promise<FrontmatterSuggestionCatalog>,
  (() => Promise<FrontmatterSuggestionCatalog>) | null
>({ combine: (providers) => providers[0] ?? null });

// ── Shared reference resolver seam ───────────────────────────────────
// Structural mirror of lang's ReferenceIndex plus the app-owned href
// builders; the app supplies the real shared resolver via
// `frontmatterReferenceIndex` so the widget never re-resolves or
// hard-codes routes.

export interface FrontmatterReferenceRef {
  kind: 'effort' | 'equipment' | 'tag';
  slug: string;
  label: string;
}

export interface FrontmatterRefDiagnostic {
  reason: string;
  message: string;
  token?: string;
  candidates?: readonly string[];
}

export interface FrontmatterReferenceResolution {
  matched: string;
  effortRef: FrontmatterReferenceRef | null;
  equipment: readonly FrontmatterReferenceRef[];
  diagnostics: readonly FrontmatterRefDiagnostic[];
}

export interface FrontmatterReferenceProvider {
  resolve(
    label: string,
    defaults?: { effort?: string; equipment?: readonly string[] },
  ): FrontmatterReferenceResolution;
  resolveEffort(slugOrAlias: string): { slug: string; label: string } | null;
  resolveEquipment(slugOrAlias: string): { slug: string; label: string } | null;
  /** Exact catalogue tag lookup (optional — providers without a tag index omit it). */
  resolveTag?(slugOrLabel: string, tagType?: string): { slug: string; type?: string } | null;
  /** Route href for an existing effort/equipment/tag page (app-owned). */
  openHref(kind: FrontmatterReferenceRef['kind'], slug: string, tagType?: string): string;
  /** Route href for the create page of a kind (app-owned). */
  createHref(kind: FrontmatterReferenceRef['kind']): string;
}

export const frontmatterReferenceIndex = Facet.define<
  () => FrontmatterReferenceProvider | null,
  (() => FrontmatterReferenceProvider | null) | null
>({ combine: (providers) => providers[0] ?? null });

/**
 * Sent when the reference catalog behind `frontmatterReferenceIndex`
 * changes (seed import, registry refresh). Forces the frontmatter preview
 * to rebuild so chips/diagnostics reflect the new catalog without waiting
 * for an unrelated doc/selection change.
 */
export const referenceIndexReload = StateEffect.define();

/** Kind of definition document the frontmatter declares, if any. */
type DefinitionKind = 'effort' | 'equipment' | null;

export const frontmatterVisibility = Facet.define<boolean, boolean>({
  combine: (values) => values[0] ?? true,
});

export const frontmatterDebugMode = Facet.define<boolean, boolean>({
  combine: (values) => values[0] ?? false,
});

/** Internal system properties hidden from the Properties UI unless debug mode is enabled (always visible in Edit YAML). */
export const INTERNAL_FRONTMATTER_KEYS: ReadonlySet<string> = new Set([
  "type",
  "id",
  "registrysource",
  "registry-source",
]);

export function isInternalFrontmatterKey(key: string): boolean {
  return INTERNAL_FRONTMATTER_KEYS.has(key.trim().toLowerCase());
}
export const setFrontmatterDetailed = StateEffect.define<boolean>();
export const frontmatterDetailed = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) {
      if (effect.is(setFrontmatterDetailed)) return effect.value;
    }
    return value;
  },
});

export const setFrontmatterSource = StateEffect.define<boolean>();
export const frontmatterSource = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    let source = value;
    for (const effect of tr.effects) {
      if (effect.is(setFrontmatterSource)) source = effect.value;
    }
    if (source && tr.selection) {
      const section = tr.state.field(sectionField).sections.find((item) => item.type === "frontmatter");
      if (!section || !tr.state.selection.ranges.some((range) => range.from <= section.to && range.to >= section.from)) {
        source = false;
      }
    }
    return source;
  },
});

const pendingFocus = new WeakMap<EditorView, { kind: "key" | "value" | "tag"; key: string }>();
const persistedDetailed = new WeakMap<HTMLElement, boolean>();

export function resolveFrontmatterBodyAnchor(state: EditorState): { pos: number; needsAppend: boolean } {
  const { sections } = state.field(sectionField);
  const fm = sections.find((s) => s.type === "frontmatter");
  if (!fm) {
    return { pos: state.doc.length, needsAppend: false };
  }
  if (fm.to >= state.doc.length) {
    return { pos: fm.to + 2, needsAppend: true };
  }
  const fmEndLine = state.doc.lineAt(fm.to);
  const nextLineNum = fmEndLine.number + 1;
  if (nextLineNum <= state.doc.lines) {
    const nextLine = state.doc.line(nextLineNum);
    // Preserve the blank separator line after `---` by landing on the first body line below it.
    if (nextLine.text.trim() === "" && nextLineNum + 1 <= state.doc.lines) {
      return { pos: state.doc.line(nextLineNum + 1).from, needsAppend: false };
    }
    return { pos: nextLine.from, needsAppend: false };
  }
  return { pos: state.doc.length, needsAppend: false };
}

function exitToEditorBody(view: EditorView): void {
  const { sections } = view.state.field(sectionField);
  const fm = sections.find((s) => s.type === "frontmatter");
  const anchor = resolveFrontmatterBodyAnchor(view.state);
  if (fm && anchor.needsAppend && !view.state.readOnly) {
    view.dispatch({
      changes: { from: fm.to, insert: "\n\n" },
      selection: { anchor: anchor.pos },
      scrollIntoView: true,
    });
  } else {
    view.dispatch({
      selection: { anchor: Math.min(view.state.doc.length, anchor.pos) },
      scrollIntoView: true,
    });
  }
  view.focus();
}

function triggerAddOrEditProperty(view: EditorView, root?: HTMLElement, _sectionId?: string): void {
  persistedDetailed.set(view.dom, true);
  if (!view.state.field(frontmatterDetailed)) {
    view.dispatch({ effects: setFrontmatterDetailed.of(true) });
  }

  const activeRoot = root ?? view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview");
  const existingDraftKey = activeRoot?.querySelector<HTMLInputElement>(
    '[data-frontmatter-property-draft] input[data-frontmatter-field="key"]',
  );
  if (existingDraftKey) {
    existingDraftKey.focus();
    existingDraftKey.select?.();
    return;
  }

  const addBtn = activeRoot?.querySelector<HTMLButtonElement>('button[aria-label="Add property"]');
  if (addBtn) {
    addBtn.click();
  }
}
const widgetCleanup = new WeakMap<HTMLElement, (() => void)[]>();
const pendingFrontmatterCommit = new WeakMap<HTMLInputElement, () => void>();
let helperId = 0;

function registerFrontmatterCommit(input: HTMLInputElement, commit: () => void): void {
  pendingFrontmatterCommit.set(input, commit);
}

function attachExternalCommitFlush(root: HTMLElement): void {
  const onPointerDown = (e: PointerEvent) => {
    const active = document.activeElement;
    if (!(active instanceof HTMLInputElement) || !root.contains(active)) return;
    const target = e.target as Element | null;
    if (target && (root.contains(target) || target.closest('[role="listbox"]'))) return;
    const commit = pendingFrontmatterCommit.get(active);
    if (commit) commit();
  };
  document.addEventListener("pointerdown", onPointerDown, true);
  widgetCleanup.get(root)?.push(() => document.removeEventListener("pointerdown", onPointerDown, true));
}

/**
 * Screen-reader helper text for a property field. A placeholder is a hint,
 * not a label — the interaction rules live in an `aria-describedby` node so
 * they are read out with the field.
 */
function appendFieldHelper(parent: HTMLElement, text: string): HTMLElement {
  const helper = document.createElement("span");
  helper.id = `frontmatter-hint-${++helperId}`;
  helper.className = "sr-only";
  helper.textContent = text;
  parent.appendChild(helper);
  return helper;
}

/** Persistent Key/Value column labels — the property rows are a table. */
function createColumnHeader(): HTMLElement {
  const header = document.createElement("div");
  header.dataset.frontmatterHeader = "true";
  header.className =
    "flex items-center border-b border-border text-[11px] font-semibold uppercase tracking-wide text-muted-foreground";
  const key = document.createElement("div");
  key.dataset.frontmatterColumn = "key";
  key.className =
    "px-3 py-1.5 w-36 shrink-0 border-r border-border max-[479px]:w-auto max-[479px]:border-r-0 max-[479px]:border-b";
  key.textContent = "Key";
  const value = document.createElement("div");
  value.dataset.frontmatterColumn = "value";
  value.className = "px-3 py-1.5 flex-1 min-w-0";
  value.textContent = "Value";
  const actions = document.createElement("div");
  actions.className = "w-9 shrink-0";
  header.append(key, value, actions);
  return header;
}

/** Keep the Key/Value labels in place once the table has rows to label. */
function ensureColumnHeader(box: HTMLElement, before: HTMLElement): void {
  if (box.querySelector("[data-frontmatter-column]")) return;
  box.insertBefore(createColumnHeader(), before);
}

function attachSuggestions(
  input: HTMLInputElement,
  view: EditorView,
  root: HTMLElement,
  kind: "key" | "value",
  key: string,
  excluded: readonly string[],
  commit: (fromSuggestion?: boolean) => void,
  valueKind: "tags" | "effort" | "equipment" = "tags",
): void {
  const provider = view.state.facet(frontmatterSuggestions);
  if (!provider || !input.parentElement) return;
  const panel = new SuggestionPanel(input, {
    label: kind === "key" ? "Suggested properties" : suggestionListLabel(valueKind),
    onPick: () => commit(true),
    // The popup floats over the properties panel; it must never cover the
    // metadata actions below it.
    avoid: () => root.querySelector<HTMLElement>("[data-frontmatter-actions]"),
  });
  let generation = 0;
  const close = () => {
    generation++;
    panel.close();
  };
  // Focus and Ctrl+Space open the full candidate list; typing filters it.
  const refresh = async (showAll = false) => {
    close();
    const request = ++generation;
    const query = showAll ? "" : input.value.trim().toLowerCase();
    try {
      const catalog = await provider();
      if (request !== generation || !input.isConnected || document.activeElement !== input) return;
      let candidates: Array<{ value: string; label: string; haystack: string }>;
      if (kind === "key") {
        candidates = catalog.types.map((name) => ({ value: name, label: name, haystack: name }));
      } else if (valueKind === "effort" || valueKind === "equipment") {
        const entries = valueKind === "effort" ? (catalog.efforts ?? []) : (catalog.equipment ?? []);
        // Canonical value is the slug; the authored token keeps working because
        // aliases are searchable but never written.
        candidates = entries.map((entry) => ({
          value: entry.slug,
          label: entry.label.toLowerCase() === entry.slug.toLowerCase() ? entry.label : `${entry.label} (${entry.slug})`,
          haystack: [entry.label, entry.slug, ...entry.aliases].join(" ").toLowerCase(),
        }));
      } else {
        const normKey = key.trim().toLowerCase();
        const fromTags = catalog.tags
          .filter((tag) => isTagProperty(key) || tag.type?.toLowerCase() === normKey)
          .map((tag) => ({ value: tag.label, label: tag.label, haystack: tag.label.toLowerCase() }));
        if (fromTags.length > 0) {
          candidates = fromTags;
        } else if (normKey === "discipline") {
          candidates = EFFORT_DISCIPLINES.map((d) => ({ value: d, label: d, haystack: d.toLowerCase() }));
        } else if (normKey === "intensitytier" || normKey === "intensity") {
          candidates = ["low", "moderate", "high"].map((t) => ({ value: t, label: t, haystack: t }));
        } else {
          candidates = [];
        }
      }
      const selected = new Set(excluded.map((label) => label.toLowerCase()));
      const seenValues = new Set<string>();
      const choices = candidates
        .filter((candidate) => {
          const lower = candidate.value.toLowerCase();
          if (selected.has(lower) || seenValues.has(lower)) return false;
          if (query !== "" && !candidate.haystack.includes(query)) return false;
          seenValues.add(lower);
          return true;
        })
        .map((candidate) => ({ value: candidate.value, label: candidate.label }));
      panel.setChoices(choices);
      if (choices.length > 0) panel.open();
    } catch {
      if (request === generation) close();
    }
  };
  input.addEventListener("focus", () => void refresh(true));
  input.addEventListener("input", () => void refresh(false));
  input.addEventListener("blur", close);
  input.addEventListener("keydown", (event) => {
    if (event.ctrlKey && (event.code === "Space" || event.key === " ")) {
      event.preventDefault();
      void refresh(true);
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      if (panel.choices.length === 0) return;
      event.preventDefault();
      panel.moveActive(event.key === "ArrowDown" ? 1 : -1);
    } else if (event.key === "Enter" || event.key === "Tab") {
      if (panel.activeIndex < 0) return;
      event.preventDefault();
      panel.pickActive();
    }
  });
  widgetCleanup.get(root)?.push(() => panel.destroy());
}

/** Accessible name of the suggestion popup for a value field. */
function suggestionListLabel(valueKind: "tags" | "effort" | "equipment"): string {
  if (valueKind === "effort") return "Suggested efforts";
  if (valueKind === "equipment") return "Suggested equipment";
  return "Suggested tags";
}

function parseTagList(val: unknown): string[] {
  if (Array.isArray(val)) {
    return val.map(String).map((s) => s.trim()).filter(Boolean);
  }
  if (typeof val === "string" && val.trim()) {
    const s = val.trim();
    if (s.startsWith("[") && s.endsWith("]")) {
      return s
        .slice(1, -1)
        .split(",")
        .map((t) => t.trim().replace(/^['"]|['"]$/g, ""))
        .filter(Boolean);
    }
    return [s.replace(/^['"]|['"]$/g, "")];
  }
  return [];
}

/** Patch ONE property via the shared core helper: one change = one undo, and
 *  everything outside the target property survives. Never reserialize the
 *  flat map — that drops nested YAML. */
function patchPropertyInView(
  view: EditorView,
  _sectionId: string,
  path: readonly string[],
  value: string | number | readonly string[] | null,
  expandDetailed = false,
): void {
  if (view.state.readOnly) return;
  const wholeDoc = view.state.doc.toString();
  const next = patchFrontmatterProperty(wholeDoc, path, value);
  if (next === wholeDoc) {
    if (expandDetailed) view.dispatch({ effects: setFrontmatterDetailed.of(true) });
    return;
  }
  const currentAnchor = view.state.selection.main.anchor;
  const fmEnd = extractFrontmatterBlock(next)?.bodyFrom ?? 0;
  const safeAnchor = currentAnchor <= fmEnd ? fmEnd : Math.min(currentAnchor, next.length);
  view.dispatch({
    changes: { from: 0, to: wholeDoc.length, insert: next },
    selection: { anchor: safeAnchor },
    ...(expandDetailed ? { effects: setFrontmatterDetailed.of(true) } : {}),
  });
}

/** Key rename = write the new key, drop the old one — one dispatch, one undo. */
function renamePropertyInView(
  view: EditorView,
  _sectionId: string,
  fromKey: string,
  toKey: string,
  value: string | number | readonly string[],
): void {
  if (view.state.readOnly) return;
  const wholeDoc = view.state.doc.toString();
  const next = patchFrontmatterProperty(
    patchFrontmatterProperty(wholeDoc, [toKey], value),
    [fromKey],
    null,
  );
  if (next === wholeDoc) return;
  const currentAnchor = view.state.selection.main.anchor;
  const fmEnd = extractFrontmatterBlock(next)?.bodyFrom ?? 0;
  const safeAnchor = currentAnchor <= fmEnd ? fmEnd : Math.min(currentAnchor, next.length);
  view.dispatch({
    changes: { from: 0, to: wholeDoc.length, insert: next },
    selection: { anchor: safeAnchor },
  });
}

function detectDefinitionKind(meta: ParsedFrontmatter['meta']): DefinitionKind {
  const type = typeof meta.type === "string" ? meta.type.trim().toLowerCase() : "";
  if (type === "effort") return "effort";
  if (type === "equipment") return "equipment";
  // Legacy effort envelope: bundled/user effort docs carry registrySource or
  // a nested baseAttributes block without a type key.
  if (meta.registrySource !== undefined || meta.baseAttributes !== undefined) return "effort";
  return null;
}

/** Suggestion candidate kind for a property's value editor. */
function referenceValueKind(key: string, docKind: DefinitionKind): "tags" | "effort" | "equipment" {
  const normalized = key.trim().toLowerCase();
  if (normalized === "metrics.effort" || normalized === "effort") return "effort";
  if (normalized === "metrics.equipment" || normalized === "equipment") return "equipment";
  if (normalized === "aliases" && docKind === "equipment") return "equipment";
  if (normalized === "aliases" && docKind === "effort") return "effort";
  return "tags";
}

/** True when the property's values are durable effort/equipment references. */
function isReferenceKey(key: string, docKind: DefinitionKind): boolean {
  const normalized = key.trim().toLowerCase();
  if (normalized === "metrics.effort" || normalized === "metrics.equipment") return true;
  return normalized === "equipment" && docKind === "effort";
}

/** Numeric note-default metric keys authored as flat `metrics.*` properties ride the generic scalar editor. */

// Imperative, unpersisted tag-entry row for when no tags property exists yet.
// Only a committed value patches the document; blur/Escape without a value discards it.
function createTagDraftRow(
  view: EditorView,
  root: HTMLElement,
  key: string,
  onCommit: (value: string) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className =
    "flex items-center min-h-[34px] border-b border-dashed border-border last:border-b-0 group hover:bg-muted/10 transition-colors max-[479px]:flex-col max-[479px]:items-stretch";
  row.setAttribute("data-frontmatter-tag-draft", "true");
  row.dataset.frontmatterRow = key;

  const keyCol = document.createElement("div");
  keyCol.className =
    "flex items-center gap-2 px-3 py-1.5 w-36 shrink-0 border-r border-dashed border-border text-muted-foreground max-[479px]:w-auto max-[479px]:border-r-0 max-[479px]:border-b";
  keyCol.appendChild(createTagIcon());
  const keyLabel = document.createElement("span");
  keyLabel.className = "truncate font-medium text-foreground/90";
  keyLabel.textContent = key;
  keyCol.appendChild(keyLabel);
  row.appendChild(keyCol);

  const valCol = document.createElement("div");
  valCol.className = "flex items-center flex-wrap gap-1.5 px-3 py-1.5 flex-1 min-w-0";
  const input = document.createElement("input");
  input.className =
    "flex-none w-44 max-w-full rounded-md border border-field-border bg-background/60 px-2 py-1 text-xs text-foreground outline-none placeholder:text-field-placeholder focus:border-ring focus:ring-1 focus:ring-ring";
  input.placeholder = "Add tag…";
  input.setAttribute("aria-label", `Value for ${key}`);
  input.dataset.frontmatterField = "value";
  input.dataset.frontmatterProperty = key;
  input.setAttribute(
    "aria-describedby",
    appendFieldHelper(valCol, "Press Enter to add the value.").id,
  );
  valCol.appendChild(input);
  row.appendChild(valCol);

  let settled = false;
  const settle = (commit: boolean) => {
    if (settled) return;
    settled = true;
    if (commit) {
      const val = input.value.trim().replace(/^,|,$/g, "");
      if (val) onCommit(val);
    }
    row.remove();
    view.requestMeasure();
  };
  const commit = () => settle(true);
  const discard = () => settle(false);

  attachSuggestions(input, view, root, "value", key, [], commit);
  registerFrontmatterCommit(input, () => {
    if (input.isConnected && input.value.trim()) commit();
  });
  input.addEventListener("keydown", (e) => {
// noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
    if (e.isComposing || e.keyCode === 229) return;
    // Escape discards the draft even when attachSuggestions already closed the
    // listbox and prevented default on the same event.
    if (e.key === "Escape") {
      e.preventDefault();
      discard();
      return;
    }
    if (e.defaultPrevented) return;
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      commit();
    }
  });
  input.addEventListener("blur", () => queueMicrotask(() => {
    if (!input.isConnected) return;
    if (input.value.trim()) commit();
    else discard();
  }));

  return row;
}

/** True when `key:` has no inline value and an indented block follows. */
function ownsNestedBlock(body: string, key: string): boolean {
  const lines = body.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (!new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}:\\s*$`).test(lines[i])) continue;
    return i + 1 < lines.length && /^\s+\S/.test(lines[i + 1]);
  }
  return false;
}

/**
 * Diagnostics strip for a note-default `metrics.effort` value. Unknown or
 * ambiguous references stay visible; actions select an existing canonical
 * slug or open the create page — the authored value is never silently
 * rewritten.
 */
function renderEffortValueDiagnostics(
  provider: FrontmatterReferenceProvider,
  token: string,
  onPick: (slug: string) => void,
): HTMLElement | null {
  const trimmed = token.trim();
  if (!trimmed || provider.resolveEffort(trimmed)) return null;
  const diagnostics = provider.resolve(trimmed).diagnostics;
  const box = document.createElement("div");
  box.setAttribute("data-testid", "editor-ref-unknown");
  box.className = "w-full basis-full flex flex-wrap items-center gap-2 text-[10px] text-destructive";
  const message = document.createElement("span");
  message.textContent = diagnostics[0]?.message || `Unknown effort: ${trimmed}`;
  box.appendChild(message);
  for (const candidate of diagnostics[0]?.candidates ?? []) {
    const pickBtn = document.createElement("button");
    pickBtn.type = "button";
    pickBtn.textContent = `Use ${candidate}`;
    pickBtn.className = "underline hover:text-foreground cursor-pointer";
    pickBtn.addEventListener("click", (e) => {
      e.preventDefault();
      onPick(candidate);
    });
    box.appendChild(pickBtn);
  }
  const createLink = document.createElement("a");
  createLink.href = provider.createHref("effort");
  createLink.textContent = "Create page";
  createLink.className = "underline hover:text-foreground";
  box.appendChild(createLink);
  return box;
}

const METRIC_DRAFT_KINDS: Record<string, { label: string; path: string; kind: "effort" | "equipment" | "number" | "custom" }> = {
  effort: { label: "Effort", path: "metrics.effort", kind: "effort" },
  equipment: { label: "Equipment", path: "metrics.equipment", kind: "equipment" },
  rpe: { label: "RPE", path: "metrics.rpe", kind: "number" },
  custom: { label: "Custom / Equation", path: "metrics.", kind: "custom" },
};

/**
 * Unpersisted note-default metric entry row. Only a committed value patches
 * the document (one change = one undo step); blur/Escape discards.
 */
function createMetricDraftRow(
  view: EditorView,
  root: HTMLElement,
  referenceProvider: FrontmatterReferenceProvider | null,
  commit: (path: readonly string[], value: string | number | readonly string[]) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className =
    "flex items-center min-h-[34px] border-b border-dashed border-border last:border-b-0 group hover:bg-muted/10 transition-colors max-[479px]:flex-col max-[479px]:items-stretch";
  row.setAttribute("data-frontmatter-metric-draft", "true");
  row.dataset.frontmatterRow = "metric";

  const select = document.createElement("select");
  select.setAttribute("aria-label", "Metric kind");
  select.className =
    "mx-3 my-1.5 h-7 w-28 shrink-0 rounded-md border border-input bg-background px-1.5 text-[11px] text-muted-foreground outline-none";
  for (const [value, spec] of Object.entries(METRIC_DRAFT_KINDS)) {
    const option = document.createElement("option");
    option.value = value;
    option.textContent = spec.label;
    select.appendChild(option);
  }
  row.appendChild(select);

  const valCol = document.createElement("div");
  valCol.className = "flex items-center flex-wrap gap-1.5 px-3 py-1.5 flex-1 min-w-0";

  let customKeyInput: HTMLInputElement | null = null;
  const input = document.createElement("input");
  input.className =
    "flex-none w-44 max-w-full rounded-md border border-field-border bg-background/60 px-2 py-1 text-xs text-foreground outline-none placeholder:text-field-placeholder focus:border-ring focus:ring-1 focus:ring-ring";
  input.placeholder = "Value…";
  input.setAttribute("aria-label", "Metric value");
  input.dataset.frontmatterField = "value";
  input.setAttribute(
    "aria-describedby",
    appendFieldHelper(valCol, "Press Enter to apply the metric value.").id,
  );
  valCol.appendChild(input);
  row.appendChild(valCol);

  let settled = false;
  const settle = (doCommit: boolean) => {
    if (settled) return;
    settled = true;
    const spec = METRIC_DRAFT_KINDS[select.value];
    const raw = input.value.trim();
    if (doCommit && spec && raw) {
      if (spec.kind === "equipment") commit([spec.path], [raw]);
      else if (spec.kind === "number") {
        const num = Number(raw);
        if (!Number.isNaN(num)) commit([spec.path], num);
      } else if (spec.kind === "custom") {
        const keyName = (customKeyInput?.value.trim() || "custom").replace(/^metrics\./i, "");
        const num = Number(raw);
        commit([`metrics.${keyName}`], !Number.isNaN(num) && raw !== "" ? num : raw);
      } else commit([spec.path], raw);
    }
    row.remove();
    view.requestMeasure();
  };

  const attachFor = () => {
    const spec = METRIC_DRAFT_KINDS[select.value];
    if (spec?.kind === "custom") {
      if (!customKeyInput) {
        customKeyInput = document.createElement("input");
        customKeyInput.className =
          "flex-none w-32 max-w-full rounded-md border border-field-border bg-background/60 px-2 py-1 text-xs text-foreground outline-none placeholder:text-field-placeholder focus:border-ring focus:ring-1 focus:ring-ring";
        customKeyInput.placeholder = "Metric key…";
        customKeyInput.setAttribute("aria-label", "Metric key");
        customKeyInput.dataset.frontmatterField = "key";
        customKeyInput.addEventListener("keydown", (e) => {
      // noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
          if (e.isComposing || e.keyCode === 229) return;
          if (e.key === "Escape") {
            e.preventDefault();
            settle(false);
          } else if (e.key === "Enter") {
            e.preventDefault();
            if (input.value.trim()) settle(true);
            else input.focus();
          }
        });
        valCol.insertBefore(customKeyInput, input);
      }
      input.placeholder = "Value or equation…";
    } else if (customKeyInput) {
      customKeyInput.remove();
      customKeyInput = null;
      input.placeholder = "Value…";
    }
    if (spec && (spec.kind === "effort" || spec.kind === "equipment") && referenceProvider) {
      attachSuggestions(input, view, root, "value", spec.path, [], () => settle(true), spec.kind);
    }
  };
  attachFor();
  select.addEventListener("change", attachFor);
  input.addEventListener("keydown", (e) => {
// noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
    if (e.isComposing || e.keyCode === 229) return;
    if (e.defaultPrevented && e.key !== "Escape") return;
    if (e.key === "Escape") {
      e.preventDefault();
      settle(false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      settle(true);
    }
  });
  input.addEventListener("blur", () => queueMicrotask(() => {
    if (!input.isConnected) return;
    if (row.contains(document.activeElement)) return;
    settle(input.value.trim().length > 0);
  }));
  select.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      settle(false);
    }
  });

  return row;
}

/**
 * Unpersisted summary-equation draft row (`summaries.<key>: <equation>`).
 * Commits one property on Enter or blur; Escape or empty blur discards.
 */
function createSummaryDraftRow(
  view: EditorView,
  commit: (path: readonly string[], value: string) => void,
): HTMLElement {
  const row = document.createElement("div");
  row.className =
    "flex items-center min-h-[34px] border-b border-dashed border-border last:border-b-0 group hover:bg-muted/10 transition-colors max-[479px]:flex-col max-[479px]:items-stretch";
  row.setAttribute("data-frontmatter-summary-draft", "true");
  row.dataset.frontmatterRow = "summary";

  const keyCol = document.createElement("div");
  keyCol.className =
    "flex items-center gap-2 px-3 py-1.5 w-36 shrink-0 border-r border-dashed border-border text-muted-foreground max-[479px]:w-auto max-[479px]:border-r-0 max-[479px]:border-b";
  keyCol.appendChild(createListIcon());
  const keyInput = document.createElement("input");
  keyInput.className =
    "w-full rounded-md border border-field-border bg-background/60 px-2 py-1 text-xs text-foreground outline-none placeholder:text-field-placeholder focus:border-ring focus:ring-1 focus:ring-ring";
  keyInput.placeholder = "Summary key…";
  keyInput.setAttribute("aria-label", "Summary key");
  keyInput.dataset.frontmatterField = "key";
  keyInput.setAttribute(
    "aria-describedby",
    appendFieldHelper(keyCol, "Summary metric name. Press Enter to move to the equation.").id,
  );
  keyCol.appendChild(keyInput);
  row.appendChild(keyCol);

  const valCol = document.createElement("div");
  valCol.className = "flex items-center flex-wrap gap-1.5 px-3 py-1.5 flex-1 min-w-0";
  const valInput = document.createElement("input");
  valInput.className =
    "flex-1 min-w-[160px] rounded-md border border-field-border bg-background/60 px-2 py-1 text-xs text-foreground outline-none placeholder:text-field-placeholder focus:border-ring focus:ring-1 focus:ring-ring";
  valInput.placeholder = "Equation (e.g. sum(work))…";
  valInput.setAttribute("aria-label", "Summary equation");
  valInput.dataset.frontmatterField = "value";
  valInput.setAttribute(
    "aria-describedby",
    appendFieldHelper(valCol, "Summary equation. Press Enter to apply.").id,
  );
  valCol.appendChild(valInput);
  row.appendChild(valCol);

  let settled = false;
  const settle = (doCommit: boolean) => {
    if (settled) return;
    settled = true;
    const keyTrim = keyInput.value.trim();
    const rawKey = (keyTrim || "summary").replace(/^summaries\./i, "");
    const rawExpr = valInput.value.trim();
    if (doCommit && (rawExpr || keyTrim)) {
      commit([`summaries.${rawKey}`], rawExpr);
    }
    row.remove();
    view.requestMeasure();
  };

  keyInput.addEventListener("keydown", (e) => {
// noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      settle(false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (valInput.value.trim()) settle(true);
      else valInput.focus();
    }
  });
  valInput.addEventListener("keydown", (e) => {
// noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      settle(false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      settle(true);
    }
  });
  const onBlur = () => queueMicrotask(() => {
    if (!row.isConnected) return;
    if (row.contains(document.activeElement)) return;
    settle(keyInput.value.trim().length > 0 || valInput.value.trim().length > 0);
  });
  keyInput.addEventListener("blur", onBlur);
  valInput.addEventListener("blur", onBlur);

  return row;
}

const VALID_DRAFT_KEY_RE = /^[A-Za-z][\w.-]*$/;

/**
 * Unpersisted generic property draft row (`<key>: <value>`).
 * Never mutates the CM6 document until a valid non-empty key is committed;
 * Escape or empty blur discards cleanly with zero transactions.
 */
function createPropertyDraftRow(
  view: EditorView,
  root: HTMLElement,
  existingKeys: readonly string[],
  onCommit: (key: string, value: string | number, focusKind?: "value") => void,
  onDiscard?: () => void,
): HTMLElement {
  const existingKeysSet = new Set(existingKeys);
  const row = document.createElement("div");
  row.className =
    "flex items-center min-h-[34px] border-b border-dashed border-border last:border-b-0 group hover:bg-muted/10 transition-colors max-[479px]:flex-col max-[479px]:items-stretch";
  row.setAttribute("data-frontmatter-property-draft", "true");
  row.dataset.frontmatterRow = "property";

  const keyCol = document.createElement("div");
  keyCol.className =
    "flex items-center gap-2 px-3 py-1.5 w-36 shrink-0 border-r border-dashed border-border text-muted-foreground max-[479px]:w-auto max-[479px]:border-r-0 max-[479px]:border-b";
  keyCol.appendChild(createListIcon());
  const keyInput = document.createElement("input");
  keyInput.className =
    "w-full bg-transparent text-xs text-foreground/90 font-medium outline-none truncate hover:bg-muted/30 focus:bg-background focus:ring-1 focus:ring-ring rounded px-1 -mx-1 placeholder:text-field-placeholder";
  keyInput.value = "";
  keyInput.placeholder = "Property name…";
  keyInput.spellcheck = false;
  keyInput.setAttribute("aria-label", "New property key");
  keyInput.dataset.frontmatterField = "key";
  keyInput.setAttribute(
    "aria-describedby",
    appendFieldHelper(
      keyCol,
      "Property name. Press Enter to apply, Escape to cancel. Arrow keys browse suggested property names.",
    ).id,
  );
  keyCol.appendChild(keyInput);
  row.appendChild(keyCol);

  const valCol = document.createElement("div");
  valCol.className = "flex items-center flex-wrap gap-1.5 px-3 py-1.5 flex-1 min-w-0";
  const valInput = document.createElement("input");
  valInput.className =
    "w-full bg-transparent px-1.5 py-0.5 -mx-1.5 text-xs text-foreground outline-none placeholder:text-field-placeholder hover:bg-muted/30 focus:bg-background focus:ring-1 focus:ring-ring rounded transition-colors";
  valInput.value = "";
  valInput.placeholder = "Empty";
  valInput.spellcheck = false;
  valInput.setAttribute("aria-label", "New property value");
  valInput.dataset.frontmatterField = "value";
  valInput.setAttribute(
    "aria-describedby",
    appendFieldHelper(valCol, "Property value. Press Enter to apply, Escape to cancel.").id,
  );
  valCol.appendChild(valInput);
  row.appendChild(valCol);

  const actionsCol = document.createElement("div");
  actionsCol.className = "flex items-center pr-2";
  const cancelBtn = document.createElement("button");
  cancelBtn.type = "button";
  cancelBtn.tabIndex = -1;
  cancelBtn.setAttribute("aria-label", "Cancel new property");
  cancelBtn.className =
    "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground/70 hover:text-destructive p-1 rounded transition-opacity cursor-pointer";
  cancelBtn.appendChild(createCloseIcon("md"));
  cancelBtn.addEventListener("mousedown", (e) => {
    e.preventDefault();
  });
  actionsCol.appendChild(cancelBtn);
  row.appendChild(actionsCol);

  let settled = false;
  const settle = (doCommit: boolean, focusKind?: "value") => {
    if (settled) return;
    settled = true;
    const nextKey = keyInput.value.trim();
    const curVal = valInput.value.trim();
    const num = Number(curVal);
    const parsedVal: string | number = curVal !== "" && !Number.isNaN(num) ? num : curVal;
    const validKey = Boolean(nextKey && VALID_DRAFT_KEY_RE.test(nextKey) && !existingKeysSet.has(nextKey));
    const committed = doCommit && validKey;
    row.remove();
    if (committed) {
      onCommit(nextKey, parsedVal, focusKind);
    } else {
      onDiscard?.();
    }
    view.requestMeasure();
  };

  cancelBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    settle(false);
  });

  attachSuggestions(keyInput, view, root, "key", "", existingKeys, () => settle(true, "value"));
  registerFrontmatterCommit(keyInput, () => {
    if (!keyInput.isConnected) return;
    settle(keyInput.value.trim().length > 0);
  });
  registerFrontmatterCommit(valInput, () => {
    if (!valInput.isConnected) return;
    settle(keyInput.value.trim().length > 0);
  });

  keyInput.addEventListener("keydown", (e) => {
// noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
    if (e.isComposing || e.keyCode === 229) return;
    // Escape discards the draft even when attachSuggestions already closed the
    // listbox and prevented default on the same event.
    if (e.key === "Escape") {
      e.preventDefault();
      settle(false);
      return;
    }
    if (e.defaultPrevented) return;
    if (e.key === "Tab") {
      e.preventDefault();
      const nextKey = keyInput.value.trim();
      if (!e.shiftKey) {
        if (nextKey && VALID_DRAFT_KEY_RE.test(nextKey) && !existingKeysSet.has(nextKey)) {
          settle(true, "value");
        } else {
          valInput.focus();
        }
      } else {
        settle(nextKey.length > 0);
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const nextKey = keyInput.value.trim();
      if (nextKey && VALID_DRAFT_KEY_RE.test(nextKey) && !existingKeysSet.has(nextKey)) {
        settle(true, valInput.value.trim() ? undefined : "value");
      } else if (!valInput.value.trim()) {
        settle(false);
      }
    }
  });

  valInput.addEventListener("keydown", (e) => {
// noinspection JSDeprecatedSymbols
    // eslint-disable-next-line @typescript-eslint/no-deprecated -- Safari/WebKit IME composition still emits keyCode 229 after compositionend
    if (e.isComposing || e.keyCode === 229) return;
    if (e.key === "Escape") {
      e.preventDefault();
      settle(false);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      settle(keyInput.value.trim().length > 0);
      return;
    }
    if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) {
        keyInput.focus();
      } else {
        settle(keyInput.value.trim().length > 0);
      }
    }
  });

  const onBlur = () => queueMicrotask(() => {
    if (!row.isConnected) return;
    if (row.contains(document.activeElement)) return;
    settle(keyInput.value.trim().length > 0);
  });
  keyInput.addEventListener("blur", onBlur);
  valInput.addEventListener("blur", onBlur);

  return row;
}

function createTagIcon(): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "shrink-0 h-3.5 w-3.5 text-muted-foreground/70");

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z");
  svg.appendChild(path);

  const circle = document.createElementNS("http://www.w3.org/2000/svg", "circle");
  circle.setAttribute("cx", "7");
  circle.setAttribute("cy", "7");
  circle.setAttribute("r", ".5");
  circle.setAttribute("fill", "currentColor");
  svg.appendChild(circle);

  return svg;
}

function createListIcon(): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "shrink-0 h-3.5 w-3.5 text-muted-foreground/70");

  for (const y of ["6", "12", "18"]) {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", "4");
    line.setAttribute("x2", "20");
    line.setAttribute("y1", y);
    line.setAttribute("y2", y);
    svg.appendChild(line);
  }

  return svg;
}

function createPlusIcon(): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "shrink-0 h-3 w-3");

  const l1 = document.createElementNS("http://www.w3.org/2000/svg", "line");
  l1.setAttribute("x1", "12");
  l1.setAttribute("x2", "12");
  l1.setAttribute("y1", "5");
  l1.setAttribute("y2", "19");
  svg.appendChild(l1);

  const l2 = document.createElementNS("http://www.w3.org/2000/svg", "line");
  l2.setAttribute("x1", "5");
  l2.setAttribute("x2", "19");
  l2.setAttribute("y1", "12");
  l2.setAttribute("y2", "12");
  svg.appendChild(l2);

  return svg;
}

function createExternalIcon(): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", "h-3 w-3");

  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("d", "M15 3h6v6");
  svg.appendChild(path);

  const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
  line.setAttribute("x1", "10");
  line.setAttribute("x2", "21");
  line.setAttribute("y1", "14");
  line.setAttribute("y2", "3");
  svg.appendChild(line);

  const polyline = document.createElementNS("http://www.w3.org/2000/svg", "polyline");
  polyline.setAttribute("points", "21 14 21 3 10 3");
  svg.appendChild(polyline);

  return svg;
}

function createCloseIcon(size: "sm" | "md" = "md"): SVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", size === "sm" ? "2.5" : "2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.setAttribute("class", size === "sm" ? "h-2.5 w-2.5" : "h-3.5 w-3.5");

  const l1 = document.createElementNS("http://www.w3.org/2000/svg", "line");
  l1.setAttribute("x1", "18");
  l1.setAttribute("x2", "6");
  l1.setAttribute("y1", "6");
  l1.setAttribute("y2", "18");
  svg.appendChild(l1);

  const l2 = document.createElementNS("http://www.w3.org/2000/svg", "line");
  l2.setAttribute("x1", "6");
  l2.setAttribute("x2", "18");
  l2.setAttribute("y1", "6");
  l2.setAttribute("y2", "18");
  svg.appendChild(l2);

  return svg;
}

function createFrontmatterSummary(
  entries: [string, unknown][],
  onShowDetails: () => void,
  docKind?: DefinitionKind | null,
  referenceProvider?: FrontmatterReferenceProvider | null,
  meta?: ParsedFrontmatter['meta'],
): HTMLElement {
  const summary = document.createElement("div");
  summary.dataset.frontmatterSummary = "true";
  summary.className = "divide-y divide-border/60";

  const docSlug = typeof meta?.slug === "string" ? meta.slug : undefined;
  const docOwnName =
    (typeof meta?.label === "string" && meta.label.trim()) ||
    (typeof meta?.title === "string" && meta.title.trim()) ||
    undefined;

  const appendSummaryGroupRow = (labelText: string, chips: readonly FrontmatterChipModel[]) => {
    if (chips.length === 0) return;
    const row = document.createElement("div");
    row.className = "flex flex-wrap items-center gap-1.5 px-3 py-2";
    const label = document.createElement("span");
    label.className = "mr-1 w-16 shrink-0 text-[11px] font-medium text-muted-foreground";
    label.textContent = labelText;
    row.appendChild(label);
    for (const chip of chips) {
      row.appendChild(createFrontmatterChipElement(chip, { variant: "summary" }));
    }
    summary.appendChild(row);
  };

  // 1. Tags (only link chips that resolve to a real catalogue tag — WW-124)
  const seenTags = new Set<string>();
  const tagChips: FrontmatterChipModel[] = [];
  for (const [key, value] of entries) {
    const normKey = key.trim().toLowerCase();
    if (!TAG_CATEGORY_SUMMARY_KEYS[normKey]) continue;
    const resolved = resolveFrontmatterChips({
      key: normKey,
      values: parseTagList(value),
      docKind,
      docSlug,
      docOwnName,
      readOnly: true,
      referenceProvider,
      hashPrefix: true,
    });
    for (const chip of resolved) {
      const lower = chip.rawText.toLowerCase();
      if (seenTags.has(lower)) continue;
      seenTags.add(lower);
      tagChips.push(chip);
    }
  }
  appendSummaryGroupRow("Tags", tagChips);

  // 2. Equipment (dedicated row linked to /equipment/:slug)
  const equipValues = entries
    .filter(([key]) => key.trim().toLowerCase() === "equipment")
    .flatMap(([, value]) => parseTagList(value));
  appendSummaryGroupRow(
    "Equipment",
    resolveFrontmatterChips({
      key: "equipment",
      values: equipValues,
      docKind,
      docSlug,
      docOwnName,
      readOnly: true,
      referenceProvider,
    }),
  );

  // 3. Effort (dedicated row linked to /effort/:slug)
  const effortValues = entries
    .filter(([key]) => key.trim().toLowerCase() === "effort")
    .flatMap(([, value]) => parseTagList(value));
  appendSummaryGroupRow(
    "Effort",
    resolveFrontmatterChips({
      key: "effort",
      values: effortValues,
      docKind,
      docSlug,
      docOwnName,
      readOnly: true,
      referenceProvider,
    }),
  );

  // 4. Aliases (WW-071 — deduplicated, flat DOM, self-aliases non-link, distinct targets single anchor)
  const aliasValues = entries
    .filter(([key]) => isAliasProperty(key))
    .flatMap(([, value]) => parseTagList(value));
  appendSummaryGroupRow(
    "Aliases",
    resolveFrontmatterChips({
      key: "aliases",
      values: aliasValues,
      docKind,
      docSlug,
      docOwnName,
      readOnly: true,
      referenceProvider,
    }),
  );

  const hidden = entries.filter(([key]) => {
    const k = key.trim().toLowerCase();
    return !TAG_CATEGORY_SUMMARY_KEYS[k] && k !== "equipment" && k !== "effort" && !isAliasProperty(key);
  });
  const metricCount = hidden.filter(([key]) => {
    const k = key.trim().toLowerCase();
    return k.startsWith("metrics.") || k === "metrics";
  }).length;
  const summaryCount = hidden.filter(([key]) => {
    const k = key.trim().toLowerCase();
    return k.startsWith("summaries.") || k === "summaries";
  }).length;
  const details = document.createElement("button");
  details.type = "button";
  details.setAttribute("aria-label", "Show property details");
  details.setAttribute("aria-expanded", "false");
  details.className = "flex w-full flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-left text-[11px] text-muted-foreground transition-colors hover:bg-muted/20 hover:text-foreground cursor-pointer";
  const count = document.createElement("span");
  count.textContent = `${hidden.length} more ${hidden.length === 1 ? "property" : "properties"}`;
  details.appendChild(count);
  if (metricCount > 0) {
    const metrics = document.createElement("span");
    metrics.textContent = `· ${metricCount} custom ${metricCount === 1 ? "metric" : "metrics"}`;
    details.appendChild(metrics);
  }
  if (summaryCount > 0) {
    const summaries = document.createElement("span");
    summaries.textContent = `· ${summaryCount} ${summaryCount === 1 ? "summary" : "summaries"}`;
    details.appendChild(summaries);
  }
  const disclosure = document.createElement("span");
  disclosure.className = "ml-auto";
  disclosure.setAttribute("aria-hidden", "true");
  disclosure.textContent = "▾";
  details.appendChild(disclosure);
  details.addEventListener("click", onShowDetails);
  summary.appendChild(details);
  return summary;
}

export class DefaultFrontmatterWidget extends WidgetType {
  readonly sectionId: string;
  readonly rawContent: string;
  readonly readOnly: boolean;
  readonly detailed: boolean;
  readonly debugMode: boolean;
  readonly reloadVersion: number;

  constructor(
    sectionId: string,
    rawContent?: string,
    readOnly: boolean = false,
    detailed: boolean = false,
    debugMode: boolean = false,
    reloadVersion: number = 0,
  ) {
    super();
    this.sectionId = sectionId;
    this.rawContent = rawContent ?? "";
    this.readOnly = readOnly;
    this.detailed = detailed;
    this.debugMode = debugMode;
    this.reloadVersion = reloadVersion;
  }

  eq(other: DefaultFrontmatterWidget): boolean {
    return (
      this.sectionId === other.sectionId &&
      this.rawContent === other.rawContent &&
      this.readOnly === other.readOnly &&
      this.detailed === other.detailed &&
      this.debugMode === other.debugMode &&
      this.reloadVersion === other.reloadVersion
    );
  }
  ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("div");
    widgetCleanup.set(root, []);
    attachExternalCommitFlush(root);
    root.className = "cm-frontmatter-preview py-2 font-sans select-none";
    if (!this.readOnly) {
      root.addEventListener("click", (event) => {
        const target = event.target as HTMLElement | null;
        const interactive = target?.closest(
          'button, input, textarea, select, a, label, [role="button"], [role="combobox"], [role="option"], [contenteditable="true"]',
        );
        if (interactive && root.contains(interactive)) {
          return;
        }
        exitToEditorBody(view);
      });
      root.addEventListener("keydown", (event) => {
        if ((event.ctrlKey || event.metaKey) && (event.key === "End" || event.key === "ArrowDown")) {
          event.preventDefault();
          event.stopPropagation();
          exitToEditorBody(view);
        }
      });
    }

    const heading = document.createElement("div");
    heading.className = "mb-1.5 flex items-center px-0.5 text-xs font-medium text-muted-foreground";
    const headingLabel = document.createElement("span");
    headingLabel.textContent = "Properties";
    heading.appendChild(headingLabel);
    if (this.detailed) {
      const summaryButton = document.createElement("button");
      summaryButton.type = "button";
      summaryButton.setAttribute("aria-label", "Show property summary");
      summaryButton.setAttribute("aria-expanded", "true");
      summaryButton.className = "ml-auto px-1 py-0.5 text-[11px] font-normal hover:text-foreground cursor-pointer";
      summaryButton.textContent = "Hide details ▴";
      summaryButton.addEventListener("click", () => {
        persistedDetailed.set(view.dom, false);
        view.dispatch({ effects: setFrontmatterDetailed.of(false) });
        view.dom.querySelector<HTMLButtonElement>('[aria-label="Show property details"]')?.focus();
      });
      heading.appendChild(summaryButton);
    }
    root.appendChild(heading);

    const box = document.createElement("div");
    box.dataset.frontmatterProperties = "true";
    box.className = "rounded-lg border border-border/80 bg-background/50 text-xs shadow-xs";
    root.appendChild(box);

    const body =
      extractFrontmatterBlock(this.rawContent)?.yaml ??
      this.rawContent.replace(/^---\r?\n?/, "").replace(/\r?\n?---\r?$/, "");
    const meta = parseFrontmatterBody(body);
    const showInternal = this.debugMode || view.state.facet(frontmatterDebugMode);
    const entries = Object.entries(meta).filter(([key]) => showInternal || !isInternalFrontmatterKey(key));
    const docKind = detectDefinitionKind(meta);
    const referenceProvider = view.state.facet(frontmatterReferenceIndex)?.() ?? null;
    if (!this.detailed) {
      box.appendChild(createFrontmatterSummary(entries, () => {
        persistedDetailed.set(view.dom, true);
        view.dispatch({ effects: setFrontmatterDetailed.of(true) });
        view.dom.querySelector<HTMLButtonElement>('[aria-label="Show property summary"]')?.focus();
      }, docKind, referenceProvider, meta));
    } else {
    // The table always carries its Key/Value labels — a field never has to
    // rely on its placeholder to say what it is.
    box.appendChild(createColumnHeader());
    if (entries.length === 0) {
      const emptyRow = document.createElement("div");
      emptyRow.dataset.frontmatterEmptyRow = "true";
      emptyRow.className = "px-3 py-2 text-xs text-muted-foreground/60 italic";
      emptyRow.textContent = "No properties";
      box.appendChild(emptyRow);
    }

    const entryKeys = entries.map(([name]) => name);
    for (let idxInEntries = 0; idxInEntries < entries.length; idxInEntries++) {
      const [key, value] = entries[idxInEntries];
      const isTags = isTagProperty(key);
      const valueKind = referenceValueKind(key, docKind);
      const isReferenceList = (isReferenceKey(key, docKind) || key === "aliases") && Array.isArray(value);
      const isChipList = isTags || isReferenceList || Array.isArray(value);
      const nested = value === "" && ownsNestedBlock(body, key);
      const row = document.createElement("div");
      row.className =
        "flex items-center min-h-[34px] border-b border-dashed border-border last:border-b-0 group hover:bg-muted/10 transition-colors max-[479px]:flex-col max-[479px]:items-stretch";
      row.dataset.frontmatterRow = key;
      box.appendChild(row);

      // Key column
      const keyCol = document.createElement("div");
      keyCol.className =
        "flex items-center gap-2 px-3 py-1.5 w-36 shrink-0 border-r border-dashed border-border text-muted-foreground max-[479px]:w-auto max-[479px]:border-r-0 max-[479px]:border-b";
      // The column joins the row before it is filled, so a field can find the
      // row it belongs to (the suggestion panel expands under that row).
      row.appendChild(keyCol);
      keyCol.appendChild(isChipList ? createTagIcon() : createListIcon());

      if (this.readOnly || nested) {
        const keyLabel = document.createElement("span");
        keyLabel.className = "truncate font-medium text-foreground/90";
        keyLabel.textContent = key;
        keyCol.appendChild(keyLabel);
      } else {
        const keyInput = document.createElement("input");
        keyInput.className =
          "w-full bg-transparent text-xs text-foreground/90 font-medium outline-none truncate hover:bg-muted/30 focus:bg-background focus:ring-1 focus:ring-ring rounded px-1 -mx-1";
        keyInput.value = key;
        keyInput.spellcheck = false;
        keyInput.setAttribute("aria-label", `Property key: ${key}`);
        keyInput.dataset.frontmatterField = "key";
        keyInput.dataset.frontmatterProperty = key;
        keyInput.setAttribute(
          "aria-describedby",
          appendFieldHelper(
            keyCol,
            "Property name. Press Enter to apply. Arrow keys browse suggested property names.",
          ).id,
        );

        let currentKey = key;
        const readPendingScalarValue = (): string | number | string[] => {
          if (isChipList || nested) return value as string | number | string[];
          const siblingVal = row.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]');
          if (!siblingVal) return value as string | number | string[];
          const cur = siblingVal.value.trim();
          const num = Number(cur);
          return cur !== "" && !isNaN(num) ? num : cur;
        };
        const commitKey = (andFocusValue = false) => {
          const nextKey = keyInput.value.trim();
          if (!nextKey || nextKey === currentKey) {
            keyInput.value = currentKey;
            if (andFocusValue) {
              row.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')?.focus();
            }
            return;
          }
          if (!/^[A-Za-z_][\w.-]*$/.test(nextKey) || nextKey in meta) {
            keyInput.value = currentKey;
            return;
          }
          if (andFocusValue) {
            pendingFocus.set(view, { kind: "value", key: nextKey });
          }
          // Preserve any text already typed into the sibling value input before
          // renaming re-renders the row and detaches the old inputs (WW-138).
          const effectiveValue = readPendingScalarValue();
          renamePropertyInView(view, this.sectionId, currentKey, nextKey, effectiveValue);
          delete meta[currentKey];
          meta[nextKey] = effectiveValue;
          currentKey = nextKey;
        };

        // Native blur fires before removal; check connectivity after CodeMirror finishes updating.
        const commitKeyIfAttached = () => queueMicrotask(() => {
          if (keyInput.isConnected) commitKey();
        });
        keyInput.addEventListener("change", commitKeyIfAttached);
        keyCol.appendChild(keyInput);
        attachSuggestions(keyInput, view, root, "key", key, entries.map(([name]) => name), commitKey);
        registerFrontmatterCommit(keyInput, () => {
          if (keyInput.isConnected) commitKey();
        });
        keyInput.addEventListener("blur", commitKeyIfAttached);
        keyInput.addEventListener("keydown", (e) => {
          if ((e.metaKey || e.ctrlKey) && e.key === ";") {
            e.preventDefault();
            triggerAddOrEditProperty(view, root, this.sectionId);
            return;
          }
          if (e.key === "Escape" && !e.defaultPrevented) {
            e.preventDefault();
            keyInput.value = currentKey;
            keyInput.blur();
            return;
          }
          if (e.defaultPrevented) return;

          if (e.key === "Tab") {
            e.preventDefault();
            if (!e.shiftKey) {
              commitKey(true);
              row.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')?.focus();
            } else if (idxInEntries > 0) {
              commitKey(false);
              const prevKey = entryKeys[idxInEntries - 1];
              box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${prevKey}"] input[data-frontmatter-field="value"]`)?.focus();
            } else {
              commitKey(false);
              root.querySelector<HTMLButtonElement>('button[aria-label="Show property summary"]')?.focus();
            }
            return;
          }

          if (e.key === "Enter") {
            e.preventDefault();
            commitKey(true);
            row.querySelector<HTMLInputElement>('input[data-frontmatter-field="value"]')?.focus();
            return;
          }

          if (e.key === "ArrowDown") {
            if (keyInput.getAttribute("aria-expanded") === "true") return;
            e.preventDefault();
            if (idxInEntries < entries.length - 1) {
              const nextKey = entryKeys[idxInEntries + 1];
              box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="key"]`)?.focus();
            } else {
              root.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.focus();
            }
            return;
          }

          if (e.key === "ArrowUp") {
            if (keyInput.getAttribute("aria-expanded") === "true") return;
            e.preventDefault();
            if (idxInEntries > 0) {
              const prevKey = entryKeys[idxInEntries - 1];
              box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${prevKey}"] input[data-frontmatter-field="key"]`)?.focus();
            }
            return;
          }
        });

        const focus = pendingFocus.get(view);
        if (focus?.kind === "key" && focus.key === key) {
          setTimeout(() => {
            if (!keyInput.isConnected) return;
            keyInput.focus();
            keyInput.select();
          }, 0);
          pendingFocus.delete(view);
        }
      }

      // Value column
      const valCol = document.createElement("div");
      valCol.className = "flex items-center flex-wrap gap-1.5 px-3 py-1.5 flex-1 min-w-0";
      row.appendChild(valCol);

      const commitList = (next: string[]) => {
        meta[key] = next;
        patchPropertyInView(view, this.sectionId, [key], next.length > 0 ? next : "");
      };
      // Canonical display label for a durable reference token; null when the
      // token does not resolve (never fall back silently — unknowns stay visible).
      const refMatch = (token: string): { slug: string; label: string } | null => {
        if (!referenceProvider) return null;
        return valueKind === "effort"
          ? referenceProvider.resolveEffort(token)
          : valueKind === "equipment"
            ? referenceProvider.resolveEquipment(token)
            : null;
      };

      if (isChipList) {
        const chips = parseTagList(value);
        const chipIsReference = valueKind !== "tags";
        const docSlug = typeof meta.slug === "string" ? meta.slug : undefined;
        const docOwnName =
          (typeof meta.label === "string" && meta.label.trim()) ||
          (typeof meta.title === "string" && meta.title.trim()) ||
          undefined;
        const chipModels = resolveFrontmatterChips({
          key,
          values: chips,
          docKind,
          docSlug,
          docOwnName,
          readOnly: this.readOnly,
          referenceProvider,
          highlightUnresolved: chipIsReference,
        });
        for (const chipModel of chipModels) {
          valCol.appendChild(
            createFrontmatterChipElement(chipModel, {
              variant: "detail",
              removeAriaLabel: (c) => (isTags ? `Remove tag ${c.rawText}` : `Remove ${c.rawText}`),
              onRemove: this.readOnly
                ? undefined
                : (rawText) => {
                    const targetLower = rawText.trim().toLowerCase();
                    commitList(chips.filter((entry) => entry.trim().toLowerCase() !== targetLower));
                  },
            }),
          );
        }

        if (!this.readOnly) {
          const chipInput = document.createElement("input");
          chipInput.className =
            "flex-1 min-w-[96px] bg-transparent px-1 py-0.5 text-xs text-foreground outline-none placeholder:text-field-placeholder focus:bg-background/80 focus:ring-1 focus:ring-ring rounded transition-colors";
          chipInput.placeholder = chips.length === 0
            ? (isReferenceList ? `Add ${valueKind === "effort" ? "effort" : "equipment"}…` : "Add tags…")
            : (isTags ? "Add tag…" : "Add…");
          chipInput.setAttribute("aria-label", `Value for ${key}`);
          chipInput.dataset.frontmatterField = "value";
          chipInput.dataset.frontmatterProperty = key;
          chipInput.setAttribute(
            "aria-describedby",
            appendFieldHelper(
              valCol,
              "Press Enter or comma to add a value. Arrow keys browse the suggestions.",
            ).id,
          );

          const commitNewChip = () => {
            const val = chipInput.value.trim().replace(/^,|,$/g, "");
            if (val && !chips.some((chip) => chip.toLowerCase() === val.toLowerCase())) {
              chipInput.value = "";
              pendingFocus.set(view, { kind: "tag", key });
              commitList([...chips, val]);
            }
          };
          valCol.appendChild(chipInput);
          attachSuggestions(chipInput, view, root, "value", key, chips, commitNewChip, valueKind);
          registerFrontmatterCommit(chipInput, () => {
            if (chipInput.isConnected && chipInput.value.trim()) commitNewChip();
          });

          chipInput.addEventListener("keydown", (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === ";") {
              e.preventDefault();
              triggerAddOrEditProperty(view, root, this.sectionId);
              return;
            }
            if (e.defaultPrevented) return;

            if ((e.key === "Enter" || e.key === ",") && chipInput.value.trim()) {
              e.preventDefault();
              commitNewChip();
              return;
            }

            if (e.key === "Backspace" && !chipInput.value && chips.length > 0) {
              e.preventDefault();
              pendingFocus.set(view, { kind: "tag", key });
              commitList(chips.slice(0, -1));
              return;
            }

            if (e.key === "Tab") {
              if (chipInput.value.trim() && !e.shiftKey) {
                e.preventDefault();
                commitNewChip();
                return;
              }
              e.preventDefault();
              if (!e.shiftKey) {
                if (idxInEntries < entries.length - 1) {
                  const nextKey = entryKeys[idxInEntries + 1];
                  box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="key"]`)?.focus();
                } else {
                  root.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.focus();
                }
              } else {
                row.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')?.focus();
              }
              return;
            }

            if (e.key === "Enter") {
              e.preventDefault();
              if (idxInEntries < entries.length - 1) {
                const nextKey = entryKeys[idxInEntries + 1];
                box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="key"]`)?.focus();
              } else {
                root.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.focus();
              }
              return;
            }

            if (e.key === "ArrowDown") {
              if (chipInput.getAttribute("aria-expanded") === "true") return;
              e.preventDefault();
              if (idxInEntries < entries.length - 1) {
                const nextKey = entryKeys[idxInEntries + 1];
                box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="value"]`)?.focus();
              } else {
                exitToEditorBody(view);
              }
              return;
            }

            if (e.key === "ArrowUp") {
              if (chipInput.getAttribute("aria-expanded") === "true") return;
              e.preventDefault();
              if (idxInEntries > 0) {
                const prevKey = entryKeys[idxInEntries - 1];
                box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${prevKey}"] input[data-frontmatter-field="value"]`)?.focus();
              }
              return;
            }
          });
          chipInput.addEventListener("blur", () => queueMicrotask(() => {
            if (chipInput.isConnected && chipInput.value.trim()) commitNewChip();
          }));

          const focus = pendingFocus.get(view);
          if ((focus?.kind === "tag" || focus?.kind === "value") && focus.key === key) {
            setTimeout(() => {
              if (chipInput.isConnected) chipInput.focus();
            }, 0);
            pendingFocus.delete(view);
          }

          // Unknown durable references stay visible with select-existing /
          // create-page actions; the authored token is never rewritten.
          if (chipIsReference && referenceProvider) {
            const unknown = chips.filter((chip) => !refMatch(chip));
            if (unknown.length > 0) {
              const diag = document.createElement("div");
              diag.setAttribute("data-testid", "editor-ref-unknown");
              diag.className = "w-full basis-full flex flex-wrap items-center gap-2 text-[10px] text-destructive";
              const label = document.createElement("span");
              label.textContent = `Unknown ${valueKind === "effort" ? "effort" : "equipment"}: ${unknown.join(", ")}`;
              diag.appendChild(label);
              const selectBtn = document.createElement("button");
              selectBtn.type = "button";
              selectBtn.textContent = "Select existing";
              selectBtn.className = "underline hover:text-foreground cursor-pointer";
              selectBtn.addEventListener("click", (e) => {
                e.preventDefault();
                chipInput.focus();
              });
              diag.appendChild(selectBtn);
              const createLink = document.createElement("a");
              createLink.href = referenceProvider.createHref(valueKind as "effort" | "equipment");
              createLink.textContent = "Create page";
              createLink.className = "underline hover:text-foreground";
              diag.appendChild(createLink);
              valCol.appendChild(diag);
            }
          }
        }
      } else if (nested) {
        const valSpan = document.createElement("span");
        valSpan.className = "text-xs text-muted-foreground/60 italic py-0.5 truncate";
        valSpan.textContent = "Nested block — edit in YAML";
        valCol.appendChild(valSpan);
      } else {
        const strVal = Array.isArray(value) ? value.join(", ") : String(value ?? "");
        if (this.readOnly) {
          const valSpan = document.createElement("span");
          valSpan.className = "text-xs text-foreground py-0.5 truncate";
          valSpan.textContent = strVal;
          valSpan.dataset.frontmatterField = "value";
          valSpan.dataset.frontmatterProperty = key;
          valCol.appendChild(valSpan);
        } else {
          const valInput = document.createElement("input");
          valInput.className =
            "w-full bg-transparent px-1.5 py-0.5 -mx-1.5 text-xs text-foreground outline-none placeholder:text-field-placeholder hover:bg-muted/30 focus:bg-background focus:ring-1 focus:ring-ring rounded transition-colors";
          valInput.value = strVal;
          valInput.placeholder = "Empty";
          valInput.spellcheck = false;
          valInput.setAttribute("aria-label", `Value for ${key}`);
          valInput.dataset.frontmatterField = "value";
          valInput.dataset.frontmatterProperty = key;
          valInput.setAttribute(
            "aria-describedby",
            appendFieldHelper(valCol, "Property value. Press Enter to apply.").id,
          );

          let committedVal = strVal;
          const commitVal = (pendingNextKey?: string | boolean) => {
            const cur = valInput.value.trim();
            const siblingKeyInput = row.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]');
            const rawSiblingKey = siblingKeyInput?.value.trim() ?? key;
            const hasPendingRename =
              rawSiblingKey !== key &&
              /^[A-Za-z_][\w.-]*$/.test(rawSiblingKey) &&
              !(rawSiblingKey in meta);
            if (cur !== committedVal || hasPendingRename) {
              committedVal = cur;
              const num = Number(cur);
              const next = cur !== "" && !isNaN(num) ? num : cur;
              const targetKey = hasPendingRename ? rawSiblingKey : key;
              if (typeof pendingNextKey === "string") {
                pendingFocus.set(view, { kind: "key", key: pendingNextKey });
              } else if (pendingNextKey === true) {
                pendingFocus.set(view, { kind: "value", key: targetKey });
              }
              if (hasPendingRename) {
                delete meta[key];
                meta[targetKey] = next;
                renamePropertyInView(view, this.sectionId, key, targetKey, next);
              } else {
                meta[key] = next;
                patchPropertyInView(view, this.sectionId, [key], next);
              }
            }
          };

          const commitValIfAttached = () => queueMicrotask(() => {
            if (valInput.isConnected) commitVal();
          });
          valInput.addEventListener("change", commitValIfAttached);
          valCol.appendChild(valInput);
          attachSuggestions(
            valInput, view, root, "value", key, [strVal], commitVal,
            key.trim().toLowerCase() === "metrics.effort" ? "effort" : "tags",
          );
          registerFrontmatterCommit(valInput, () => {
            if (valInput.isConnected) commitVal();
          });
          valInput.addEventListener("blur", commitValIfAttached);
          valInput.addEventListener("keydown", (e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === ";") {
              e.preventDefault();
              triggerAddOrEditProperty(view, root, this.sectionId);
              return;
            }
            if (e.defaultPrevented) return;

            if (e.key === "Tab") {
              e.preventDefault();
              if (!e.shiftKey) {
                if (idxInEntries < entries.length - 1) {
                  const nextKey = entryKeys[idxInEntries + 1];
                  commitVal(nextKey);
                  box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="key"]`)?.focus();
                } else {
                  commitVal();
                  root.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.focus();
                }
              } else {
                commitVal();
                row.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')?.focus();
              }
              return;
            }

            if (e.key === "Enter") {
              e.preventDefault();
              if (idxInEntries < entries.length - 1) {
                const nextKey = entryKeys[idxInEntries + 1];
                commitVal(nextKey);
                box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="key"]`)?.focus();
              } else {
                commitVal();
                root.querySelector<HTMLButtonElement>('button[aria-label="Add property"]')?.focus();
              }
              return;
            }

            if (e.key === "ArrowDown") {
              if (valInput.getAttribute("aria-expanded") === "true") return;
              e.preventDefault();
              if (idxInEntries < entries.length - 1) {
                const nextKey = entryKeys[idxInEntries + 1];
                box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${nextKey}"] input[data-frontmatter-field="value"]`)?.focus();
              } else {
                exitToEditorBody(view);
              }
              return;
            }

            if (e.key === "ArrowUp") {
              if (valInput.getAttribute("aria-expanded") === "true") return;
              e.preventDefault();
              if (idxInEntries > 0) {
                const prevKey = entryKeys[idxInEntries - 1];
                box.querySelector<HTMLInputElement>(`[data-frontmatter-row="${prevKey}"] input[data-frontmatter-field="value"]`)?.focus();
              }
              return;
            }
          });

          const focus = pendingFocus.get(view);
          if (focus?.kind === "value" && focus.key === key) {
            setTimeout(() => {
              if (!valInput.isConnected) return;
              valInput.focus();
              valInput.select?.();
            }, 0);
            pendingFocus.delete(view);
          }

          // Note-default effort references surface shared-resolver
          // diagnostics with select-existing / create-page actions.
          if (key.trim().toLowerCase() === "metrics.effort" && referenceProvider) {
            const match = referenceProvider.resolveEffort(strVal);
            if (match) {
              valInput.className =
                "flex-1 min-w-[70px] bg-transparent px-1.5 py-0.5 -mx-1.5 text-xs text-foreground outline-none placeholder:text-field-placeholder hover:bg-muted/30 focus:bg-background focus:ring-1 focus:ring-ring rounded transition-colors";
              const openLink = document.createElement("a");
              openLink.href = referenceProvider.openHref("effort", match.slug);
              openLink.title = `Open ${match.label} page`;
              openLink.setAttribute("aria-label", `Open ${match.label} page`);
              openLink.className =
                "shrink-0 inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors cursor-pointer";
              const linkLabel = document.createElement("span");
              linkLabel.textContent = match.label;
              openLink.appendChild(linkLabel);
              openLink.appendChild(createExternalIcon());
              valCol.appendChild(openLink);
            }
            const diag = renderEffortValueDiagnostics(
              referenceProvider, strVal,
              (slug) => {
                meta[key] = slug;
                patchPropertyInView(view, this.sectionId, [key], slug);
              },
            );
            if (diag) valCol.appendChild(diag);
          }
        }

        // Text-link values get a navigate-to (new tab) button.
        if (/^https?:\/\/\S+$/i.test(strVal)) {
          const openLink = document.createElement("a");
          openLink.href = strVal;
          openLink.target = "_blank";
          openLink.rel = "noopener noreferrer";
          openLink.title = strVal;
          openLink.setAttribute("aria-label", `Open ${key} in new tab`);
          openLink.className =
            "shrink-0 inline-flex items-center justify-center text-muted-foreground/60 hover:text-foreground transition-colors cursor-pointer";
          openLink.appendChild(createExternalIcon());
          valCol.appendChild(openLink);
        }
      }

      // Delete property button
      if (!this.readOnly && !nested) {
        const actionsCol = document.createElement("div");
        actionsCol.className = "flex items-center pr-2";

        const delBtn = document.createElement("button");
        delBtn.type = "button";
        delBtn.tabIndex = -1;
        delBtn.setAttribute("aria-label", `Remove property ${key}`);
        delBtn.className =
          "opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground/70 hover:text-destructive p-1 rounded transition-opacity cursor-pointer";
        delBtn.appendChild(createCloseIcon("md"));
        delBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          delete meta[key];
          patchPropertyInView(view, this.sectionId, [key], null);
        });
        actionsCol.appendChild(delBtn);
        row.appendChild(actionsCol);
      }
    }

    }

    if (!this.readOnly) {
      // The app reads `tags` first, then `category` — Add tag follows the
      // same precedence when a note already carries a tag property.
      const existingTagKey =
        entries.find(([key]) => key.trim().toLowerCase() === "tags")?.[0] ??
        entries.find(([key]) => isTagProperty(key))?.[0];

      const actionsRow = document.createElement("div");
      actionsRow.className = "mt-2 flex flex-wrap items-center gap-x-3 gap-y-1";
      actionsRow.dataset.frontmatterActions = "true";

      const addBtn = document.createElement("button");
      addBtn.type = "button";
      addBtn.setAttribute("aria-label", "Add property");
      addBtn.className =
        "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
      addBtn.appendChild(createPlusIcon());
      const addLabel = document.createElement("span");
      addLabel.textContent = "Add property";
      addBtn.appendChild(addLabel);

      addBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        persistedDetailed.set(view.dom, true);
        if (!this.detailed) {
          view.dispatch({ effects: setFrontmatterDetailed.of(true) });
        }
        const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
        const activeBox = activeRoot.querySelector<HTMLElement>("[data-frontmatter-properties]") ?? box;
        const existingDraft = activeRoot.querySelector<HTMLInputElement>(
          '[data-frontmatter-property-draft] input[data-frontmatter-field="key"]',
        );
        if (existingDraft) {
          existingDraft.focus();
          existingDraft.select?.();
          return;
        }
        const existingKeys = Object.keys(meta);
        const emptyNotice = activeBox.querySelector<HTMLElement>('[data-frontmatter-empty-row="true"]');
        emptyNotice?.remove();
        const draftRow = createPropertyDraftRow(
          view,
          activeRoot,
          existingKeys,
          (nextKey, nextVal, focusKind) => {
            if (focusKind) pendingFocus.set(view, { kind: focusKind, key: nextKey });
            patchPropertyInView(view, this.sectionId, [nextKey], nextVal, true);
          },
          () => {
            if (existingKeys.length === 0 && !activeBox.querySelector('[data-frontmatter-row]')) {
              const restored = document.createElement("div");
              restored.dataset.frontmatterEmptyRow = "true";
              restored.className = "px-3 py-2 text-xs text-muted-foreground/60 italic";
              restored.textContent = "No properties";
              activeBox.appendChild(restored);
            }
          },
        );
        activeBox.appendChild(draftRow);
        draftRow.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')?.focus();
        view.requestMeasure();
      });
      addBtn.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
          e.preventDefault();
          exitToEditorBody(view);
        } else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
          e.preventDefault();
          const allInputs = box.querySelectorAll<HTMLInputElement>('input[data-frontmatter-field]:not([disabled])');
          allInputs[allInputs.length - 1]?.focus();
        }
      });
      actionsRow.appendChild(addBtn);

      // Add metric: authors the flat `metrics.*` note defaults (executable
      // keys — effort/equipment references, numeric values, or equations)
      // through the same patch path, so note defaults stay in one source document.
      {
        const addMetricBtn = document.createElement("button");
        addMetricBtn.type = "button";
        addMetricBtn.setAttribute("aria-label", "Add metric");
        addMetricBtn.setAttribute("data-testid", "editor-add-metric-note");
        addMetricBtn.className =
          "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
        addMetricBtn.appendChild(createPlusIcon());
        const addMetricLabel = document.createElement("span");
        addMetricLabel.textContent = "Add metric";
        addMetricBtn.appendChild(addMetricLabel);
        addMetricBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          persistedDetailed.set(view.dom, true);
          if (!this.detailed) {
            view.dispatch({ effects: setFrontmatterDetailed.of(true) });
          }
          const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
          const activeBox = activeRoot.querySelector<HTMLElement>("[data-frontmatter-properties]") ?? box;
          const existing = activeRoot.querySelector<HTMLInputElement>("[data-frontmatter-metric-draft] input");
          if (existing) {
            existing.focus();
            return;
          }
          const draftRow = createMetricDraftRow(view, activeRoot, referenceProvider, (path, value) => {
            patchPropertyInView(view, this.sectionId, path, value);
          });
          activeBox.appendChild(draftRow);
          draftRow.querySelector("input")?.focus();
          view.requestMeasure();
        });
        actionsRow.appendChild(addMetricBtn);
      }

      // Add summary: authors `summaries.*` workout/WQL summary equations.
      {
        const addSummaryBtn = document.createElement("button");
        addSummaryBtn.type = "button";
        addSummaryBtn.setAttribute("aria-label", "Add summary");
        addSummaryBtn.setAttribute("data-testid", "editor-add-summary-note");
        addSummaryBtn.className =
          "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
        addSummaryBtn.appendChild(createPlusIcon());
        const addSummaryLabel = document.createElement("span");
        addSummaryLabel.textContent = "Add summary";
        addSummaryBtn.appendChild(addSummaryLabel);
        addSummaryBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          persistedDetailed.set(view.dom, true);
          if (!this.detailed) {
            view.dispatch({ effects: setFrontmatterDetailed.of(true) });
          }
          const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
          const activeBox = activeRoot.querySelector<HTMLElement>("[data-frontmatter-properties]") ?? box;
          const existing = activeRoot.querySelector<HTMLInputElement>("[data-frontmatter-summary-draft] input");
          if (existing) {
            existing.focus();
            return;
          }
          const draftRow = createSummaryDraftRow(view, (path, value) => {
            patchPropertyInView(view, this.sectionId, path, value, true);
          });
          activeBox.appendChild(draftRow);
          draftRow.querySelector<HTMLInputElement>("input")?.focus();
          view.requestMeasure();
        });
        actionsRow.appendChild(addSummaryBtn);
      }

      {
        const addTagBtn = document.createElement("button");
        addTagBtn.type = "button";
        addTagBtn.setAttribute("aria-label", "Add tag");
        addTagBtn.className =
          "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
        addTagBtn.appendChild(createPlusIcon());
        const addTagLabel = document.createElement("span");
        addTagLabel.textContent = "Add tag";
        addTagBtn.appendChild(addTagLabel);

        addTagBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          persistedDetailed.set(view.dom, true);
          if (!this.detailed) {
            view.dispatch({ effects: setFrontmatterDetailed.of(true) });
          }
          const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
          const activeBox = activeRoot.querySelector<HTMLElement>("[data-frontmatter-properties]") ?? box;
          if (existingTagKey) {
            const input = Array.from(activeRoot.querySelectorAll<HTMLInputElement>(
              '[data-frontmatter-field="value"]',
            )).find((element) => element.dataset.frontmatterProperty === existingTagKey);
            input?.focus();
            return;
          }
          const existingDraft = activeRoot.querySelector<HTMLInputElement>("[data-frontmatter-tag-draft] input");
          if (existingDraft) {
            existingDraft.focus();
            return;
          }
          // A note without a tag property gets a `category` one — the
          // tagged-resource classification the app reads back.
          const draftRow = createTagDraftRow(view, activeRoot, "category", (val) => {
            pendingFocus.set(view, { kind: "tag", key: "category" });
            patchPropertyInView(view, this.sectionId, ["category"], [val]);
          });
          activeBox.appendChild(draftRow);
          draftRow.querySelector("input")?.focus();
          view.requestMeasure();
        });
        actionsRow.appendChild(addTagBtn);
      }
      {
        const editYamlBtn = document.createElement("button");
        editYamlBtn.type = "button";
        editYamlBtn.setAttribute("aria-label", "Edit YAML");
        editYamlBtn.setAttribute("data-testid", "editor-property-edit-yaml");
        editYamlBtn.className =
          "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
        const editYamlLabel = document.createElement("span");
        editYamlLabel.textContent = "Edit YAML";
        editYamlBtn.appendChild(editYamlLabel);
        editYamlBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const { sections: currentSections } = view.state.field(sectionField);
          const section =
            currentSections.find((s) => s.id === this.sectionId && s.type === "frontmatter") ||
            currentSections.find((s) => s.type === "frontmatter");
          if (!section) return;
          view.dispatch({
            selection: { anchor: section.from },
            effects: setFrontmatterSource.of(true),
            scrollIntoView: true,
          });
          view.focus();
        });
        editYamlBtn.addEventListener("keydown", (e) => {
          if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
            e.preventDefault();
            exitToEditorBody(view);
          }
        });
        actionsRow.appendChild(editYamlBtn);
      }

      root.appendChild(actionsRow);
    }

    return root;
  }


  destroy(dom: HTMLElement): void {
    widgetCleanup.get(dom)?.forEach((close) => close());
    widgetCleanup.delete(dom);
  }
}

class EmptyFrontmatterWidget extends WidgetType {
  constructor(
    readonly detailed: boolean = false,
    readonly reloadVersion: number = 0,
  ) {
    super();
  }

  eq(other: EmptyFrontmatterWidget): boolean {
    return this.detailed === other.detailed && this.reloadVersion === other.reloadVersion;
  }

  ignoreEvent(): boolean {
    return true;
  }

  toDOM(view: EditorView): HTMLElement {
    const root = document.createElement("div");
    widgetCleanup.set(root, []);
    attachExternalCommitFlush(root);
    root.className = "cm-frontmatter-preview py-2 font-sans select-none";
    root.addEventListener("click", (event) => {
      const target = event.target as HTMLElement | null;
      if (
        target?.closest(
          'button, input, textarea, select, a, label, [role="button"], [role="combobox"], [role="option"], [contenteditable="true"]',
        )
      ) {
        return;
      }
      view.dispatch({ selection: { anchor: view.state.doc.length } });
      view.focus();
    });
    root.addEventListener("keydown", (event) => {
      if ((event.ctrlKey || event.metaKey) && (event.key === "End" || event.key === "ArrowDown")) {
        event.preventDefault();
        event.stopPropagation();
        view.dispatch({
          selection: { anchor: view.state.doc.length },
          scrollIntoView: true,
        });
        view.focus();
      }
    });

    const heading = document.createElement("div");
    heading.className = "text-xs font-medium text-muted-foreground mb-1.5 px-0.5";
    heading.textContent = "Properties";
    root.appendChild(heading);

    const actionsRow = document.createElement("div");
    actionsRow.className = "flex flex-wrap items-center gap-x-3 gap-y-1";
    actionsRow.dataset.frontmatterActions = "true";

    const addBtn = document.createElement("button");
    addBtn.type = "button";
    addBtn.setAttribute("aria-label", "Add property");
    addBtn.className =
      "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
    addBtn.appendChild(createPlusIcon());
    const addLabel = document.createElement("span");
    addLabel.textContent = "Add property";
    addBtn.appendChild(addLabel);

    addBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      persistedDetailed.set(view.dom, true);
      if (!this.detailed) view.dispatch({ effects: setFrontmatterDetailed.of(true) });
      const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
      const existingDraft = activeRoot.querySelector<HTMLInputElement>(
        '[data-frontmatter-property-draft] input[data-frontmatter-field="key"]',
      );
      if (existingDraft) {
        existingDraft.focus();
        existingDraft.select?.();
        return;
      }
      const draftRow = createPropertyDraftRow(
        view,
        activeRoot,
        [],
        (nextKey, nextVal, focusKind) => {
          if (focusKind) pendingFocus.set(view, { kind: focusKind, key: nextKey });
          patchPropertyInView(view, "new", [nextKey], nextVal, true);
        },
        () => {
          if (!activeRoot.querySelector('[data-frontmatter-row]')) {
            activeRoot.querySelector('[data-frontmatter-header="true"]')?.remove();
          }
        },
      );
      activeRoot.appendChild(draftRow);
      ensureColumnHeader(activeRoot, draftRow);
      draftRow.querySelector<HTMLInputElement>('input[data-frontmatter-field="key"]')?.focus();
      view.requestMeasure();
    });
    addBtn.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
        e.preventDefault();
        exitToEditorBody(view);
      }
    });
    actionsRow.appendChild(addBtn);

    const addMetricBtn = document.createElement("button");
    addMetricBtn.type = "button";
    addMetricBtn.setAttribute("aria-label", "Add metric");
    addMetricBtn.setAttribute("data-testid", "editor-add-metric-note");
    addMetricBtn.className =
      "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
    addMetricBtn.appendChild(createPlusIcon());
    const addMetricLabel = document.createElement("span");
    addMetricLabel.textContent = "Add metric";
    addMetricBtn.appendChild(addMetricLabel);
    addMetricBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      persistedDetailed.set(view.dom, true);
      if (!this.detailed) view.dispatch({ effects: setFrontmatterDetailed.of(true) });
      const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
      const existing = activeRoot.querySelector<HTMLInputElement>("[data-frontmatter-metric-draft] input");
      if (existing) {
        existing.focus();
        return;
      }
      const referenceProvider = view.state.facet(frontmatterReferenceIndex)?.() ?? null;
      const draftRow = createMetricDraftRow(view, activeRoot, referenceProvider, (path, value) => {
        patchPropertyInView(view, "new", path, value, true);
      });
      activeRoot.appendChild(draftRow);
      ensureColumnHeader(activeRoot, draftRow);
      draftRow.querySelector("input")?.focus();
      view.requestMeasure();
    });
    actionsRow.appendChild(addMetricBtn);

    const addSummaryBtn = document.createElement("button");
    addSummaryBtn.type = "button";
    addSummaryBtn.setAttribute("aria-label", "Add summary");
    addSummaryBtn.setAttribute("data-testid", "editor-add-summary-note");
    addSummaryBtn.className =
      "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
    addSummaryBtn.appendChild(createPlusIcon());
    const addSummaryLabel = document.createElement("span");
    addSummaryLabel.textContent = "Add summary";
    addSummaryBtn.appendChild(addSummaryLabel);
    addSummaryBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      persistedDetailed.set(view.dom, true);
      if (!this.detailed) view.dispatch({ effects: setFrontmatterDetailed.of(true) });
      const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
      const existing = activeRoot.querySelector<HTMLInputElement>("[data-frontmatter-summary-draft] input");
      if (existing) {
        existing.focus();
        return;
      }
      const draftRow = createSummaryDraftRow(view, (path, value) => {
        patchPropertyInView(view, "new", path, value, true);
      });
      activeRoot.appendChild(draftRow);
      ensureColumnHeader(activeRoot, draftRow);
      draftRow.querySelector("input")?.focus();
      view.requestMeasure();
    });
    actionsRow.appendChild(addSummaryBtn);

    const addTagBtn = document.createElement("button");
    addTagBtn.type = "button";
    addTagBtn.setAttribute("aria-label", "Add tag");
    addTagBtn.className =
      "inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground px-1 py-1 max-lg:min-h-11 max-lg:px-2 cursor-pointer transition-colors select-none";
    addTagBtn.appendChild(createPlusIcon());
    const addTagLabel = document.createElement("span");
    addTagLabel.textContent = "Add tag";
    addTagBtn.appendChild(addTagLabel);

    addTagBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (!this.detailed) view.dispatch({ effects: setFrontmatterDetailed.of(true) });
      const activeRoot = view.dom.querySelector<HTMLElement>(".cm-frontmatter-preview") ?? root;
      const existingDraft = activeRoot.querySelector<HTMLInputElement>("[data-frontmatter-tag-draft] input");
      if (existingDraft) {
        existingDraft.focus();
        return;
      }
      // A note without a tag property gets a `category` one — the
      // tagged-resource classification the app reads back.
      const draftRow = createTagDraftRow(view, activeRoot, "category", (val) => {
        pendingFocus.set(view, { kind: "tag", key: "category" });
        patchPropertyInView(view, "new", ["category"], [val], true);
      });
      // The draft row is a table row too — it gets the same column labels.
      activeRoot.appendChild(draftRow);
      ensureColumnHeader(activeRoot, draftRow);
      draftRow.querySelector("input")?.focus();
      view.requestMeasure();
    });
    actionsRow.appendChild(addTagBtn);

    root.appendChild(actionsRow);
    return root;
  }

  destroy(dom: HTMLElement): void {
    widgetCleanup.get(dom)?.forEach((close) => close());
    widgetCleanup.delete(dom);
  }
}

function isFullDocReplacement(tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  let fullReplace = false;
  const startLen = tr.startState.doc.length;
  tr.changes.iterChangedRanges((fromA, toA, _fromB, toB) => {
    if (fromA === 0 && toA === startLen && (startLen > 0 || toB > 0)) {
      fullReplace = true;
    }
  });
  return fullReplace;
}

const referenceReloadVersion = StateField.define<number>({
  create: () => 0,
  update(version, tr) {
    return tr.effects.some((e) => e.is(referenceIndexReload)) || isFullDocReplacement(tr)
      ? version + 1
      : version;
  },
});

class RawYamlHeaderWidget extends WidgetType {
  constructor(readonly sectionId: string) {
    super();
  }

  eq(other: RawYamlHeaderWidget): boolean {
    return other.sectionId === this.sectionId;
  }

  toDOM(view: EditorView): HTMLElement {
    const bar = document.createElement("div");
    bar.className =
      "cm-frontmatter-yaml-header flex items-center justify-between gap-2 px-3 py-1.5 mb-1 rounded-t-md border border-border bg-muted/40 text-xs";
    bar.setAttribute("data-testid", "editor-property-yaml-header");

    const label = document.createElement("span");
    label.className = "font-mono text-xs text-muted-foreground select-none";
    label.textContent = "YAML Source";
    bar.appendChild(label);

    const actions = document.createElement("div");
    actions.className = "flex items-center gap-2";

    const hint = document.createElement("span");
    hint.className = "hidden sm:inline text-xs text-muted-foreground select-none";
    hint.textContent = "Esc or Ctrl+Enter to apply";
    actions.appendChild(hint);

    const doneBtn = document.createElement("button");
    doneBtn.type = "button";
    doneBtn.setAttribute("aria-label", "Done editing YAML");
    doneBtn.setAttribute("data-testid", "editor-property-close-yaml");
    doneBtn.className =
      "inline-flex items-center gap-1 rounded-md border border-border bg-background px-2.5 py-1 max-lg:min-h-11 text-xs font-medium text-foreground hover:bg-accent cursor-pointer transition-colors select-none";
    doneBtn.textContent = "Done";
    doneBtn.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });
    doneBtn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      view.dispatch({
        effects: setFrontmatterSource.of(false),
      });
      view.focus();
    });
    actions.appendChild(doneBtn);

    bar.appendChild(actions);
    return bar;
  }

  ignoreEvent(event: Event): boolean {
    return event.type === "mousedown" || event.type === "click";
  }
}

const EMPTY_BODY_PLACEHOLDER = "Write notes, cues, or workout blocks…";

function computeFrontmatterReplaceTo(state: EditorState, fmTo: number): number {
  const docLen = state.doc.length;
  if (fmTo >= docLen) return fmTo;
  if (fmTo + 1 < docLen && state.doc.sliceString(fmTo, fmTo + 2) === "\n\n") {
    return fmTo + 1;
  }
  return fmTo;
}

function isFrontmatterBodyEmpty(state: EditorState, fmTo: number): boolean {
  return state.doc.sliceString(fmTo).trim() === "";
}

type FrontmatterPanelSpec =
  | {
      mode: "raw";
      sectionId: string;
    }
  | {
      mode: "default";
      sectionId: string;
      rawContent: string;
      readOnly: boolean;
      detailed: boolean;
      debugMode: boolean;
      reloadVersion: number;
    }
  | {
      mode: "empty";
      detailed: boolean;
      reloadVersion: number;
    };

function resolveFrontmatterPanelSpec(state: EditorState): FrontmatterPanelSpec | null {
  const visible = state.facet(frontmatterVisibility);
  if (!visible) return null;
  const { sections } = state.field(sectionField);
  const fm = sections.find((s) => s.type === "frontmatter");
  const reloadVersion = state.field(referenceReloadVersion, false) ?? 0;

  if (fm) {
    const detailed = state.field(frontmatterDetailed);
    const selected = !state.readOnly && state.field(frontmatterSource);
    if (selected) {
      return { mode: "raw", sectionId: fm.id };
    }
    return {
      mode: "default",
      sectionId: fm.id,
      rawContent: state.doc.sliceString(fm.from, fm.to),
      readOnly: state.readOnly,
      detailed,
      debugMode: state.facet(frontmatterDebugMode),
      reloadVersion,
    };
  }

  if (!state.readOnly) {
    return {
      mode: "empty",
      detailed: state.field(frontmatterDetailed),
      reloadVersion,
    };
  }
  return null;
}

function frontmatterPanelSpecsEqual(
  a: FrontmatterPanelSpec | null,
  b: FrontmatterPanelSpec | null,
): boolean {
  if (a === b) return true;
  if (!a || !b || a.mode !== b.mode) return false;
  if (a.mode === "raw" && b.mode === "raw") {
    return a.sectionId === b.sectionId;
  }
  if (a.mode === "empty" && b.mode === "empty") {
    return a.detailed === b.detailed && a.reloadVersion === b.reloadVersion;
  }
  if (a.mode === "default" && b.mode === "default") {
    return (
      a.sectionId === b.sectionId &&
      a.rawContent === b.rawContent &&
      a.readOnly === b.readOnly &&
      a.detailed === b.detailed &&
      a.debugMode === b.debugMode &&
      a.reloadVersion === b.reloadVersion
    );
  }
  return false;
}

function renderFrontmatterPanelChild(view: EditorView, spec: FrontmatterPanelSpec): HTMLElement {
  if (spec.mode === "raw") {
    return new RawYamlHeaderWidget(spec.sectionId).toDOM(view);
  }
  if (spec.mode === "empty") {
    return new EmptyFrontmatterWidget(spec.detailed, spec.reloadVersion).toDOM(view);
  }
  return new DefaultFrontmatterWidget(
    spec.sectionId,
    spec.rawContent,
    spec.readOnly,
    spec.detailed,
    spec.debugMode,
    spec.reloadVersion,
  ).toDOM(view);
}

// Singleton panel constructor so CM6 never tears down/recreates the panel DOM
// across body edits or cursor moves (preserving focus, drafts, and popups).
function createFrontmatterPanel(view: EditorView): Panel {
  const dom = document.createElement("div");
  dom.className = "cm-frontmatter-panel";

  let currentSpec: FrontmatterPanelSpec | null = null;
  let currentChild: HTMLElement | null = null;

  const cleanupChild = () => {
    if (!currentChild) return;
    widgetCleanup.get(currentChild)?.forEach((close) => close());
    widgetCleanup.delete(currentChild);
    currentChild = null;
  };

  const applySpec = (nextSpec: FrontmatterPanelSpec | null) => {
    if (frontmatterPanelSpecsEqual(currentSpec, nextSpec)) return;
    cleanupChild();
    currentSpec = nextSpec;
    if (!nextSpec) {
      dom.replaceChildren();
      return;
    }
    const nextChild = renderFrontmatterPanelChild(view, nextSpec);
    currentChild = nextChild;
    dom.replaceChildren(nextChild);
  };

  applySpec(resolveFrontmatterPanelSpec(view.state));

  return {
    dom,
    top: true,
    update(update: ViewUpdate) {
      applySpec(resolveFrontmatterPanelSpec(update.state));
    },
    destroy() {
      cleanupChild();
      dom.replaceChildren();
    },
  };
}

const frontmatterPanelFacet = showPanel.compute(
  [
    sectionField,
    frontmatterDetailed,
    frontmatterSource,
    referenceReloadVersion,
    frontmatterVisibility,
    frontmatterDebugMode,
    EditorState.readOnly,
  ],
  (state) => (resolveFrontmatterPanelSpec(state) ? createFrontmatterPanel : null),
);

function buildFrontmatterDecos(state: EditorState): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  const { sections } = state.field(sectionField);

  const visible = state.facet(frontmatterVisibility);
  for (const section of sections) {
    if (section.type !== "frontmatter") continue;

    if (!visible) {
      const to = computeFrontmatterReplaceTo(state, section.to);
      builder.add(section.from, to, Decoration.replace({ block: true }));
      continue;
    }

    const selected = !state.readOnly && state.field(frontmatterSource);
    if (selected) {
      // Raw YAML editing stays inline inside `.cm-content`; header renders in the top panel.
      continue;
    }

    const replaceTo = computeFrontmatterReplaceTo(state, section.to);
    builder.add(section.from, replaceTo, Decoration.replace({ block: true }));

    // WW-276: CSS-only placeholder cue on the first empty body line (zero DOM text pollution).
    if (
      !state.readOnly &&
      isFrontmatterBodyEmpty(state, section.to) &&
      replaceTo < state.doc.length
    ) {
      const bodyLine = state.doc.lineAt(Math.min(replaceTo + 1, state.doc.length));
      if (bodyLine.from >= replaceTo) {
        builder.add(
          bodyLine.from,
          bodyLine.from,
          Decoration.line({
            attributes: {
              class: "cm-frontmatter-empty-body",
              "data-placeholder": EMPTY_BODY_PLACEHOLDER,
            },
          }),
        );
      }
    }
  }

  return builder.finish();
}

export const frontmatterPreviewField = StateField.define<DecorationSet>({
  create(state) {
    return buildFrontmatterDecos(state);
  },
  update(deco, tr) {
    if (
      tr.reconfigured ||
      tr.effects.some((e) => e.is(referenceIndexReload) || e.is(setFrontmatterDetailed) || e.is(setFrontmatterSource)) ||
      tr.startState.field(referenceReloadVersion, false) !== tr.state.field(referenceReloadVersion, false) ||
      tr.startState.field(frontmatterDetailed, false) !== tr.state.field(frontmatterDetailed, false) ||
      tr.startState.field(frontmatterSource, false) !== tr.state.field(frontmatterSource, false) ||
      tr.startState.readOnly !== tr.state.readOnly ||
      tr.startState.facet(frontmatterVisibility) !== tr.state.facet(frontmatterVisibility) ||
      tr.startState.facet(frontmatterDebugMode) !== tr.state.facet(frontmatterDebugMode)
    ) {
      return buildFrontmatterDecos(tr.state);
    }
    if (tr.docChanged) {
      const prevFm = tr.startState.field(sectionField, false)?.sections.find((s) => s.type === "frontmatter");
      const nextFm = tr.state.field(sectionField, false)?.sections.find((s) => s.type === "frontmatter");
      if (
        prevFm &&
        nextFm &&
        prevFm.id === nextFm.id &&
        prevFm.from === nextFm.from &&
        prevFm.to === nextFm.to &&
        !tr.changes.touchesRange(0, prevFm.to) &&
        isFrontmatterBodyEmpty(tr.startState, prevFm.to) === isFrontmatterBodyEmpty(tr.state, nextFm.to) &&
        computeFrontmatterReplaceTo(tr.startState, prevFm.to) === computeFrontmatterReplaceTo(tr.state, nextFm.to)
      ) {
        return deco;
      }
      if (!prevFm && !nextFm) {
        return deco;
      }
      return buildFrontmatterDecos(tr.state);
    }
    return deco;
  },
  provide: (f) => [
    EditorView.decorations.from(f),
    EditorView.atomicRanges.of((view) => view.state.field(f)),
  ],
});
const frontmatterDetailSync = EditorView.updateListener.of((update) => {
  const current = update.state.field(frontmatterDetailed);
  const prev = update.startState.field(frontmatterDetailed);
  if (current !== prev) {
    if (update.transactions.some((tr) => tr.effects.some((e) => e.is(setFrontmatterDetailed)))) {
      persistedDetailed.set(update.view.dom, current);
    } else if (persistedDetailed.get(update.view.dom) === true && !current) {
      queueMicrotask(() => {
        if (!update.view.state.field(frontmatterDetailed)) {
          update.view.dispatch({ effects: setFrontmatterDetailed.of(true) });
        }
      });
    }
  } else if (persistedDetailed.get(update.view.dom) === true && !current) {
    queueMicrotask(() => {
      if (!update.view.state.field(frontmatterDetailed)) {
        update.view.dispatch({ effects: setFrontmatterDetailed.of(true) });
      }
    });
  }
});

// ponytail: Mod-; shortcut and ArrowUp bridge between body and frontmatter; add multi-selection or vim-mode commands when requested.
export const frontmatterKeymap = Prec.highest(
  keymap.of([
    {
      key: "Escape",
      run(view) {
        if (view.state.readOnly) return false;
        if (!view.state.field(frontmatterSource, false)) return false;
        view.dispatch({ effects: setFrontmatterSource.of(false) });
        return true;
      },
    },
    {
      key: "Mod-Enter",
      run(view) {
        if (view.state.readOnly) return false;
        if (!view.state.field(frontmatterSource, false)) return false;
        view.dispatch({ effects: setFrontmatterSource.of(false) });
        return true;
      },
    },
    {
      key: "Mod-;",
      run(view) {
        if (view.state.readOnly) return false;
        triggerAddOrEditProperty(view);
        return true;
      },
    },
    {
      key: "ArrowUp",
      run(view) {
        if (view.state.readOnly) return false;
        if (view.state.field(frontmatterSource)) return false;
        if (!view.state.facet(frontmatterVisibility)) return false;

        const { head } = view.state.selection.main;
        const { sections } = view.state.field(sectionField);
        const fm = sections.find((s) => s.type === "frontmatter");
        if (!fm) return false;

        const cursorLine = view.state.doc.lineAt(head);
        const replaceTo = computeFrontmatterReplaceTo(view.state, fm.to);
        const firstBodyLine = view.state.doc.lineAt(Math.min(replaceTo + 1, view.state.doc.length));
        if (cursorLine.number > firstBodyLine.number) return false;

        const allInputs = view.dom.querySelectorAll<HTMLInputElement>(
          '.cm-frontmatter-preview input[data-frontmatter-field]:not([disabled])',
        );
        if (allInputs.length === 0) {
          const addBtn = view.dom.querySelector<HTMLButtonElement>(
            '.cm-frontmatter-preview button[aria-label="Add property"]',
          );
          if (addBtn) {
            addBtn.focus();
            return true;
          }
          const detailsBtn = view.dom.querySelector<HTMLButtonElement>(
            '.cm-frontmatter-preview button[aria-label="Show property details"]',
          );
          if (detailsBtn) {
            detailsBtn.focus();
            return true;
          }
          return false;
        }
        const target = allInputs[allInputs.length - 1];
        target.focus();
        target.select?.();
        return true;
      },
    },
  ]),
);

const frontmatterBodyClick = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (view.state.readOnly) return false;
    if (view.state.field(frontmatterSource)) return false;
    if (!view.state.facet(frontmatterVisibility)) return false;
    const target = event.target;
    if (!(target instanceof Node)) return false;
    if (target instanceof Element && target.closest('.cm-frontmatter-preview')) return false;

    const { sections } = view.state.field(sectionField);
    const fm = sections.find((s) => s.type === 'frontmatter');
    if (!fm) return false;

    const anchor = resolveFrontmatterBodyAnchor(view.state);
    if (anchor.needsAppend) {
      event.preventDefault();
      view.dispatch({
        changes: { from: fm.to, insert: '\n\n' },
        selection: { anchor: anchor.pos },
        scrollIntoView: true,
      });
      view.focus();
      return true;
    }

    const bodyIsEmpty = view.state.doc.sliceString(fm.to).trim() === '';
    const selectionTrapped = view.state.selection.main.head <= fm.to;
    const clickedOutsideLine = target === view.contentDOM || target === view.scrollDOM;
    let clickedPos: number | null = null;
    if (!bodyIsEmpty && !(selectionTrapped && clickedOutsideLine) && typeof event.clientX === 'number' && typeof event.clientY === 'number') {
      try {
        clickedPos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      } catch {
        clickedPos = null;
      }
    }

    if (bodyIsEmpty || (clickedPos !== null && clickedPos <= fm.to) || (selectionTrapped && clickedOutsideLine)) {
      event.preventDefault();
      view.dispatch({
        selection: { anchor: anchor.pos },
        scrollIntoView: true,
      });
      view.focus();
      return true;
    }
    return false;
  },
});

const frontmatterBodyFocus = EditorView.domEventHandlers({
  focus(event, view) {
    if (view.state.readOnly) return false;
    if (view.state.field(frontmatterSource)) return false;
    if (!view.state.facet(frontmatterVisibility)) return false;
    const target = event.target;
    if (target instanceof Element && target.closest('.cm-frontmatter-preview')) return false;

    const { sections } = view.state.field(sectionField);
    const fm = sections.find((s) => s.type === 'frontmatter');
    if (!fm) return false;
    if (view.state.selection.main.head > fm.to) return false;

    const anchor = resolveFrontmatterBodyAnchor(view.state);
    if (anchor.needsAppend) {
      view.dispatch({
        changes: { from: fm.to, insert: '\n\n' },
        selection: { anchor: anchor.pos },
        scrollIntoView: true,
      });
    } else {
      view.dispatch({
        selection: { anchor: anchor.pos },
        scrollIntoView: true,
      });
    }
    return false;
  },
});

const frontmatterBodyTheme = EditorView.theme({
  '&.cm-editor > .cm-panels.cm-panels-top': {
    position: 'static',
    zIndex: 'auto',
    backgroundColor: 'transparent',
    borderBottom: 'none',
    color: 'inherit',
  },
  '.cm-frontmatter-panel': {
    backgroundColor: 'transparent',
  },
  '.cm-frontmatter-empty-body': {
    position: 'relative',
    minHeight: '1.5em',
  },
  '.cm-frontmatter-empty-body::before': {
    content: 'attr(data-placeholder)',
    color: 'hsl(var(--muted-foreground) / 0.65)',
    pointerEvents: 'none',
    position: 'absolute',
    left: '0',
    top: '0',
    fontStyle: 'normal',
  },
});

export const frontmatterPreview: Extension = [
  referenceReloadVersion,
  frontmatterDetailed,
  frontmatterSource,
  frontmatterPanelFacet,
  frontmatterPreviewField,
  frontmatterDetailSync,
  frontmatterKeymap,
  frontmatterBodyClick,
  frontmatterBodyFocus,
  frontmatterBodyTheme,
];
