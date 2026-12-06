/**
 * Markdown codec for unified `.scenario.md` integration specs.
 *
 * Composes directly on top of `parseRuntimeScenarioMarkdown`,
 * `formatRuntimeScenarioMarkdown`, and `parseMetricLine` so there is zero
 * duplicated DSL parsing logic while adding:
 *   - `capability` / `match` / `withoutDialects` / `startedAt` frontmatter
 *   - `## Expect Parse` (per-line metric currency checks) & `## Expect Errors`
 *   - `## Queries` (WQL queries + structured expectations evaluated over SqlStorage)
 *   - `## Lifecycle` (optional feed intake, pinning, notebook promotion & feed publish checks)
 */
import {
  FixtureSyntaxError,
  formatRuntimeScenarioMarkdown,
  parseMetricLine,
  parseRuntimeScenarioMarkdown,
  type MatchMode,
  type RuntimeScenario,
} from '@bitcobblers/wod-wiki-engine';
import type {
  LifecycleConfig,
  ParseErrorExpectation,
  ParseLineExpectation,
  QueryExpectation,
  ScenarioCapability,
  UnifiedScenario,
} from './types';

const VALID_CAPABILITIES = new Set<ScenarioCapability>([
  'language',
  'protocols',
  'analytics',
  'queries',
  'lifecycle',
]);

const UNIFIED_ONLY_FRONTMATTER = new Set([
  'capability',
  'match',
  'withoutDialects',
  'startedAt',
]);

const UNIFIED_ONLY_SECTIONS = new Set([
  'Expect Parse',
  'Expect Errors',
  'Queries',
  'Lifecycle',
]);

const KNOWN_SECTIONS = new Set([
  'Properties',
  'Script',
  'Expect Parse',
  'Expect Errors',
  'Timeline',
  'Assertions',
  'Metrics',
  'Queries',
  'Lifecycle',
]);

interface SectionSlice {
  name: string;
  start: number;
  end: number;
}

