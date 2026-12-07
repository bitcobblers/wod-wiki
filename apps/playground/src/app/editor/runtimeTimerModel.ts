import {
  createParser,
  extractPropertyRulesFromMeta,
  extractTagPropertyRules,
  resolvePropertyDashboardWidgets,
  resolveEntityScope,
  type PropertyRuleInput,
  type StackedDashboardWidgetDescriptor,
  type RuntimeStackOptions,
  type IOutputStatement,
  type INowProvider,
  type TagIndex,
} from '@bitcobblers/wod-wiki-engine';
import { RuntimeFactory, createCompiler, wallClockNow } from '@bitcobblers/wod-wiki-engine';
import {
  bundledEfforts,
  EffortResolver,
  InMemoryEffortRegistry,
} from '@bitcobblers/wod-wiki-lang';
import { parseFrontmatter } from '@bitcobblers/wod-wiki-wql';
import { runtimeFactory } from '@/hooks/useRuntimeFactory';
import {
  buildEffectiveReferenceIndex,
  getBlockScopedCatalog,
  setBlockScopedCatalog,
} from '@/services/runCapture';
import { getScopedTagIndex } from '@/app/editor/noteEditorServices';
import { getTagIndex } from '@/services/tags/tagCatalogue';
import type { IScriptRuntime } from '@/hooks/useRuntimeTimer';
import { extractTypedFrontmatterTags } from '@/lib/frontmatter';
import type { ScriptBlock, Sessions } from '@/components/Editor/types';
import { toStoredOutputStatement } from '@/components/Editor/types';

const factory = runtimeFactory;
const preparedBlocks = new WeakSet();

export function prepareRuntimeBlock(block: ScriptBlock): ScriptBlock & { statements: NonNullable<ScriptBlock['statements']> } {
  // Parse at Run time, not only at editor render time. The tag catalogue can
  // finish loading after the block was first parsed; reusing those statements
  // would leave inline #tag references as inert custom annotations forever.
  // When `captureRun` resolved a Notebook-scoped catalog, preserve its scoped
  // tag and reference resolution across re-parse.
  const scoped = getBlockScopedCatalog(block);
  const effectiveTags = scoped && scoped.tags.length > 0 ? scoped.tagIndex : getTagIndex();
  const effectiveReferences = scoped ? buildEffectiveReferenceIndex(scoped) : undefined;
  const parser = createParser({
    tags: effectiveTags,
    ...(effectiveReferences ? { references: effectiveReferences } : {}),
  });
  const prepared = { ...block, statements: parser.read(block.content, block.sport).statements };
  preparedBlocks.add(prepared);
  if (scoped) {
    setBlockScopedCatalog(prepared, scoped);
  }
  return prepared;
}

export {
  extractMarkdownHeadingLine,
  findHeadingBeforeDocumentItem,
  requestUnifiedSessionStop,
  resolveWorkoutRunIdentity,
  type WorkoutRunIdentity,
} from './SessionRunHost';

/**
 * The note frontmatter's `metrics.*` / `summaries.*` rules as Property Rule
 * inputs for the analytics engine — empty when the note declares none.
 * Shared by the Run panel runtime and the workbench lifecycle so both run
 * surfaces feed the same rules to the Metric Shake-Out Queue.
 */
export function notePropertySourcesFromContent(noteContent?: string): PropertyRuleInput[] {
  if (!noteContent || !noteContent.trimStart().startsWith('---')) return [];
  const { meta } = parseFrontmatter(noteContent);
  const noteSource = extractPropertyRulesFromMeta(meta, 'note', 'note-frontmatter');
  if (
    Object.keys(noteSource.metrics ?? {}).length > 0 ||
    Object.keys(noteSource.summaries ?? {}).length > 0 ||
    Object.keys(noteSource.widgets ?? {}).length > 0
  ) {
    return [noteSource];
  }
  return [];
}

const KNOWN_FRONTMATTER_TAG_KEYS = [
  'tags',
  'category',
  'domain',
  'format',
  'equipment',
  'quality',
  'intent',
  'discipline',
  'intensity',
  'sound',
] as const;

export interface ResolvedNotePropertyStack {
  readonly activeTags: string[];
  readonly propertySources: PropertyRuleInput[];
  readonly dashboardWidgets: StackedDashboardWidgetDescriptor[];
}

/**
 * Resolve the complete Property Note stack (`note > tag > effort > equipment > category`)
 * for a Note's raw content, returning active tag slugs, `PropertyRuleInput[]` for
 * the Metric Shake-Out Queue, and bound `StackedDashboardWidgetDescriptor[]`
 * contributed by stacked Tags and Summary Metrics.
 */
