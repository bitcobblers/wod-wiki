/**
 * Markdown codec for declarative runtime scenarios (`fixtures/runtime/*.md`).
 *
 * Format:
 *   ---
 *   title: "Basic EMOM — 3 Rounds"
 *   sport: crossfit        # optional
 *   ---
 *
 *   Optional description prose.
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
 */

import { FixtureSyntaxError } from '../parser-fixture/metricLine';
import type {
  SessionExecutionStatus,
  SessionVisualPolarity,
} from '../runtime/projection/SessionClockProjection';
import type {
  RoundExpectation,
  RuntimeScenario,
  RuntimeScenarioAction,
  RuntimeScenarioStep,
  RuntimeStepExpectation,
} from './types';

const FRONTMATTER_KEYS: Record<string, true> = {
  title: true,
  sport: true,
  description: true,
};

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
  if (token === 'start') return { kind: 'start' };
  if (token === 'next') return { kind: 'next' };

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
    `unknown step action "${raw}" (expected start, next, tick <dur>, advance <dur>, or event <name>)`,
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
    const m = lines[i]!.match(/^([a-zA-Z]+):\s*(.*)$/);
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

  // Locate ## Script and ## Timeline sections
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

  // Extract fenced script from ## Script
  const scriptLines = sliceSection(scriptIdx);
  let fenceStart = -1;
  let fenceEnd = -1;
  for (let l = 0; l < scriptLines.length; l++) {
    if (fenceStart === -1 && /^```(?:wod|time|whiteboard)?\s*$/.test(scriptLines[l]!.trim())) {
      fenceStart = l + 1;
      continue;
    }
    if (fenceStart !== -1 && /^```\s*$/.test(scriptLines[l]!.trim())) {
      fenceEnd = l;
      break;
    }
  }
  if (fenceStart === -1 || fenceEnd === -1) {
    at('Script', 'expected a fenced ```wod / ```time code block');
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
        default:
          at('Timeline', `unknown expectation key "${key}"`);
      }
      currentStep.expect = exp;
      continue;
    }

    at('Timeline', `unexpected line "${line}"`);
  }

  return {
    title: meta.title,
    ...(description ? { description } : {}),
    ...(meta.sport ? { sport: meta.sport } : {}),
    script,
    steps,
  };
}

/**
 * Serialize a {@link RuntimeScenario} to clean, git-diffable Markdown.
 */
export function formatRuntimeScenarioMarkdown(scenario: RuntimeScenario): string {
  const out: string[] = [];
  out.push('---');
  out.push(`title: "${scenario.title.replace(/"/g, '\\"')}"`);
  if (scenario.sport) out.push(`sport: ${scenario.sport}`);
  out.push('---');

  if (scenario.description) {
    out.push('');
    out.push(scenario.description.trim());
  }

  out.push('');
  out.push('## Script');
  out.push('');
  out.push('```wod');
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
  });

  out.push('');
  return out.join('\n');
}