function splitSections(lines: string[], bodyStart: number, file: string): SectionSlice[] {
  const headers: Array<{ name: string; start: number }> = [];
  const seen = new Set<string>();
  for (let i = bodyStart; i < lines.length; i++) {
    const m = lines[i].match(/^##\s+(.+)$/);
    if (m) {
      const name = m[1].trim();
      if (!KNOWN_SECTIONS.has(name)) {
        throw new FixtureSyntaxError(
          `${file} [anatomy, line ${i + 1}]: unknown section "## ${name}" (known: ${[...KNOWN_SECTIONS].join(', ')})`,
        );
      }
      if (seen.has(name)) {
        throw new FixtureSyntaxError(
          `${file} [anatomy, line ${i + 1}]: duplicate section "## ${name}" — one per file`,
        );
      }
      seen.add(name);
      headers.push({ name, start: i });
    }
  }
  return headers.map((h, idx) => ({
    name: h.name,
    start: h.start,
    end: idx + 1 < headers.length ? headers[idx + 1].start : lines.length,
  }));
}

function parseExpectParseSection(
  lines: string[],
  start: number,
  end: number,
  file: string,
): ParseLineExpectation[] {
  const result: ParseLineExpectation[] = [];
  let current: ParseLineExpectation | null = null;
  for (let i = start + 1; i < end; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;

    const header = line.match(/^### Line (\d+)$/);
    if (header) {
      if (current) result.push(current);
      current = { line: Number(header[1]), metrics: [] };
      continue;
    }
    if (line.startsWith('- ')) {
      if (!current) {
        throw new FixtureSyntaxError(
          `${file} [## Expect Parse, line ${i + 1}]: metric lines need a "### Line N" header first`,
        );
      }
      current.metrics.push(parseMetricLine(line, file, i + 1));
      continue;
    }
    throw new FixtureSyntaxError(
      `${file} [## Expect Parse, line ${i + 1}]: unrecognized line ${JSON.stringify(line)}`,
    );
  }
  if (current) result.push(current);
  return result;
}

function parseExpectErrorsSection(
  lines: string[],
  start: number,
  end: number,
  file: string,
): ParseErrorExpectation[] {
  const errors: ParseErrorExpectation[] = [];
  for (let i = start + 1; i < end; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;

    const m = line.match(/^- line (\d+): "(.*)"$/);
    if (!m) {
      throw new FixtureSyntaxError(
        `${file} [## Expect Errors, line ${i + 1}]: expected '- line <n>: "<message>"'`,
      );
    }
    errors.push({ line: Number(m[1]), message: m[2] });
  }
  return errors;
}

/**
 * Parse `## Queries` bullet entries:
 *   - `sum:rep{}` => value: 25
 *   - `sum:totalVolume{}` => value: 2250 unit: lb
 *   - `sum:totalVolume{}` => value: 1020.5828 unit: kg prefer: kg
 *   - `sum:rep{} by {effort}` => groups: Air Squats=20, Push-ups=5
 *   - `sum:totalVolume{} by {effort}` => groups: Back Squat=500 unit: kg prefer: kg
 *   - `:session{}` => rows: 1
 *   - `rows:` => error: "retired"
 */
function parseQueriesSection(
  lines: string[],
  start: number,
  end: number,
  file: string,
): QueryExpectation[] {
  const queries: QueryExpectation[] = [];
  for (let i = start + 1; i < end; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;

    const m = trimmed.match(/^- `([^`]+)`\s*=>\s*(.+)$/);
    if (!m) {
      throw new FixtureSyntaxError(
        `${file} [## Queries, line ${i + 1}]: expected '- \`<wql>\` => <expectation>'`,
      );
    }
    const wql = m[1].trim();
    const rhs = m[2].trim();
    const q: QueryExpectation = { wql };

    const errMatch = rhs.match(/^error:\s*"([^"]+)"$/);
    if (errMatch) {
      q.expectError = errMatch[1];
      queries.push(q);
      continue;
    }

    const groupsMatch = rhs.match(/^groups:\s*(.+)$/);
    if (groupsMatch) {
      let body = groupsMatch[1].trim();
      const preferTrail = body.match(/\s+prefer:\s*(\S+)$/);
      if (preferTrail) {
        q.preferredUnit = preferTrail[1];
        body = body.slice(0, preferTrail.index).trim();
      }
      const unitTrail = body.match(/\s+unit:\s*(\S+)$/);
      if (unitTrail) {
        q.expectUnit = unitTrail[1];
        body = body.slice(0, unitTrail.index).trim();
      }
      const groups: Record<string, number> = {};
      for (const pair of body.split(',')) {
        const kv = pair.trim().match(/^(.+?)\s*=\s*(-?\d+(?:\.\d+)?)$/);
        if (!kv) {
          throw new FixtureSyntaxError(
            `${file} [## Queries, line ${i + 1}]: invalid group entry ${JSON.stringify(pair)} (want "Label=123")`,
          );
        }
        groups[kv[1].trim()] = Number(kv[2]);
      }
      q.expectGroups = groups;
      queries.push(q);
      continue;
    }

    const rowsMatch = rhs.match(/^rows:\s*(\d+)$/);
    if (rowsMatch) {
      q.expectRowCount = Number(rowsMatch[1]);
      queries.push(q);
      continue;
    }

    const valMatch = rhs.match(
      /^value:\s*(-?\d+(?:\.\d+)?)(?:\s+unit:\s*(\S+))?(?:\s+prefer:\s*(\S+))?$/,
    );
    if (valMatch) {
      q.expectValue = Number(valMatch[1]);
      if (valMatch[2]) q.expectUnit = valMatch[2];
      if (valMatch[3]) q.preferredUnit = valMatch[3];
      queries.push(q);
      continue;
    }

    throw new FixtureSyntaxError(
      `${file} [## Queries, line ${i + 1}]: unrecognized expectation ${JSON.stringify(rhs)}`,
    );
  }
  return queries;
}

/**
 * Parse `## Lifecycle` directives for `DomainScenarioHarness` flows:
 *   - source: feed (sport-crossfit)
 *   - sourceNotebook: crossfit-heroes
 *   - journalDate: 2026-11-10
 *   - promote: notebook/shared-wods
 *   - publish: true
 *   - assert: pinned == true
 */
