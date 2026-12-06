/**
 * Markdown codec for declarative runtime scenarios (`fixtures/runtime/*.md`).
 *
 * Format:
 *   ---
 *   title: "Basic EMOM — 3 Rounds"
 *   dialect: time          # optional ('time' | 'log', default 'time')
 *   sport: crossfit        # optional
 *   tags: strength, barbell # optional
 *   vo2max: 50             # optional userProfile.vo2max
 *   ---
 *
 *   Optional description prose.
 *
 *   ## Properties          # optional Property Note rules
 *
 *   ### note: note-frontmatter
 *   - metrics.work: reps * resistance
 *
 *   ## Script
 *
 *   ```wod
 *   (3) :60 EMOM
 *     5 Pullups
 *   ```
 *
 *   ## Timeline
 *
 *   ### 0. start — Initial waiting state
 *   - depth: 2
 *   - stack: SessionRoot > WaitingToStart
 *
 *   ### 1. next — Start EMOM
 *   - top: Effort
 *   - round: EMOM 1/3
 *
 *   ### 2. tick 1:00 — R1 expires
 *   - round: EMOM 2/3
 *   - assert: segments[effort="Pullups" round=1].rep == 5
 *
 *   ## Assertions          # optional scenario-level trace assertions (alias: ## Metrics)
 *
 *   - invariants
 *   - summary["Total Reps"] == 15 reps
 */

import type { PropertyRuleInput, PropertySourceLayer } from '../analytics/calc/shakeOutQueue';
import { FixtureSyntaxError } from '../parser-fixture/metricLine';
import type {
  SessionExecutionStatus,
  SessionVisualPolarity,
} from '../runtime/projection/SessionClockProjection';
import type {
  RoundExpectation,
  RuntimeScenario,
  RuntimeScenarioAction,
  RuntimeScenarioDialect,
  RuntimeScenarioStep,
  RuntimeStepExpectation,
} from './types';

const FRONTMATTER_KEYS: Record<string, true> = {
  title: true,
  sport: true,
  description: true,
  dialect: true,
  tags: true,
  vo2max: true,
};

const VALID_DIALECTS = new Set<RuntimeScenarioDialect>(['time', 'log']);

const VALID_PROPERTY_LAYERS = new Set<Exclude<PropertySourceLayer, 'statement'>>([
  'tag',
  'effort',
  'equipment',
  'note',
  'category',
]);

const VALID_POLARITIES = new Set<SessionVisualPolarity>([
  'work',
  'rest',
  'final5',
  'paused',
  'overrun',
]);

const VALID_STATUSES = new Set<SessionExecutionStatus>([
  'idle',
  'running',
  'paused',
  'completed',
]);

/**
 * Parse a human-friendly duration token into milliseconds.
 * Accepts: `500ms`, `30s`, `60s`, `1m`, `1:00`, `2:30`, `1:02:03`, `:45`.
 */
export function parseDurationToken(raw: string): number {
  const token = raw.trim();
  const msMatch = token.match(/^(\d+(?:\.\d+)?)ms$/i);
  if (msMatch) return Math.round(Number(msMatch[1]));

  const sMatch = token.match(/^(\d+(?:\.\d+)?)s$/i);
  if (sMatch) return Math.round(Number(sMatch[1]) * 1000);

  const mMatch = token.match(/^(\d+(?:\.\d+)?)m$/i);
  if (mMatch) return Math.round(Number(mMatch[1]) * 60_000);

  const colonMatch = token.match(/^(\d*):(\d{2})(?::(\d{2}))?$/);
  if (colonMatch) {
    if (colonMatch[3] !== undefined) {
      const h = Number(colonMatch[1] || '0');
      const m = Number(colonMatch[2]);
      const s = Number(colonMatch[3]);
      return (h * 3600 + m * 60 + s) * 1000;
    }
    const m = Number(colonMatch[1] || '0');
    const s = Number(colonMatch[2]);
    return (m * 60 + s) * 1000;
  }

  throw new FixtureSyntaxError(`invalid duration token "${raw}" (expected e.g. 500ms, 30s, 1:00, 1m)`);
}

/**
 * Format milliseconds into a compact human-readable duration token.
 */
