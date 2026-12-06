/**
 * Markdown codec for unified `.scenario.md` integration specs.
 *
 * Composes directly on top of `parseRuntimeScenarioMarkdown` and `parseMetricLine`
 * so there is zero duplicated DSL parsing logic while adding:
 *   - `capability` / `match` / `withoutDialects` frontmatter
 *   - `## Expect Parse` (per-line metric currency checks) & `## Expect Errors`
 *   - `## Queries` (WQL queries + structured expectations evaluated over SqlStorage)
 */
import {
  FixtureSyntaxError,
  parseMetricLine,
  parseRuntimeScenarioMarkdown,
  type MatchMode,
} from '@bitcobblers/wod-wiki-engine';
import type {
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

const UNIFIED_ONLY_FRONTMATTER = new Set(['capability', 'match', 'withoutDialects']);
const UNIFIED_ONLY_SECTIONS = new Set(['Expect Parse', 'Expect Errors', 'Queries']);

interface SectionSlice {
  name: string;
  start: number;
  end: number;
}

function splitSections(lines: string[], bodyStart: number): SectionSlice[] {
  const headers: Array<{ name: string; start: number }> = [];
  for (let i = bodyStart; i < lines.length; i++) {
    const m = lines[i].match(/^## (.+)$/);
    if (m) {
      headers.push({ name: m[1].trim(), start: i });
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
    const header = line.match(/^### Line (\d+)$/);
    if (header) {
      if (current) result.push(current);
      current = { line: Number(header[1]), metrics: [] };
      continue;
    }
    if (line.startsWith('- ')) {
      if (!current) {
        throw new FixtureSyntaxError(`${file} [## Expect Parse, line ${i + 1}]: metric lines need a "### Line N" header first`);
      }
      current.metrics.push(parseMetricLine(line, file, i + 1));
      continue;
    }
    if (line.trim() === '') continue;
    throw new FixtureSyntaxError(`${file} [## Expect Parse, line ${i + 1}]: unrecognized line ${JSON.stringify(line)}`);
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
    if (line.trim() === '') continue;
    const m = line.match(/^- line (\d+): "(.*)"$/);
    if (!m) {
      throw new FixtureSyntaxError(`${file} [## Expect Errors, line ${i + 1}]: expected '- line <n>: "<message>"'`);
    }
    errors.push({ line: Number(m[1]), message: m[2] });
  }
  return errors;
}

/**
 * Parse `## Queries` bullet entries:
 *   - `sum:rep{}` => value: 25
 *   - `sum:totalVolume{}` => value: 2250 unit: lb
 *   - `sum:rep{} by {effort}` => groups: Air Squats=20, Push-ups=5
 *   - `:session{}` => rows: 1
 *   - `rows{}` => error: "Incompatible"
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
    if (!trimmed) continue;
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
      const groups: Record<string, number> = {};
      for (const pair of groupsMatch[1].split(',')) {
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

    const valMatch = rhs.match(/^value:\s*(-?\d+(?:\.\d+)?)(?:\s+unit:\s*(\S+))?(?:\s+prefer:\s*(\S+))?$/);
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
    const kv = lines[i].match(/^([a-zA-Z]+):\s*(.*)$/);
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
  const withoutDialects = extraMeta.withoutDialects === 'true' ? true : undefined;

  const sections = splitSections(lines, fmEnd + 1);
  const hasTimeline = sections.some((s) => s.name === 'Timeline');

  let parseLines: ParseLineExpectation[] | undefined;
  let parseErrors: ParseErrorExpectation[] | undefined;
  let queries: QueryExpectation[] | undefined;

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
    },
    when: {
      ...(hasTimeline ? { steps: base.steps } : {}),
      ...(queries && queries.length > 0 ? { queries } : {}),
    },
    then: {
      ...(parseLines || parseErrors
        ? {
            parse: {
              ...(match ? { match } : {}),
              ...(parseLines ? { lines: parseLines } : {}),
              ...(parseErrors ? { errors: parseErrors } : {}),
            },
          }
        : {}),
      ...(base.assertions && base.assertions.length > 0 ? { assertions: base.assertions } : {}),
    },
  };
}