function parseLifecycleSection(
  lines: string[],
  start: number,
  end: number,
  file: string,
): LifecycleConfig {
  const cfg: LifecycleConfig = {};
  for (let i = start + 1; i < end; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('<!--')) continue;

    const m = trimmed.match(/^-\s+([a-zA-Z]+):\s*(.+)$/);
    if (!m) {
      throw new FixtureSyntaxError(
        `${file} [## Lifecycle, line ${i + 1}]: expected '- <key>: <value>'`,
      );
    }
    const key = m[1];
    const val = m[2].trim();

    switch (key) {
      case 'source': {
        const feedMatch = val.match(/^feed(?:\s*\(([^)]+)\))?$/);
        if (feedMatch) {
          cfg.sourceOrigin = 'feed';
          if (feedMatch[1]?.trim()) cfg.feedSourceId = feedMatch[1].trim();
        } else if (val === 'user') {
          cfg.sourceOrigin = 'user';
        } else {
          throw new FixtureSyntaxError(
            `${file} [## Lifecycle, line ${i + 1}]: source must be "user" or "feed [(<feedSourceId>)]"`,
          );
        }
        break;
      }
      case 'sourceNotebook':
        cfg.sourceNotebook = val;
        break;
      case 'journalDate':
        if (!/^\d{4}-\d{2}-\d{2}$/.test(val)) {
          throw new FixtureSyntaxError(
            `${file} [## Lifecycle, line ${i + 1}]: journalDate must be YYYY-MM-DD`,
          );
        }
        cfg.journalDate = val;
        break;
      case 'promote':
        cfg.promoteToNotebooks = val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
        break;
      case 'publish':
        if (val !== 'true' && val !== 'false') {
          throw new FixtureSyntaxError(
            `${file} [## Lifecycle, line ${i + 1}]: publish must be true or false`,
          );
        }
        cfg.publishFeed = val === 'true';
        break;
      case 'assert':
        cfg.assertions = cfg.assertions ?? [];
        cfg.assertions.push(val);
        break;
      default:
        throw new FixtureSyntaxError(
          `${file} [## Lifecycle, line ${i + 1}]: unknown key "${key}"`,
        );
    }
  }
  return cfg;
}

/**
 * Parse a unified `.scenario.md` file into a `UnifiedScenario`.
 */