export function formatDurationToken(ms: number): string {
  if (ms < 0) return `-${formatDurationToken(-ms)}`;
  if (ms === 0) return '0s';
  if (ms % 1000 !== 0) return `${ms}ms`;
  const totalSeconds = Math.floor(ms / 1000);
  if (totalSeconds < 60) return `${totalSeconds}s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatActionToken(action: RuntimeScenarioAction): string {
  switch (action.kind) {
    case 'start':
      return 'start';
    case 'next':
      return 'next';
    case 'pause':
      return 'pause';
    case 'resume':
      return 'resume';
    case 'abort':
      return 'abort';
    case 'finalize':
      return 'finalize';
    case 'tick':
      return `tick ${formatDurationToken(action.ms)}`;
    case 'advance':
      return `advance ${formatDurationToken(action.ms)}`;
    case 'event':
      return `event ${action.name}`;
  }
}

export function parseActionToken(raw: string): RuntimeScenarioAction {
  const token = raw.trim();
  const lower = token.toLowerCase();
  if (lower === 'start') return { kind: 'start' };
  if (lower === 'next') return { kind: 'next' };
  if (lower === 'pause') return { kind: 'pause' };
  if (lower === 'resume') return { kind: 'resume' };
  if (lower === 'abort') return { kind: 'abort' };
  if (lower === 'finalize') return { kind: 'finalize' };

  const tickMatch = token.match(/^tick\s+(.+)$/i);
  if (tickMatch) {
    return { kind: 'tick', ms: parseDurationToken(tickMatch[1]!) };
  }

  const advanceMatch = token.match(/^advance\s+(.+)$/i);
  if (advanceMatch) {
    return { kind: 'advance', ms: parseDurationToken(advanceMatch[1]!) };
  }

  const eventMatch = token.match(/^event\s+(\S+)$/i);
  if (eventMatch) {
    return { kind: 'event', name: eventMatch[1]! };
  }

  throw new FixtureSyntaxError(
    `unknown step action "${raw}" (expected start, next, pause, resume, abort, finalize, tick <dur>, advance <dur>, or event <name>)`,
  );
}

function parseRoundExpectation(raw: string): RoundExpectation {
  const trimmed = raw.trim();
  // Format: `[BlockType] current[/total]`
  const m = trimmed.match(/^(?:([A-Za-z][A-Za-z0-9_-]*)\s+)?(\d+)(?:\/(\d+))?$/);
  if (!m) {
    throw new FixtureSyntaxError(`invalid round expectation "${raw}" (expected e.g. "EMOM 2/3" or "2/3")`);
  }
  const result: RoundExpectation = {
    current: Number(m[2]),
  };
  if (m[1]) result.blockType = m[1];
  if (m[3] !== undefined) result.total = Number(m[3]);
  return result;
}

function formatRoundExpectation(round: RoundExpectation): string {
  const counts = round.total !== undefined ? `${round.current}/${round.total}` : `${round.current}`;
  return round.blockType ? `${round.blockType} ${counts}` : counts;
}

interface MutablePropertyRule {
  layer: Exclude<PropertySourceLayer, 'statement'>;
  sourceSlug: string;
  metrics?: Record<string, string | number>;
  summaries?: Record<string, string>;
  widgets?: Record<string, string>;
}

function parsePropertiesSection(
  lines: string[],
  at: (place: string, detail: string) => never,
): PropertyRuleInput[] {
  const rules: MutablePropertyRule[] = [];
  let current: MutablePropertyRule | null = null;

  const ensureCurrent = (): MutablePropertyRule => {
    if (!current) {
      current = { layer: 'note', sourceSlug: 'note-frontmatter' };
      rules.push(current);
    }
    return current;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('<!--')) continue;

    const headingMatch = line.match(/^###\s+([a-zA-Z]+):\s*(.+)$/);
    if (headingMatch) {
      const layer = headingMatch[1]!.trim() as Exclude<PropertySourceLayer, 'statement'>;
      const sourceSlug = headingMatch[2]!.trim();
      if (!VALID_PROPERTY_LAYERS.has(layer)) {
        at('Properties', `invalid property layer "${layer}"`);
      }
      current = { layer, sourceSlug };
      rules.push(current);
      continue;
    }

    const bulletMatch = line.match(/^-\s+(metrics|summaries|widgets)\.([a-zA-Z0-9_.-]+):\s*(.+)$/);
    if (bulletMatch) {
      const bucket = bulletMatch[1]! as 'metrics' | 'summaries' | 'widgets';
      const key = bulletMatch[2]!.trim();
      const val = bulletMatch[3]!.trim();
      const rule = ensureCurrent();
      if (bucket === 'metrics') {
        rule.metrics = rule.metrics ?? {};
        rule.metrics[key] = /^-?\d+(?:\.\d+)?$/.test(val) ? Number(val) : val;
      } else if (bucket === 'summaries') {
        rule.summaries = rule.summaries ?? {};
        rule.summaries[key] = val;
      } else {
        rule.widgets = rule.widgets ?? {};
        rule.widgets[key] = val;
      }
      continue;
    }

    at('Properties', `unexpected line "${line}"`);
  }

  return rules;
}

function parseAssertionsSection(
  lines: string[],
  at: (place: string, detail: string) => never,
): string[] {
  const assertions: string[] = [];
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('<!--')) continue;
    const m = line.match(/^-\s+(.+)$/);
    if (!m) {
      at('Assertions', `expected bullet "- <assertion>", got "${line}"`);
    }
    assertions.push(m[1]!.trim());
  }
  return assertions;
}

/**
 * Parse a runtime scenario `.md` file into a structured {@link RuntimeScenario}.
 */
export function parseRuntimeScenarioMarkdown(raw: string, file = '<inline>'): RuntimeScenario {
  const at = (place: string, detail: string): never => {
    throw new FixtureSyntaxError(`${file} [${place}]: ${detail}`);
  };

  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== '---') {
    at('frontmatter', 'file must start with a --- frontmatter block');
  }

  const meta: Record<string, string> = {};
  let i = 1;
  for (; i < lines.length; i++) {
    if (lines[i] === '---') break;
    const m = lines[i]!.match(/^([a-zA-Z0-9]+):\s*(.*)$/);
    if (!m) {
      return at('frontmatter', `line ${i + 1} is not a flat "key: value" entry`);
    }
    if (!FRONTMATTER_KEYS[m[1]!]) {
      return at('frontmatter', `unknown key "${m[1]}" (known: ${Object.keys(FRONTMATTER_KEYS).join(', ')})`);
    }
    meta[m[1]!] = m[2]!.replace(/^"|"$/g, '');
  }
  if (i >= lines.length || lines[i] !== '---') {
    at('frontmatter', 'unterminated --- frontmatter block');
  }
  if (!meta.title) {
    at('frontmatter', 'title is required');
  }

  let dialect: RuntimeScenarioDialect | undefined;
  if (meta.dialect) {
    if (!VALID_DIALECTS.has(meta.dialect as RuntimeScenarioDialect)) {
      at('frontmatter', `invalid dialect "${meta.dialect}" (expected "time" or "log")`);
    }
    dialect = meta.dialect as RuntimeScenarioDialect;
  }

  let tags: string[] | undefined;
  if (meta.tags) {
    const parsedTags = meta.tags
      .replace(/^\[|\]$/g, '')
      .split(',')
      .map((t) => t.trim().replace(/^"|"$/g, ''))
      .filter(Boolean);
    if (parsedTags.length > 0) tags = parsedTags;
  }

  let userProfile: { vo2max?: number } | undefined;
  if (meta.vo2max) {
    const n = Number(meta.vo2max);
    if (!Number.isFinite(n) || n <= 0) {
      at('frontmatter', `invalid vo2max "${meta.vo2max}"`);
    }
    userProfile = { vo2max: n };
  }

  // Locate ## sections
  const sections: Array<{ name: string; start: number }> = [];
  for (let l = i + 1; l < lines.length; l++) {
    const h = lines[l]!.match(/^##\s+(.+)$/);
    if (h) sections.push({ name: h[1]!.trim(), start: l });
  }

  const scriptIdx = sections.findIndex((s) => s.name === 'Script');
  if (scriptIdx === -1) {
    at('anatomy', 'required section "## Script" is missing');
  }
  const timelineIdx = sections.findIndex((s) => s.name === 'Timeline');
  if (timelineIdx === -1) {
    at('anatomy', 'required section "## Timeline" is missing');
  }

  const sliceSection = (idx: number): string[] => {
    const start = sections[idx]!.start + 1;
    const end = idx + 1 < sections.length ? sections[idx + 1]!.start : lines.length;
    return lines.slice(start, end);
  };

  // Optional description between frontmatter and first section
  const preambleEnd = sections[0]?.start ?? lines.length;
  const preamble = lines.slice(i + 1, preambleEnd).join('\n').trim();
  const description = meta.description || preamble || undefined;

  // Optional ## Properties
  const propertiesIdx = sections.findIndex((s) => s.name === 'Properties');
  const propertySources =
    propertiesIdx !== -1 ? parsePropertiesSection(sliceSection(propertiesIdx), at) : undefined;

  // Extract fenced script from ## Script
  const scriptLines = sliceSection(scriptIdx);
  let fenceStart = -1;
  let fenceEnd = -1;
  let fenceLang = '';
  for (let l = 0; l < scriptLines.length; l++) {
    const openMatch = scriptLines[l]!.trim().match(/^```(wod|time|log|whiteboard)?\s*$/);
    if (fenceStart === -1 && openMatch) {
      fenceStart = l + 1;
      fenceLang = openMatch[1] ?? '';
      continue;
    }
    if (fenceStart !== -1 && /^```\s*$/.test(scriptLines[l]!.trim())) {
      fenceEnd = l;
      break;
    }
  }
  if (fenceStart === -1 || fenceEnd === -1) {
    at('Script', 'expected a fenced ```wod / ```time / ```log code block');
  }
  if (!dialect && fenceLang === 'log') {
    dialect = 'log';
  }
  const script = scriptLines.slice(fenceStart, fenceEnd).join('\n');

  // Parse ### headings inside ## Timeline
  const timelineLines = sliceSection(timelineIdx);
  const steps: RuntimeScenarioStep[] = [];
  let currentStep: RuntimeScenarioStep | null = null;

  for (let l = 0; l < timelineLines.length; l++) {
    const line = timelineLines[l]!.trim();
    if (!line || line.startsWith('<!--')) continue;

    const headingMatch = line.match(/^###\s+(?:\d+\.\s+)?(.+)$/);
    if (headingMatch) {
      const headerBody = headingMatch[1]!.trim();
      // Split optional note separated by ` — ` or ` -- `
      const noteSplit = headerBody.split(/\s+(?:—|--)\s+/);
      const actionPart = noteSplit[0]!.trim();
      const notePart = noteSplit.slice(1).join(' — ').trim() || undefined;
      const action = parseActionToken(actionPart);
      currentStep = { action, ...(notePart ? { note: notePart } : {}) };
      steps.push(currentStep);
      continue;
    }

    const bulletMatch = line.match(/^-\s+([a-zA-Z]+):\s*(.+)$/);
    if (bulletMatch) {
      if (!currentStep) {
        return at('Timeline', `expectation "${line}" appeared before any ### step heading`);
      }
      const key = bulletMatch[1]!.trim();
      const val = bulletMatch[2]!.trim();
      const exp: RuntimeStepExpectation = currentStep.expect ?? {};

      switch (key) {
        case 'depth': {
          const n = Number(val);
          if (!Number.isInteger(n) || n < 0) at('Timeline', `invalid depth "${val}"`);
          exp.depth = n;
          break;
        }
        case 'stack': {
          if (val === '(empty)' || val === 'empty' || val === 'none') {
            exp.stack = [];
          } else {
            exp.stack = val.split('>').map((s) => s.trim()).filter(Boolean);
          }
          break;
        }
        case 'top': {
          exp.top = val;
          break;
        }
        case 'round': {
          exp.round = parseRoundExpectation(val);
          break;
        }
        case 'polarity': {
          if (!VALID_POLARITIES.has(val as SessionVisualPolarity)) {
            at('Timeline', `invalid polarity "${val}"`);
          }
          exp.polarity = val as SessionVisualPolarity;
          break;
        }
        case 'status': {
          if (!VALID_STATUSES.has(val as SessionExecutionStatus)) {
            at('Timeline', `invalid status "${val}"`);
          }
          exp.status = val as SessionExecutionStatus;
          break;
        }
        case 'clock':
        case 'clockMs': {
          exp.clockMs = /^\d+$/.test(val) ? Number(val) : parseDurationToken(val);
          break;
        }
        case 'outputsAdded': {
          const n = Number(val);
          if (!Number.isInteger(n) || n < 0) at('Timeline', `invalid outputsAdded "${val}"`);
          exp.outputsAdded = n;
          break;
        }
        case 'popReason': {
          exp.popReason = val;
          break;
        }
        case 'assert': {
          exp.assertions = exp.assertions ?? [];
          exp.assertions.push(val);
          break;
        }
        default:
          at('Timeline', `unknown expectation key "${key}"`);
      }
      currentStep.expect = exp;
      continue;
    }

    at('Timeline', `unexpected line "${line}"`);
  }

  // Optional ## Assertions or ## Metrics section
  const assertionsIdx = sections.findIndex((s) => s.name === 'Assertions' || s.name === 'Metrics');
  const assertions =
    assertionsIdx !== -1 ? parseAssertionsSection(sliceSection(assertionsIdx), at) : undefined;

  return {
    title: meta.title,
    ...(description ? { description } : {}),
    ...(dialect ? { dialect } : {}),
    ...(meta.sport ? { sport: meta.sport } : {}),
    ...(tags ? { tags } : {}),
    ...(propertySources && propertySources.length > 0 ? { propertySources } : {}),
    ...(userProfile ? { userProfile } : {}),
    script,
    steps,
    ...(assertions && assertions.length > 0 ? { assertions } : {}),
  };
}