export function resolveNotePropertyStack(
  noteContent?: string,
  options: { noteId?: string; scopeFilter?: string; tags?: TagIndex } = {},
): ResolvedNotePropertyStack {
  const tags = options.tags ?? getScopedTagIndex();
  const propertySources: PropertyRuleInput[] = [];
  const activeTags: string[] = [];
  if (noteContent && noteContent.trimStart().startsWith('---')) {
    propertySources.push(...notePropertySourcesFromContent(noteContent));
    const authoredTags = extractTypedFrontmatterTags(noteContent, [...KNOWN_FRONTMATTER_TAG_KEYS]);
    for (const authoredTag of authoredTags) {
      const slug = authoredTag.label.trim();
      if (slug && tags.resolve(slug) && !activeTags.includes(slug)) activeTags.push(slug);
    }
  }
  const tagRules = extractTagPropertyRules(tags, activeTags);
  const allSources = [...propertySources, ...tagRules];
  const scopeFilter = options.scopeFilter
    ?? (options.noteId ? resolveEntityScope({ noteId: options.noteId, rawContent: noteContent }).scopeFilter : undefined);
  const dashboardWidgets = resolvePropertyDashboardWidgets(allSources, { scopeFilter });
  return {
    activeTags,
    propertySources,
    dashboardWidgets,
  };
}

export interface ResumeNowProvider extends INowProvider {
  /** Advance frozen replay timestamp forward by `deltaMs` (capped by caller). */
  setMs: (ms: number) => void;
  /** Switch from frozen replay timestamps to the underlying live wall clock. */
  unfreeze: () => void;
}

/**
 * Create a mutable `INowProvider` for mid-run reload recovery (WW-142).
 * Starts frozen at `baseNowMs - initialElapsedMs` so replayed segments record
 * authentic historical `TimeSpan`s and analytics (`MET-min`, `Session Load`),
 * then switches cleanly to the live clock once replay reaches the active step.
 */
export function createResumeNowProvider(initialElapsedMs: number): ResumeNowProvider {
  const baseProvider: INowProvider =
    (typeof window !== 'undefined' ? window.__wod_runtimeNowProvider?.() : undefined) ?? wallClockNow;
  const targetNowMs = baseProvider.nowMs();
  let frozen = true;
  let currentMs = targetNowMs - Math.max(0, initialElapsedMs);
  return {
    nowMs: () => (frozen ? currentMs : baseProvider.nowMs()),
    now: () => (frozen ? new Date(currentMs) : baseProvider.now()),
    setMs: (ms: number) => {
      currentMs = ms;
    },
    unfreeze: () => {
      frozen = false;
    },
  };
}

export function createRuntimeForBlock(
  block: ScriptBlock,
  noteContent?: string,
  nowProvider?: INowProvider,
): IScriptRuntime | null {
  const scoped = getBlockScopedCatalog(block);
  const tags = scoped && scoped.tags.length > 0 ? scoped.tagIndex : getTagIndex();
  const { activeTags, propertySources } = resolveNotePropertyStack(noteContent, { tags });
  const effortResolver = scoped
    ? (() => {
        const registry = new InMemoryEffortRegistry();
        registry.seed(bundledEfforts);
        registry.seed(scoped.efforts);
        return new EffortResolver(registry);
      })()
    : undefined;
  const references = scoped ? buildEffectiveReferenceIndex(scoped) : undefined;
  const options: RuntimeStackOptions = {
    analyticsOptions: {
      tags,
      activeTags,
      propertySources,
      ...(effortResolver ? { effortResolver } : {}),
      ...(references ? { references } : {}),
    },
  };
  // Preserve pre-run wizard mutations (`Choice` / `?` target resolution) when
  // `block` was already run-time-parsed via `prepareRuntimeBlock(block)`.
  const runBlock = preparedBlocks.has(block) && block.statements ? block : prepareRuntimeBlock(block);
  const activeFactory = nowProvider ? new RuntimeFactory(createCompiler(), nowProvider) : factory;
  return activeFactory.createRuntime(runBlock, options) ?? null;
}

export function buildSessions(
  outputs: readonly IOutputStatement[],
  options: {
    readonly startTime?: number;
    readonly elapsedTime: number;
    readonly completed: boolean;
    readonly now: INowProvider;
  },
): Sessions {
  return {
    startTime: options.startTime ?? options.now.nowMs(),
    endTime: options.now.nowMs(),
    duration: options.elapsedTime,
    completed: options.completed,
    logs: outputs.map(toStoredOutputStatement),
  };
}

export function countSegmentOutputs(outputs: readonly IOutputStatement[]): number {
  return outputs.filter((output) => output.outputType === 'segment').length;
}