export function parseUnifiedScenarioMarkdown(raw: string, file: string): UnifiedScenario {
  const normalized = raw.replace(/\r\n/g, '\n');
  const lines = normalized.split('\n');
  if (lines[0]?.trim() !== '---') {
    throw new FixtureSyntaxError(`${file} [frontmatter]: file must start with ---`);
  }

  let fmEnd = -1;
  const extraMeta: Record<string, string> = {};
  const runtimeFmLines: string[] = ['---'];
  for (let i = 1; i < lines.length; i++) {
    if (lines[i].trim() === '---') {
      fmEnd = i;
      runtimeFmLines.push('---');
      break;
    }
    const kv = lines[i].match(/^([a-zA-Z0-9]+):\s*(.*)$/);
    if (kv && UNIFIED_ONLY_FRONTMATTER.has(kv[1])) {
      extraMeta[kv[1]] = kv[2].trim().replace(/^["']|["']$/g, '');
    } else {
      runtimeFmLines.push(lines[i]);
    }
  }
  if (fmEnd === -1) {
    throw new FixtureSyntaxError(`${file} [frontmatter]: unclosed --- block`);
  }

  let capability: ScenarioCapability | undefined;
  if (extraMeta.capability) {
    if (!VALID_CAPABILITIES.has(extraMeta.capability as ScenarioCapability)) {
      throw new FixtureSyntaxError(
        `${file} [frontmatter]: invalid capability "${extraMeta.capability}"`,
      );
    }
    capability = extraMeta.capability as ScenarioCapability;
  }

  const match: MatchMode | undefined =
    extraMeta.match === 'subset' || extraMeta.match === 'closed' ? extraMeta.match : undefined;
  if (extraMeta.match && !match) {
    throw new FixtureSyntaxError(`${file} [frontmatter]: match must be "closed" or "subset"`);
  }

  let withoutDialects: boolean | undefined;
  if (extraMeta.withoutDialects !== undefined) {
    if (extraMeta.withoutDialects !== 'true' && extraMeta.withoutDialects !== 'false') {
      throw new FixtureSyntaxError(
        `${file} [frontmatter]: withoutDialects must be "true" or "false", got "${extraMeta.withoutDialects}"`,
      );
    }
    if (extraMeta.withoutDialects === 'true') withoutDialects = true;
  }

  let startedAt: number | undefined;
  if (extraMeta.startedAt !== undefined) {
    const parsedEpoch = /^\d+$/.test(extraMeta.startedAt)
      ? Number(extraMeta.startedAt)
      : Date.parse(extraMeta.startedAt);
    if (!Number.isFinite(parsedEpoch)) {
      throw new FixtureSyntaxError(
        `${file} [frontmatter]: invalid startedAt "${extraMeta.startedAt}"`,
      );
    }
    startedAt = parsedEpoch;
  }

  const sections = splitSections(lines, fmEnd + 1, file);
  const hasTimeline = sections.some((s) => s.name === 'Timeline');
  const hasExpectParse = sections.some((s) => s.name === 'Expect Parse');
  const hasExpectErrors = sections.some((s) => s.name === 'Expect Errors');
  if (hasExpectParse && hasExpectErrors) {
    throw new FixtureSyntaxError(
      `${file} [anatomy]: ## Expect Parse and ## Expect Errors are mutually exclusive`,
    );
  }

  let parseLines: ParseLineExpectation[] | undefined;
  let parseErrors: ParseErrorExpectation[] | undefined;
  let queries: QueryExpectation[] | undefined;
  let lifecycle: LifecycleConfig | undefined;

  // Reconstruct the core runtime-scenario markdown without unified-only sections
  const strippedBody: string[] = [];
  const firstSectionStart = sections[0]?.start ?? lines.length;
  for (let i = fmEnd + 1; i < firstSectionStart; i++) {
    strippedBody.push(lines[i]);
  }
  for (const s of sections) {
    if (s.name === 'Expect Parse') {
      parseLines = parseExpectParseSection(lines, s.start, s.end, file);
    } else if (s.name === 'Expect Errors') {
      parseErrors = parseExpectErrorsSection(lines, s.start, s.end, file);
    } else if (s.name === 'Queries') {
      queries = parseQueriesSection(lines, s.start, s.end, file);
    } else if (s.name === 'Lifecycle') {
      lifecycle = parseLifecycleSection(lines, s.start, s.end, file);
    } else if (!UNIFIED_ONLY_SECTIONS.has(s.name)) {
      for (let i = s.start; i < s.end; i++) {
        strippedBody.push(lines[i]);
      }
    }
  }

  // `parseRuntimeScenarioMarkdown` expects a `## Timeline` section; for parse-only
  // scenarios we inject a dummy header during parsing and discard its steps.
  const coreLines = [...runtimeFmLines, ...strippedBody];
  if (!hasTimeline) {
    coreLines.push('', '## Timeline', '', '### 0. start', '');
  }

  const base = parseRuntimeScenarioMarkdown(coreLines.join('\n'), file);

  return {
    title: base.title,
    ...(capability ? { capability } : {}),
    ...(base.description ? { description: base.description } : {}),
    given: {
      script: base.script,
      ...(base.dialect ? { dialect: base.dialect } : {}),
      ...(base.sport ? { sport: base.sport } : {}),
      ...(withoutDialects ? { withoutDialects } : {}),
      ...(base.tags ? { tags: base.tags } : {}),
      ...(base.propertySources ? { propertySources: base.propertySources } : {}),
      ...(base.userProfile ? { userProfile: base.userProfile } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
    },
    when: {
      ...(hasTimeline ? { steps: base.steps } : {}),
      ...(queries && queries.length > 0 ? { queries } : {}),
    },
    then: {
      ...(parseLines !== undefined || parseErrors !== undefined
        ? {
            parse: {
              ...(match ? { match } : {}),
              ...(parseLines !== undefined ? { lines: parseLines } : {}),
              ...(parseErrors !== undefined ? { errors: parseErrors } : {}),
            },
          }
        : {}),
      ...(base.assertions && base.assertions.length > 0 ? { assertions: base.assertions } : {}),
    },
    ...(lifecycle ? { lifecycle } : {}),
  };
}

/**
 * Serialize a `UnifiedScenario` to clean, git-diffable `.scenario.md` Markdown.
 */
export function formatUnifiedScenarioMarkdown(scenario: UnifiedScenario): string {
  const hasTimeline = Boolean(scenario.when.steps && scenario.when.steps.length > 0);
  const rtBase: RuntimeScenario = {
    title: scenario.title,
    ...(scenario.description ? { description: scenario.description } : {}),
    ...(scenario.given.dialect ? { dialect: scenario.given.dialect } : {}),
    ...(scenario.given.sport ? { sport: scenario.given.sport } : {}),
    ...(scenario.given.tags ? { tags: scenario.given.tags } : {}),
    ...(scenario.given.propertySources ? { propertySources: scenario.given.propertySources } : {}),
    ...(scenario.given.userProfile ? { userProfile: scenario.given.userProfile } : {}),
    script: scenario.given.script,
    steps: hasTimeline ? scenario.when.steps! : [{ action: { kind: 'start' } }],
    ...(scenario.then.assertions ? { assertions: scenario.then.assertions } : {}),
  };

  const baseLines = formatRuntimeScenarioMarkdown(rtBase).trimEnd().split('\n');

  // Inject unified frontmatter keys right before the closing `---`
  const fmCloseIdx = baseLines.indexOf('---', 1);
  const extraFm: string[] = [];
  if (scenario.capability) extraFm.push(`capability: ${scenario.capability}`);
  if (scenario.then.parse?.match) extraFm.push(`match: ${scenario.then.parse.match}`);
  if (scenario.given.withoutDialects) extraFm.push('withoutDialects: true');
  if (scenario.given.startedAt !== undefined) {
    extraFm.push(`startedAt: ${new Date(scenario.given.startedAt).toISOString()}`);
  }
  if (fmCloseIdx !== -1 && extraFm.length > 0) {
    baseLines.splice(fmCloseIdx, 0, ...extraFm);
  }

  // Remove synthetic `## Timeline` block when formatting parse-only scenarios
  if (!hasTimeline) {
    const timelineIdx = baseLines.indexOf('## Timeline');
    if (timelineIdx !== -1) {
      const nextSectionIdx = baseLines.findIndex(
        (l, idx) => idx > timelineIdx && l.startsWith('## '),
      );
      const end = nextSectionIdx === -1 ? baseLines.length : nextSectionIdx;
      const start = timelineIdx > 0 && baseLines[timelineIdx - 1] === '' ? timelineIdx - 1 : timelineIdx;
      baseLines.splice(start, end - start);
    }
  }

  // Insert `## Expect Parse` or `## Expect Errors` immediately after `## Script`
  const parseBlock: string[] = [];
  if (scenario.then.parse?.errors !== undefined) {
    parseBlock.push('', '## Expect Errors');
    if (scenario.then.parse.errors.length > 0) {
      parseBlock.push('');
      for (const err of scenario.then.parse.errors) {
        parseBlock.push(`- line ${err.line}: "${err.message}"`);
      }
    }
  } else if (scenario.then.parse?.lines !== undefined) {
    parseBlock.push('', '## Expect Parse');
    for (const lineExp of scenario.then.parse.lines) {
      parseBlock.push('', `### Line ${lineExp.line}`);
      for (const m of lineExp.metrics) {
        parseBlock.push(m.source);
      }
    }
  }

  if (parseBlock.length > 0) {
    const timelineIdx = baseLines.indexOf('## Timeline');
    if (timelineIdx !== -1) {
      const insertAt =
        timelineIdx > 0 && baseLines[timelineIdx - 1] === '' ? timelineIdx - 1 : timelineIdx;
      baseLines.splice(insertAt, 0, ...parseBlock);
    } else {
      baseLines.push(...parseBlock);
    }
  }

  // Append `## Lifecycle` if present
  if (scenario.lifecycle) {
    const lc = scenario.lifecycle;
    baseLines.push('', '## Lifecycle', '');
    if (lc.sourceOrigin === 'feed') {
      baseLines.push(
        lc.feedSourceId ? `- source: feed (${lc.feedSourceId})` : '- source: feed',
      );
    } else if (lc.sourceOrigin === 'user') {
      baseLines.push('- source: user');
    }
    if (lc.sourceNotebook) baseLines.push(`- sourceNotebook: ${lc.sourceNotebook}`);
    if (lc.journalDate) baseLines.push(`- journalDate: ${lc.journalDate}`);
    if (lc.promoteToNotebooks && lc.promoteToNotebooks.length > 0) {
      baseLines.push(`- promote: ${lc.promoteToNotebooks.join(', ')}`);
    }
    if (lc.publishFeed !== undefined) baseLines.push(`- publish: ${String(lc.publishFeed)}`);
    if (lc.assertions) {
      for (const expr of lc.assertions) {
        baseLines.push(`- assert: ${expr}`);
      }
    }
  }

  // Append `## Queries` if present
  if (scenario.when.queries && scenario.when.queries.length > 0) {
    baseLines.push('', '## Queries', '');
    for (const q of scenario.when.queries) {
      if (q.expectError !== undefined) {
        baseLines.push(`- \`${q.wql}\` => error: "${q.expectError}"`);
      } else if (q.expectGroups !== undefined) {
        const pairs = Object.entries(q.expectGroups)
          .map(([k, v]) => `${k}=${v}`)
          .join(', ');
        const unitPart = q.expectUnit ? ` unit: ${q.expectUnit}` : '';
        const prefPart = q.preferredUnit ? ` prefer: ${q.preferredUnit}` : '';
        baseLines.push(`- \`${q.wql}\` => groups: ${pairs}${unitPart}${prefPart}`);
      } else if (q.expectRowCount !== undefined) {
        baseLines.push(`- \`${q.wql}\` => rows: ${q.expectRowCount}`);
      } else if (q.expectValue !== undefined) {
        const unitPart = q.expectUnit ? ` unit: ${q.expectUnit}` : '';
        const prefPart = q.preferredUnit ? ` prefer: ${q.preferredUnit}` : '';
        baseLines.push(`- \`${q.wql}\` => value: ${q.expectValue}${unitPart}${prefPart}`);
      }
    }
  }

  baseLines.push('');
  return baseLines.join('\n');
}