/**
 * Serialize a {@link RuntimeScenario} to clean, git-diffable Markdown.
 */
export function formatRuntimeScenarioMarkdown(scenario: RuntimeScenario): string {
  const out: string[] = [];
  out.push('---');
  out.push(`title: "${scenario.title.replace(/"/g, '\\"')}"`);
  if (scenario.dialect) out.push(`dialect: ${scenario.dialect}`);
  if (scenario.sport) out.push(`sport: ${scenario.sport}`);
  if (scenario.tags && scenario.tags.length > 0) out.push(`tags: ${scenario.tags.join(', ')}`);
  if (scenario.userProfile?.vo2max !== undefined) out.push(`vo2max: ${scenario.userProfile.vo2max}`);
  out.push('---');

  if (scenario.description) {
    out.push('');
    out.push(scenario.description.trim());
  }

  if (scenario.propertySources && scenario.propertySources.length > 0) {
    out.push('');
    out.push('## Properties');
    for (const source of scenario.propertySources) {
      out.push('');
      out.push(`### ${source.layer}: ${source.sourceSlug}`);
      if (source.metrics) {
        for (const [k, v] of Object.entries(source.metrics)) {
          out.push(`- metrics.${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`);
        }
      }
      if (source.summaries) {
        for (const [k, v] of Object.entries(source.summaries)) {
          out.push(`- summaries.${k}: ${v}`);
        }
      }
      if (source.widgets) {
        for (const [k, v] of Object.entries(source.widgets)) {
          out.push(`- widgets.${k}: ${v}`);
        }
      }
    }
  }

  out.push('');
  out.push('## Script');
  out.push('');
  out.push(scenario.dialect === 'log' ? '```log' : '```wod');
  out.push(scenario.script);
  out.push('```');

  out.push('');
  out.push('## Timeline');

  scenario.steps.forEach((step, idx) => {
    out.push('');
    const actionStr = formatActionToken(step.action);
    const heading = step.note ? `### ${idx}. ${actionStr} — ${step.note}` : `### ${idx}. ${actionStr}`;
    out.push(heading);

    const exp = step.expect;
    if (!exp) return;
    if (exp.depth !== undefined) out.push(`- depth: ${exp.depth}`);
    if (exp.stack !== undefined) {
      out.push(`- stack: ${exp.stack.length === 0 ? '(empty)' : exp.stack.join(' > ')}`);
    }
    if (exp.top !== undefined) out.push(`- top: ${exp.top}`);
    if (exp.round !== undefined) out.push(`- round: ${formatRoundExpectation(exp.round)}`);
    if (exp.polarity !== undefined) out.push(`- polarity: ${exp.polarity}`);
    if (exp.status !== undefined) out.push(`- status: ${exp.status}`);
    if (exp.clockMs !== undefined) out.push(`- clock: ${formatDurationToken(exp.clockMs)}`);
    if (exp.outputsAdded !== undefined) out.push(`- outputsAdded: ${exp.outputsAdded}`);
    if (exp.popReason !== undefined) out.push(`- popReason: ${exp.popReason}`);
    if (exp.assertions) {
      for (const expr of exp.assertions) {
        out.push(`- assert: ${expr}`);
      }
    }
  });

  if (scenario.assertions && scenario.assertions.length > 0) {
    out.push('');
    out.push('## Assertions');
    out.push('');
    for (const expr of scenario.assertions) {
      out.push(`- ${expr}`);
    }
  }

  out.push('');
  return out.join('\n');
}
