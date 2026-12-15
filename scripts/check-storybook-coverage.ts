#!/usr/bin/env bun
/**
 * Tier 0 Storybook Coverage & Contract Gate.
 *
 * Audits:
 * 1. Component coverage across packages/ui/src, packages/engine/src/react,
 *    packages/lang/src/react, apps/playground/src, and apps/playground/app
 *    against imports in apps/storybook/src/**\/*.stories.tsx.
 * 2. Storybook contract compliance across apps/storybook/src/**\/*.stories.tsx
 *    and **\/*.mdx:
 *    - Valid 7-tier Atomic title prefix & slash spacing
 *    - `tags: ['autodocs']` presence on every `*.stories.tsx` meta
 *    - Dead Controls detector (0-arg `render: () => ...` when `argTypes` / `args` are defined)
 * 3. Deterministic Wave 2 coverage plan generation (`apps/storybook/storybook-coverage-plan.json`).
 *
 * Usage:
 *   bun scripts/check-storybook-coverage.ts [--report] [--json] [--check-contracts] [--strict] [--write-plan [path]]
 */
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

export const REPO_ROOT = path.resolve(import.meta.dir, '..');

export const COMPONENT_SCAN_ROOTS = [
  'packages/ui/src',
  'packages/engine/src/react',
  'packages/lang/src/react',
  'apps/playground/src',
  'apps/playground/app',
] as const;

export const STORYBOOK_ROOT = 'apps/storybook/src';

export const DEFAULT_PLAN_PATH = 'apps/storybook/storybook-coverage-plan.json';

export const VALID_ATOMIC_TITLE_PREFIXES = [
  '0. Foundations/',
  '1. Atoms/',
  '2. Molecules/',
  '3. Organisms/',
  '4. Templates/',
  '5. Pages/',
  '6. Engine Workbench/',
] as const;

export const COMPONENT_ATOMIC_TIERS = [
  '1. Atoms',
  '2. Molecules',
  '3. Organisms',
  '4. Templates',
  '5. Pages',
] as const;

export type ComponentAtomicTier = (typeof COMPONENT_ATOMIC_TIERS)[number];

export const WAVE2_BATCH_IDS = [
  'molecules-widgets',
  'organisms-editor-timer',
  'organisms-nav-dialogs',
  'templates-pages',
] as const;

export type Wave2BatchId = (typeof WAVE2_BATCH_IDS)[number];

export interface ExclusionRule {
  id: string;
  reason: string;
  match: (relPath: string) => boolean;
}

/**
 * Explicit documented rules excluding tests, marketing/tour/canvas/prototype
 * surfaces, and pure infrastructure/non-visual modules from UI coverage.
 */
export const EXCLUSION_RULES: readonly ExclusionRule[] = [
  {
    id: 'test-or-story',
    reason: 'Unit tests, specs, Storybook files, and test harnesses (*.test.*, *.spec.*, *.stories.*, __tests__/*, testing/*, TimerHarness.tsx)',
    match: (rel) =>
      /\.(?:test|spec|stories)\.[tj]sx?$/.test(rel) ||
      /(?:^|\/)(?:__tests__|testing)\//.test(rel) ||
      rel === 'apps/playground/src/clock/components/TimerHarness.tsx',
  },
  {
    id: 'marketing-tour-canvas-proto',
    reason: 'Marketing, tour, canvas, legacy landing, and prototype surfaces explicitly excluded from core app Storybook scope',
    match: (rel) =>
      /^apps\/playground\/app\/(?:tour|canvas|proto|landing-proto|pages\/landing-proto)\//.test(rel) ||
      /PrototypePage\.tsx$/.test(rel) ||
      /^apps\/playground\/app\/components\/organisms\/(?:canvas|landing)\//.test(rel) ||
      /^apps\/playground\/app\/views\/(?:HomeView|SyntaxView)\.tsx$/.test(rel) ||
      /^apps\/playground\/app\/pages\/PlaygroundLandingPage\.tsx$/.test(rel) ||
      /^apps\/playground\/app\/components\/(?:ChallengeBadges|atoms\/BuyMeACoffee|atoms\/MacOSChrome|molecules\/CanvasSection|molecules\/ChallengeCard|molecules\/ChallengeHeaderBadge|molecules\/ExampleTabs|molecules\/OfferingTiers|molecules\/SectionButtons|molecules\/ViewPanelButtons)\.tsx$/.test(rel) ||
      /^apps\/playground\/app\/templates\/(?:SplitCanvasTemplate|LandingTemplate|CollectionListTemplate)\.tsx$/.test(rel) ||
      /^apps\/playground\/src\/panels\/page-shells\/(?:HeroBanner|ParallaxSection|ScrollSection)\.tsx$/.test(rel),
  },
  {
    id: 'context-or-provider',
    reason: 'React context, provider, and portal-target infrastructure modules (*Context.tsx, *Provider.tsx)',
    match: (rel) =>
      /(?:Context|Provider)\.tsx$/.test(rel) ||
      rel === 'apps/playground/src/panels/page-shells/MobileQuerySlot.tsx',
  },
  {
    id: 'hook',
    reason: 'React hook modules (use*.ts*)',
    match: (rel) => /(?:^|\/)use[A-Z][^/]*\.tsx?$/.test(rel),
  },
  {
    id: 'agent-bridge',
    reason: 'Non-visual WebMCP / agent tool bridge components under app/agent/* (visual AgentConfirmHost.tsx stays in scope)',
    match: (rel) =>
      /^apps\/playground\/app\/agent\//.test(rel) &&
      rel !== 'apps/playground/app/agent/AgentConfirmHost.tsx',
  },
  {
    id: 'route-entrypoint-or-redirect',
    reason: 'Route entrypoints, redirect components, document-title sync, and barrel index files',
    match: (rel) =>
      /(?:^|\/)(?:main|App|AppContent|AppRoutes|receiver-rpc|index|DocumentTitleSync|routeRedirects|PlaygroundRedirect)\.tsx?$/.test(rel),
  },
  {
    id: 'renderless-or-cm6-infra',
    reason: 'Renderless cast bridges (*Bridge.tsx), CodeMirror extensions, and non-standalone helper modules',
    match: (rel) =>
      /Bridge\.tsx$/.test(rel) ||
      /^packages\/ui\/src\/extensions\//.test(rel) ||
      rel === 'packages/ui/src/composer/dateRangeSlot.tsx' ||
      rel === 'packages/ui/src/widgets/chartFormat.tsx' ||
      rel === 'apps/playground/app/components/widgets/widgetWrappers.tsx' ||
      rel === 'apps/playground/app/views/stream/layoutMeta.tsx',
  },
];

export type ContractViolationKind =
  | 'invalid-title'
  | 'missing-title'
  | 'missing-autodocs'
  | 'dead-controls';

export interface ContractViolation {
  kind: ContractViolationKind;
  file: string;
  line: number;
  storyName?: string;
  title?: string;
  message: string;
}

export interface TitleValidationResult {
  valid: boolean;
  reason?: string;
}

export interface StoryAuditFileResult {
  file: string;
  kind: 'stories' | 'mdx';
  title: string | null;
  hasAutodocs: boolean;
  metaDefinesControls: boolean;
  violations: ContractViolation[];
}

export interface ComponentRecord {
  file: string;
  tier: ComponentAtomicTier;
  exports: string[];
  covered: boolean;
  coveredBy: string[];
}

export interface ExcludedFileRecord {
  file: string;
  ruleId: string;
  reason: string;
}

export interface TierSummary {
  tier: ComponentAtomicTier;
  total: number;
  covered: number;
  uncovered: number;
  coveredFiles: string[];
  uncoveredFiles: string[];
}

export interface Wave2PlanItem {
  file: string;
  exports: string[];
  tier: ComponentAtomicTier;
  recommendedTitle: string;
  recommendedStoryFile: string;
  wave1ExpectedOwner?: 'atoms-reorg';
}

export interface Wave2CoveragePlan {
  generatedBy: string;
  note: string;
  summary: {
    totalInScope: number;
    coveredCount: number;
    uncoveredCount: number;
    tierCounts: Record<ComponentAtomicTier, { total: number; covered: number; uncovered: number }>;
    batchCounts: Record<Wave2BatchId, number>;
  };
  batches: Record<Wave2BatchId, Wave2PlanItem[]>;
}

export interface StorybookCoverageReport {
  rootDir: string;
  summary: {
    totalScannedTsx: number;
    excludedCount: number;
    inScopeCount: number;
    coveredCount: number;
    uncoveredCount: number;
    coveragePercent: number;
    storyFileCount: number;
    mdxFileCount: number;
    contractViolationCount: number;
    violationsByKind: Record<ContractViolationKind, number>;
  };
  tiers: Record<ComponentAtomicTier, TierSummary>;
  components: ComponentRecord[];
  excluded: ExcludedFileRecord[];
  storyAudits: StoryAuditFileResult[];
  contractViolations: ContractViolation[];
  wave2Plan: Wave2CoveragePlan;
}

function toPosix(filePath: string): string {
  return filePath.replace(/\\/g, '/');
}

function unwrapExpression(expr: ts.Expression): ts.Expression {
  let cur = expr;
  while (
    ts.isSatisfiesExpression(cur) ||
    ts.isAsExpression(cur) ||
    ts.isParenthesizedExpression(cur) ||
    ts.isTypeAssertionExpression(cur)
  ) {
    cur = cur.expression;
  }
  return cur;
}

function getPropertyName(name: ts.PropertyName): string | null {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return null;
}

function getObjectProperty(
  obj: ts.ObjectLiteralExpression,
  propName: string,
): ts.ObjectLiteralElementLike | undefined {
  for (const prop of obj.properties) {
    if (
      (ts.isPropertyAssignment(prop) || ts.isMethodDeclaration(prop) || ts.isShorthandPropertyAssignment(prop)) &&
      getPropertyName(prop.name) === propName
    ) {
      return prop;
    }
  }
  return undefined;
}

function getPropertyInitializer(
  obj: ts.ObjectLiteralExpression,
  propName: string,
): ts.Expression | undefined {
  const prop = getObjectProperty(obj, propName);
  if (!prop) return undefined;
  if (ts.isPropertyAssignment(prop)) return unwrapExpression(prop.initializer);
  return undefined;
}

function getStringArrayProperty(
  obj: ts.ObjectLiteralExpression,
  propName: string,
): string[] {
  const init = getPropertyInitializer(obj, propName);
  if (!init || !ts.isArrayLiteralExpression(init)) return [];
  const values: string[] = [];
  for (const elem of init.elements) {
    const unwrapped = unwrapExpression(elem);
    if (ts.isStringLiteral(unwrapped) || ts.isNoSubstitutionTemplateLiteral(unwrapped)) {
      values.push(unwrapped.text);
    }
  }
  return values;
}

function isNonEmptyObjectOrSpread(expr: ts.Expression | undefined): boolean {
  if (!expr) return false;
  const unwrapped = unwrapExpression(expr);
  if (ts.isObjectLiteralExpression(unwrapped)) {
    return unwrapped.properties.length > 0;
  }
  // If referenced via variable/identifier (e.g. `argTypes: sharedArgTypes`), treat as defined.
  return ts.isIdentifier(unwrapped) || ts.isCallExpression(unwrapped);
}

function hasControlsDisabled(obj: ts.ObjectLiteralExpression): boolean {
  const paramsExpr = getPropertyInitializer(obj, 'parameters');
  if (!paramsExpr || !ts.isObjectLiteralExpression(paramsExpr)) return false;
  const controlsExpr = getPropertyInitializer(paramsExpr, 'controls');
  if (!controlsExpr || !ts.isObjectLiteralExpression(controlsExpr)) return false;
  const disableExpr = getPropertyInitializer(controlsExpr, 'disable');
  return disableExpr?.kind === ts.SyntaxKind.TrueKeyword;
}

function isZeroArgRenderProperty(obj: ts.ObjectLiteralExpression): { isZeroArg: boolean; node?: ts.Node } {
  const renderProp = getObjectProperty(obj, 'render');
  if (!renderProp) return { isZeroArg: false };

  if (ts.isMethodDeclaration(renderProp)) {
    return { isZeroArg: renderProp.parameters.length === 0, node: renderProp };
  }

  if (ts.isPropertyAssignment(renderProp)) {
    const init = unwrapExpression(renderProp.initializer);
    if (ts.isArrowFunction(init) || ts.isFunctionExpression(init)) {
      return { isZeroArg: init.parameters.length === 0, node: init };
    }
  }

  return { isZeroArg: false };
}

function getLineNumber(sf: ts.SourceFile, node: ts.Node): number {
  return sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
}

/**
 * Validates a Storybook `title` against the 7-tier Atomic Design taxonomy.
 */
export function validateStoryTitle(title: string): TitleValidationResult {
  const trimmed = title.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Title must not be empty' };
  }

  if (/\s+\/|\/\s+/.test(title)) {
    return {
      valid: false,
      reason: `Title "${title}" has inconsistent spaces around "/" (use "Tier/Name" without spaces around "/")`,
    };
  }

  const matchedPrefix = VALID_ATOMIC_TITLE_PREFIXES.find((prefix) => title.startsWith(prefix));
  if (!matchedPrefix) {
    const legacyMatch = /^(Design System|Components|Workbench)(?:\/|\s*\/)/.exec(title);
    if (legacyMatch) {
      return {
        valid: false,
        reason: `Legacy title prefix "${legacyMatch[1]}/" is not allowed; migrate to one of: ${VALID_ATOMIC_TITLE_PREFIXES.join(', ')}`,
      };
    }
    return {
      valid: false,
      reason: `Title "${title}" must start with one of the 7 Atomic prefixes: ${VALID_ATOMIC_TITLE_PREFIXES.join(', ')}`,
    };
  }

  const remainder = title.slice(matchedPrefix.length);
  const segments = remainder.split('/');
  if (segments.length === 0 || segments.some((seg) => seg.trim().length === 0)) {
    return {
      valid: false,
      reason: `Title "${title}" has an empty path segment after "${matchedPrefix}"`,
    };
  }

  return { valid: true };
}

/**
 * Checks whether a repo-relative path matches any explicit exclusion rule.
 */
export function matchExclusionRule(relPath: string): ExclusionRule | null {
  const normalized = toPosix(relPath);
  for (const rule of EXCLUSION_RULES) {
    if (rule.match(normalized)) return rule;
  }
  return null;
}

/**
 * Returns true if a TSX source file contains ONLY re-export statements (and
 * optional type/interface declarations) with no local runtime implementation.
 */
export function isPureReexportSource(sourceText: string, fileName = 'module.tsx'): boolean {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  let hasReexport = false;
  for (const stmt of sf.statements) {
    if (ts.isExportDeclaration(stmt) && stmt.moduleSpecifier) {
      hasReexport = true;
      continue;
    }
    if (
      ts.isImportDeclaration(stmt) ||
      ts.isTypeAliasDeclaration(stmt) ||
      ts.isInterfaceDeclaration(stmt) ||
      ts.isEmptyStatement(stmt)
    ) {
      continue;
    }
    return false;
  }
  return hasReexport;
}

function findMetaObject(
  sf: ts.SourceFile,
): { metaObj: ts.ObjectLiteralExpression; node: ts.Node } | null {
  const varInits = new Map<string, ts.Expression>();
  let defaultExpr: ts.Expression | undefined;
  let defaultNode: ts.Node | undefined;

  for (const stmt of sf.statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (ts.isIdentifier(decl.name) && decl.initializer) {
          varInits.set(decl.name.text, decl.initializer);
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      defaultExpr = stmt.expression;
      defaultNode = stmt;
    }
  }

  let cur = defaultExpr;
  const seen = new Set<string>();
  while (cur) {
    cur = unwrapExpression(cur);
    if (ts.isIdentifier(cur) && varInits.has(cur.text) && !seen.has(cur.text)) {
      seen.add(cur.text);
      cur = varInits.get(cur.text);
    } else {
      break;
    }
  }

  if (cur && ts.isObjectLiteralExpression(cur) && defaultNode) {
    return { metaObj: cur, node: cur };
  }
  return null;
}

/**
 * Audits a single `*.stories.tsx` source string for:
 * - Valid 7-tier Atomic `title`
 * - `tags: ['autodocs']`
 * - Dead Controls (0-arg `render` when `meta.argTypes`/`meta.args` or story controls exist and story isn't tagged `!dev`)
 */
export function auditStorySource(fileRelPath: string, sourceText: string): StoryAuditFileResult {
  const sf = ts.createSourceFile(fileRelPath, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const violations: ContractViolation[] = [];

  const metaFound = findMetaObject(sf);
  if (!metaFound) {
    violations.push({
      kind: 'missing-title',
      file: fileRelPath,
      line: 1,
      message: 'Story file is missing a default-exported CSF meta object.',
    });
    return {
      file: fileRelPath,
      kind: 'stories',
      title: null,
      hasAutodocs: false,
      metaDefinesControls: false,
      violations,
    };
  }

  const { metaObj } = metaFound;

  // 1. Validate title
  const titleExpr = getPropertyInitializer(metaObj, 'title');
  let title: string | null = null;
  if (titleExpr && (ts.isStringLiteral(titleExpr) || ts.isNoSubstitutionTemplateLiteral(titleExpr))) {
    title = titleExpr.text;
    const titleCheck = validateStoryTitle(title);
    if (!titleCheck.valid) {
      violations.push({
        kind: 'invalid-title',
        file: fileRelPath,
        line: getLineNumber(sf, titleExpr),
        title,
        message: titleCheck.reason ?? `Invalid Storybook title "${title}"`,
      });
    }
  } else {
    violations.push({
      kind: 'missing-title',
      file: fileRelPath,
      line: getLineNumber(sf, metaObj),
      message: 'CSF meta is missing a static string `title` with one of the 7 Atomic prefixes.',
    });
  }

  // 2. Validate tags: ['autodocs']
  const metaTags = getStringArrayProperty(metaObj, 'tags');
  const hasAutodocs = metaTags.includes('autodocs');
  if (!hasAutodocs) {
    const tagsProp = getObjectProperty(metaObj, 'tags');
    violations.push({
      kind: 'missing-autodocs',
      file: fileRelPath,
      line: getLineNumber(sf, tagsProp ?? metaObj),
      message: "CSF meta must include `tags: ['autodocs']`.",
    });
  }

  // 3. Dead Controls detector
  const metaArgTypes = getPropertyInitializer(metaObj, 'argTypes');
  const metaArgs = getPropertyInitializer(metaObj, 'args');
  const metaDefinesControls =
    isNonEmptyObjectOrSpread(metaArgTypes) || isNonEmptyObjectOrSpread(metaArgs);
  const metaIsHidden = metaTags.includes('!dev');
  const metaControlsDisabled = hasControlsDisabled(metaObj);

  for (const stmt of sf.statements) {
    const mods = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    const isExported = mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    if (!isExported) continue;

    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        if (!ts.isIdentifier(decl.name) || !decl.initializer) continue;
        const storyName = decl.name.text;
        if (storyName === '__namedExportsOrder') continue;

        const init = unwrapExpression(decl.initializer);
        if (!ts.isObjectLiteralExpression(init)) continue;

        const storyTags = getStringArrayProperty(init, 'tags');
        if (metaIsHidden || storyTags.includes('!dev')) continue;
        if (metaControlsDisabled || hasControlsDisabled(init)) continue;

        const storyDefinesControls =
          isNonEmptyObjectOrSpread(getPropertyInitializer(init, 'argTypes')) ||
          isNonEmptyObjectOrSpread(getPropertyInitializer(init, 'args'));

        if (!metaDefinesControls && !storyDefinesControls) continue;

        const renderCheck = isZeroArgRenderProperty(init);
        if (renderCheck.isZeroArg) {
          violations.push({
            kind: 'dead-controls',
            file: fileRelPath,
            line: getLineNumber(sf, renderCheck.node ?? decl),
            storyName,
            message: `Story "${storyName}" defines a 0-argument render() while argTypes/args are active (dead Controls). Wire \`(args) => ...\` or tag with \`tags: ['!dev']\`.`,
          });
        }
      }
    }
  }

  return {
    file: fileRelPath,
    kind: 'stories',
    title,
    hasAutodocs,
    metaDefinesControls,
    violations,
  };
}

/**
 * Audits a single `*.mdx` documentation file for `<Meta title="..." />` compliance.
 */
export function auditMdxSource(fileRelPath: string, sourceText: string): StoryAuditFileResult {
  const violations: ContractViolation[] = [];
  const metaTagMatch = /<Meta\b([^>]*?)\/?>/s.exec(sourceText);

  if (!metaTagMatch) {
    violations.push({
      kind: 'missing-title',
      file: fileRelPath,
      line: 1,
      message: 'MDX file is missing a `<Meta title="..." />` declaration.',
    });
    return {
      file: fileRelPath,
      kind: 'mdx',
      title: null,
      hasAutodocs: true,
      metaDefinesControls: false,
      violations,
    };
  }

  const attrs = metaTagMatch[1];
  const line = sourceText.slice(0, metaTagMatch.index).split(/\r?\n/).length;
  const titleMatch = /\btitle\s*=\s*(?:"([^"]*)"|'([^']*)')/.exec(attrs);

  if (!titleMatch) {
    // `<Meta of={SomeStories} />` inherits title from the referenced CSF file.
    if (/\bof\s*=\s*\{/.test(attrs)) {
      return {
        file: fileRelPath,
        kind: 'mdx',
        title: null,
        hasAutodocs: true,
        metaDefinesControls: false,
        violations,
      };
    }

    violations.push({
      kind: 'missing-title',
      file: fileRelPath,
      line,
      message: 'MDX `<Meta>` is missing a static `title="..."` attribute.',
    });
    return {
      file: fileRelPath,
      kind: 'mdx',
      title: null,
      hasAutodocs: true,
      metaDefinesControls: false,
      violations,
    };
  }

  const title = titleMatch[1] ?? titleMatch[2] ?? '';
  const check = validateStoryTitle(title);
  if (!check.valid) {
    violations.push({
      kind: 'invalid-title',
      file: fileRelPath,
      line,
      title,
      message: check.reason ?? `Invalid MDX title "${title}"`,
    });
  }

  return {
    file: fileRelPath,
    kind: 'mdx',
    title,
    hasAutodocs: true,
    metaDefinesControls: false,
    violations,
  };
}

function walkFiles(dir: string, predicate: (entryName: string) => boolean, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git' || entry.name === 'storybook-static') {
        continue;
      }
      walkFiles(full, predicate, out);
    } else if (predicate(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

function resolveWorkspaceModule(rootDir: string, fromFileAbs: string, specifier: string): string | null {
  let target: string;
  if (specifier === '@bitcobblers/wod-wiki-ui/primitives') {
    target = path.join(rootDir, 'packages/ui/src/primitives/index.ts');
  } else if (specifier === '@bitcobblers/wod-wiki-ui/extensions') {
    target = path.join(rootDir, 'packages/ui/src/extensions/index.ts');
  } else if (specifier === '@bitcobblers/wod-wiki-ui') {
    target = path.join(rootDir, 'packages/ui/src/index.ts');
  } else if (specifier === '@bitcobblers/wod-wiki-engine/react') {
    target = path.join(rootDir, 'packages/engine/src/react.ts');
  } else if (specifier === '@bitcobblers/wod-wiki-lang/react') {
    target = path.join(rootDir, 'packages/lang/src/react.ts');
  } else if (specifier.startsWith('@/')) {
    target = path.join(rootDir, 'apps/playground/src', specifier.slice(2));
  } else if (specifier.startsWith('@app/')) {
    target = path.join(rootDir, 'apps/playground/app', specifier.slice(5));
  } else if (specifier.startsWith('.')) {
    target = path.resolve(path.dirname(fromFileAbs), specifier);
  } else {
    return null;
  }

  const candidates = [
    target,
    `${target}.tsx`,
    `${target}.ts`,
    path.join(target, 'index.tsx'),
    path.join(target, 'index.ts'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      return candidate;
    }
  }
  return null;
}

function buildExportOriginMap(
  rootDir: string,
  fileAbs: string,
  cache: Map<string, Map<string, string>>,
  visiting: Set<string> = new Set(),
): Map<string, string> {
  const cached = cache.get(fileAbs);
  if (cached) return cached;
  if (visiting.has(fileAbs)) return new Map();
  visiting.add(fileAbs);

  const map = new Map<string, string>();
  const sourceText = fs.readFileSync(fileAbs, 'utf8');
  const sf = ts.createSourceFile(
    fileAbs,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileAbs.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );

  for (const stmt of sf.statements) {
    const mods = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    const isExp = mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
    const isDef = mods?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

    if (isExp) {
      if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) {
        map.set(stmt.name.text, fileAbs);
        if (isDef) map.set('default', fileAbs);
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            map.set(decl.name.text, fileAbs);
          }
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      map.set('default', fileAbs);
    } else if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly) {
      if (stmt.moduleSpecifier && ts.isStringLiteral(stmt.moduleSpecifier)) {
        const target = resolveWorkspaceModule(rootDir, fileAbs, stmt.moduleSpecifier.text);
        if (target) {
          const sub = buildExportOriginMap(rootDir, target, cache, visiting);
          if (!stmt.exportClause) {
            for (const [sym, origin] of sub) {
              if (sym !== 'default') map.set(sym, origin);
            }
          } else if (ts.isNamedExports(stmt.exportClause)) {
            for (const el of stmt.exportClause.elements) {
              if (el.isTypeOnly) continue;
              const orig = el.propertyName?.text ?? el.name.text;
              map.set(el.name.text, sub.get(orig) ?? target);
            }
          }
        }
      } else if (stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
        for (const el of stmt.exportClause.elements) {
          if (!el.isTypeOnly) {
            map.set(el.name.text, fileAbs);
          }
        }
      }
    }
  }

  cache.set(fileAbs, map);
  return map;
}

/**
 * Extracts exported component names (preferring PascalCase runtime exports)
 * from a TSX file.
 */
export function extractComponentExports(sourceText: string, fileName = 'Component.tsx'): string[] {
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const allRuntimeExports: string[] = [];

  for (const stmt of sf.statements) {
    const mods = ts.canHaveModifiers(stmt) ? ts.getModifiers(stmt) : undefined;
    const isExp = mods?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);

    if (isExp) {
      if ((ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) && stmt.name) {
        allRuntimeExports.push(stmt.name.text);
      } else if (ts.isVariableStatement(stmt)) {
        for (const decl of stmt.declarationList.declarations) {
          if (ts.isIdentifier(decl.name)) {
            allRuntimeExports.push(decl.name.text);
          }
        }
      }
    } else if (ts.isExportAssignment(stmt)) {
      if (ts.isIdentifier(stmt.expression)) {
        allRuntimeExports.push(stmt.expression.text);
      }
    } else if (ts.isExportDeclaration(stmt) && !stmt.isTypeOnly && stmt.exportClause && ts.isNamedExports(stmt.exportClause)) {
      for (const el of stmt.exportClause.elements) {
        if (!el.isTypeOnly) {
          allRuntimeExports.push(el.name.text);
        }
      }
    }
  }

  const unique = [...new Set(allRuntimeExports)];
  const pascalCase = unique.filter((name) => /^[A-Z][a-zA-Z0-9]*$/.test(name) && !/^[A-Z0-9_]+$/.test(name));
  if (pascalCase.length > 0) return pascalCase;
  if (unique.length > 0) return unique;
  return [path.basename(fileName, path.extname(fileName))];
}

/**
 * Assigns an in-scope component file to one of the 5 component Atomic tiers.
 */
export function classifyAtomicTier(relPath: string): ComponentAtomicTier {
  const rel = toPosix(relPath);
  const base = path.basename(rel);

  // 1. Atoms
  if (/^packages\/ui\/src\/primitives\//.test(rel)) return '1. Atoms';
  if (rel === 'packages/ui/src/widgets/PRBadge.tsx') return '1. Atoms';
  if (rel === 'packages/ui/src/composer/ClauseIcon.tsx') return '1. Atoms';
  if (rel === 'packages/lang/src/react/components/BlockTimerDisplay.tsx') return '1. Atoms';
  if (/\/components\/atoms\//.test(rel)) return '1. Atoms';

  // 2. Molecules vs 3. Organisms inside packages/ui
  if (/^packages\/ui\/src\/widgets\//.test(rel)) {
    if (
      base === 'DashboardView.tsx' ||
      base === 'OutputStatementsTable.tsx' ||
      base === 'ResultsSpreadsheetGrid.tsx' ||
      base === 'WidgetChart.tsx'
    ) {
      return '3. Organisms';
    }
    return '2. Molecules';
  }
  if (/^packages\/ui\/src\/composer\//.test(rel)) {
    if (
      base === 'WqlComposer.tsx' ||
      base === 'QueryObjectBuilder.tsx' ||
      base === 'WqlTextEditor.tsx' ||
      base === 'WqlScopeMap.tsx'
    ) {
      return '3. Organisms';
    }
    return '2. Molecules';
  }
  if (/^packages\/ui\/src\/blocks\//.test(rel)) {
    return base === 'SessionSummaryCard.tsx' ? '2. Molecules' : '3. Organisms';
  }
  if (/^packages\/ui\/src\/dialog\//.test(rel)) return '3. Organisms';

  // 2. Molecules inside playground
  if (/\/components\/molecules\//.test(rel)) return '2. Molecules';
  if (
    rel === 'apps/playground/app/views/notebook-gallery/FeedCard.tsx' ||
    rel === 'apps/playground/app/views/notebook-gallery/FeedIntakeBanner.tsx' ||
    rel === 'apps/playground/app/views/notebook-gallery/MarqueeRow.tsx' ||
    rel === 'apps/playground/app/views/analytics/SampleDataPrompt.tsx' ||
    rel === 'apps/playground/app/views/queriable-list/TextFilterStrip.tsx' ||
    rel === 'apps/playground/app/views/stream/CalendarChrome.tsx' ||
    rel === 'apps/playground/app/views/stream/StreamViewPopover.tsx' ||
    rel === 'apps/playground/app/views/stream/WqlWindowPicker.tsx' ||
    rel === 'apps/playground/app/pages/shared/NewEntryCombo.tsx' ||
    rel === 'apps/playground/app/pages/shared/NoteCardActions.tsx' ||
    rel === 'apps/playground/app/pages/shared/PageActions.tsx' ||
    rel === 'apps/playground/app/pages/shared/PageToolbar.tsx' ||
    rel === 'apps/playground/app/nav/SearchFab.tsx' ||
    rel === 'apps/playground/app/nav/QuickUtilityPopover.tsx' ||
    rel === 'apps/playground/app/nav/SyncActivityUi.tsx' ||
    rel === 'apps/playground/src/panels/page-shells/L3DrawerTrigger.tsx' ||
    rel === 'apps/playground/src/panels/page-shells/StickyGroupHeader.tsx' ||
    rel === 'apps/playground/src/components/organisms/workout/timerPolarityVisuals.tsx' ||
    rel === 'apps/playground/src/components/organisms/analytics/ParsedQueryChips.tsx'
  ) {
    return '2. Molecules';
  }

  // 4. Templates
  if (/^apps\/playground\/src\/templates\//.test(rel)) return '4. Templates';
  if (/^apps\/playground\/src\/panels\/panel-system\//.test(rel)) return '4. Templates';
  if (/^apps\/playground\/src\/panels\/page-shells\/(?:CalendarPageShell|JournalPageShell|CanvasPage|StickyPageHeader|StickyNavPanel)\.tsx$/.test(rel)) {
    return '4. Templates';
  }

  // 5. Pages
  if (/^apps\/playground\/app\/(?:BootRecovery|StorageUpdateScreen)\.tsx$/.test(rel)) return '5. Pages';
  if (/^apps\/playground\/app\/pages\/[^/]+\.tsx$/.test(rel)) return '5. Pages';
  if (/Page\.tsx$/.test(rel)) return '5. Pages';

  // 3. Organisms (default for multi-part panels, editors, timers, nav panels, dialogs)
  return '3. Organisms';
}

/**
 * Partitions an uncovered component cleanly into one of the 4 non-overlapping
 * Wave 2 rollout batches.
 */
export function classifyWave2Batch(relPath: string, tier: ComponentAtomicTier): Wave2BatchId {
  const rel = toPosix(relPath);

  if (tier === '4. Templates' || tier === '5. Pages') {
    return 'templates-pages';
  }

  // Nav controls, stream/library popovers, page action bars, and WQL/analytics dialogs
  if (
    /^apps\/playground\/app\/components\/organisms\/wql\//.test(rel) ||
    rel === 'apps/playground/app/views/analytics/AvailableFieldsPanel.tsx' ||
    rel === 'apps/playground/app/views/analytics/QueryToDashboardDialog.tsx' ||
    rel === 'apps/playground/app/nav/QuickUtilityPopover.tsx' ||
    rel === 'apps/playground/app/nav/SearchFab.tsx' ||
    rel === 'apps/playground/app/nav/SyncActivityUi.tsx' ||
    rel === 'apps/playground/app/pages/shared/NewEntryCombo.tsx' ||
    rel === 'apps/playground/app/pages/shared/NoteCardActions.tsx' ||
    rel === 'apps/playground/app/pages/shared/PageToolbar.tsx' ||
    rel === 'apps/playground/app/views/notebook-gallery/FeedIntakeBanner.tsx' ||
    rel === 'apps/playground/app/views/notebook-gallery/MarqueeRow.tsx' ||
    rel === 'apps/playground/app/views/queriable-list/TextFilterStrip.tsx' ||
    rel === 'apps/playground/app/views/stream/StreamViewPopover.tsx' ||
    rel === 'apps/playground/app/views/stream/WqlWindowPicker.tsx' ||
    rel === 'apps/playground/src/components/molecules/FocusedDialog.tsx' ||
    rel === 'apps/playground/src/panels/page-shells/L3DrawerTrigger.tsx' ||
    rel === 'apps/playground/src/panels/page-shells/StickyGroupHeader.tsx'
  ) {
    return 'organisms-nav-dialogs';
  }

  // Remaining Atoms, Molecules, and packages/ui Analytics & WQL widgets/composer
  if (
    tier === '1. Atoms' ||
    tier === '2. Molecules' ||
    /^packages\/ui\/src\/(?:widgets|blocks|composer)\//.test(rel) ||
    /^apps\/playground\/src\/components\/organisms\/analytics\//.test(rel)
  ) {
    return 'molecules-widgets';
  }

  // Editor, calc-authoring, whiteboard-inspector, timer, clock, cast, runtime panels
  if (
    /\/(?:editor|calc-authoring|workout|track|review|cast|history|metrics|workbench|clock)\//.test(rel) ||
    /^apps\/playground\/src\/(?:clock|panels|views\/runtime)\//.test(rel) ||
    rel.endsWith('/WhiteboardScriptVisualizer.tsx') ||
    rel.endsWith('/CommitGraph.tsx') ||
    rel.endsWith('/GlobalHaltedRunBar.tsx') ||
    rel.endsWith('/SavedNoteEditor.tsx') ||
    rel.endsWith('/TimerIndexPanel.tsx')
  ) {
    return 'organisms-editor-timer';
  }

  return 'organisms-nav-dialogs';
}

function toDisplayComponentName(relPath: string, exportsList: string[]): string {
  const base = path.basename(relPath, '.tsx');
  if (exportsList.includes(base)) return base;
  if (/^[A-Z]/.test(base)) return base;
  if (exportsList.length > 0 && /^[A-Z]/.test(exportsList[0])) return exportsList[0];
  return base
    .split(/[-_]+/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join('');
}

function organismSubgroupFor(relPath: string): string {
  const rel = toPosix(relPath);
  if (
    /^packages\/ui\/src\/(?:widgets|blocks|composer)\//.test(rel) ||
    /\/(?:analytics|wql)\//.test(rel)
  ) {
    return 'Analytics & WQL';
  }
  if (
    /\/(?:editor|calc-authoring|workbench)\//.test(rel) ||
    rel.endsWith('/SavedNoteEditor.tsx') ||
    rel.endsWith('/WhiteboardScriptVisualizer.tsx') ||
    rel.endsWith('/CommitGraph.tsx') ||
    rel.endsWith('/EditorDialog.tsx')
  ) {
    return 'Editor & Authoring';
  }
  if (
    /\/(?:workout|track|review|cast|history|metrics|clock)\//.test(rel) ||
    /^apps\/playground\/src\/(?:clock|panels|views\/runtime)\//.test(rel) ||
    rel.endsWith('/GlobalHaltedRunBar.tsx') ||
    rel.endsWith('/TimerIndexPanel.tsx')
  ) {
    return 'Timer & Cast';
  }
  return 'Navigation, Streams & Dialogs';
}

/**
 * Computes the recommended valid 7-tier Atomic Storybook `title` for a component.
 */
export function recommendStoryTitle(
  relPath: string,
  tier: ComponentAtomicTier,
  exportsList: string[],
): string {
  const name = toDisplayComponentName(relPath, exportsList);
  if (tier === '3. Organisms') {
    return `${tier}/${organismSubgroupFor(relPath)}/${name}`;
  }
  return `${tier}/${name}`;
}

/**
 * Computes a collision-free recommended Storybook story file path for a Wave 2 item.
 */
export function recommendStoryFile(
  relPath: string,
  tier: ComponentAtomicTier,
  exportsList: string[],
): string {
  const name = toDisplayComponentName(relPath, exportsList);
  switch (tier) {
    case '1. Atoms':
      return `apps/storybook/src/atoms/${name}.stories.tsx`;
    case '2. Molecules':
      return `apps/storybook/src/molecules/${name}.stories.tsx`;
    case '3. Organisms': {
      const subgroup = organismSubgroupFor(relPath);
      const dir =
        subgroup === 'Editor & Authoring'
          ? 'editor'
          : subgroup === 'Timer & Cast'
            ? 'timer'
            : subgroup === 'Analytics & WQL'
              ? 'analytics'
              : 'navigation';
      return `apps/storybook/src/organisms/${dir}/${name}.stories.tsx`;
    }
    case '4. Templates':
      return `apps/storybook/src/templates/${name}.stories.tsx`;
    case '5. Pages':
      return `apps/storybook/src/pages/${name}.stories.tsx`;
  }
}

/**
 * Runs the full Storybook coverage & contract audit against a workspace root.
 */
export function analyzeStorybookCoverage(rootDir: string = REPO_ROOT): StorybookCoverageReport {
  // 1. Walk and audit all Storybook stories and MDX files
  const storybookDir = path.join(rootDir, STORYBOOK_ROOT);
  const storyFiles = walkFiles(storybookDir, (name) => name.endsWith('.stories.tsx')).sort();
  const mdxFiles = walkFiles(storybookDir, (name) => name.endsWith('.mdx')).sort();

  const storyAudits: StoryAuditFileResult[] = [];
  const contractViolations: ContractViolation[] = [];
  const coveredByMap = new Map<string, Set<string>>();
  const exportOriginCache = new Map<string, Map<string, string>>();

  for (const storyAbs of storyFiles) {
    const relStory = toPosix(path.relative(rootDir, storyAbs));
    const sourceText = fs.readFileSync(storyAbs, 'utf8');
    const audit = auditStorySource(relStory, sourceText);
    storyAudits.push(audit);
    contractViolations.push(...audit.violations);

    // Collect component imports resolved to defining source files
    const sf = ts.createSourceFile(storyAbs, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    for (const stmt of sf.statements) {
      if (!ts.isImportDeclaration(stmt) || !ts.isStringLiteral(stmt.moduleSpecifier)) continue;
      const ic = stmt.importClause;
      if (!ic || ic.phaseModifier === ts.SyntaxKind.TypeKeyword) continue;

      const targetAbs = resolveWorkspaceModule(rootDir, storyAbs, stmt.moduleSpecifier.text);
      if (!targetAbs) continue;

      const originMap = buildExportOriginMap(rootDir, targetAbs, exportOriginCache);
      const markCovered = (originAbs: string) => {
        const relTarget = toPosix(path.relative(rootDir, originAbs));
        let set = coveredByMap.get(relTarget);
        if (!set) {
          set = new Set();
          coveredByMap.set(relTarget, set);
        }
        set.add(relStory);
      };

      if (ic.name) {
        markCovered(originMap.get('default') ?? targetAbs);
      }
      if (ic.namedBindings && ts.isNamedImports(ic.namedBindings)) {
        for (const el of ic.namedBindings.elements) {
          if (el.isTypeOnly) continue;
          const sym = el.propertyName?.text ?? el.name.text;
          markCovered(originMap.get(sym) ?? targetAbs);
        }
      } else if (ic.namedBindings && ts.isNamespaceImport(ic.namedBindings)) {
        markCovered(targetAbs);
      }
    }
  }

  for (const mdxAbs of mdxFiles) {
    const relMdx = toPosix(path.relative(rootDir, mdxAbs));
    const sourceText = fs.readFileSync(mdxAbs, 'utf8');
    const audit = auditMdxSource(relMdx, sourceText);
    storyAudits.push(audit);
    contractViolations.push(...audit.violations);
  }

  // 2. Scan all candidate TSX files across component scan roots
  const allScannedAbs = COMPONENT_SCAN_ROOTS.flatMap((root) =>
    walkFiles(path.join(rootDir, root), (name) => name.endsWith('.tsx')),
  ).sort();

  const components: ComponentRecord[] = [];
  const excluded: ExcludedFileRecord[] = [];

  for (const absFile of allScannedAbs) {
    const relFile = toPosix(path.relative(rootDir, absFile));
    const rule = matchExclusionRule(relFile);
    if (rule) {
      excluded.push({ file: relFile, ruleId: rule.id, reason: rule.reason });
      continue;
    }

    const sourceText = fs.readFileSync(absFile, 'utf8');
    if (isPureReexportSource(sourceText, relFile)) {
      excluded.push({
        file: relFile,
        ruleId: 'pure-reexport',
        reason: 'Pure re-export shim with no local component implementation',
      });
      continue;
    }

    const tier = classifyAtomicTier(relFile);
    const exportsList = extractComponentExports(sourceText, relFile);
    const stories = [...(coveredByMap.get(relFile) ?? [])].sort();

    components.push({
      file: relFile,
      tier,
      exports: exportsList,
      covered: stories.length > 0,
      coveredBy: stories,
    });
  }

  // 3. Build per-tier summaries & Wave 2 plan
  const tiers = {} as Record<ComponentAtomicTier, TierSummary>;
  const tierCounts = {} as Record<ComponentAtomicTier, { total: number; covered: number; uncovered: number }>;
  for (const tier of COMPONENT_ATOMIC_TIERS) {
    const tierComponents = components.filter((c) => c.tier === tier);
    const coveredFiles = tierComponents.filter((c) => c.covered).map((c) => c.file);
    const uncoveredFiles = tierComponents.filter((c) => !c.covered).map((c) => c.file);
    tiers[tier] = {
      tier,
      total: tierComponents.length,
      covered: coveredFiles.length,
      uncovered: uncoveredFiles.length,
      coveredFiles,
      uncoveredFiles,
    };
    tierCounts[tier] = {
      total: tierComponents.length,
      covered: coveredFiles.length,
      uncovered: uncoveredFiles.length,
    };
  }

  const batches: Record<Wave2BatchId, Wave2PlanItem[]> = {
    'molecules-widgets': [],
    'organisms-editor-timer': [],
    'organisms-nav-dialogs': [],
    'templates-pages': [],
  };

  for (const comp of components) {
    if (comp.covered) continue;
    const batchId = classifyWave2Batch(comp.file, comp.tier);
    const item: Wave2PlanItem = {
      file: comp.file,
      exports: comp.exports,
      tier: comp.tier,
      recommendedTitle: recommendStoryTitle(comp.file, comp.tier, comp.exports),
      recommendedStoryFile: recommendStoryFile(comp.file, comp.tier, comp.exports),
    };
    if (comp.tier === '1. Atoms') {
      item.wave1ExpectedOwner = 'atoms-reorg';
    }
    batches[batchId].push(item);
  }

  const batchCounts: Record<Wave2BatchId, number> = {
    'molecules-widgets': batches['molecules-widgets'].length,
    'organisms-editor-timer': batches['organisms-editor-timer'].length,
    'organisms-nav-dialogs': batches['organisms-nav-dialogs'].length,
    'templates-pages': batches['templates-pages'].length,
  };

  const coveredCount = components.filter((c) => c.covered).length;
  const uncoveredCount = components.length - coveredCount;

  const wave2Plan: Wave2CoveragePlan = {
    generatedBy: 'bun scripts/check-storybook-coverage.ts --write-plan',
    note: 'Partition of all uncovered in-scope UI components into 4 non-overlapping Wave 2 rollout batches. Entries marked wave1ExpectedOwner="atoms-reorg" are expected to be covered when Wave 1 merges; re-run --write-plan post-Wave-1 to prune covered atoms automatically.',
    summary: {
      totalInScope: components.length,
      coveredCount,
      uncoveredCount,
      tierCounts,
      batchCounts,
    },
    batches,
  };

  const violationsByKind: Record<ContractViolationKind, number> = {
    'invalid-title': 0,
    'missing-title': 0,
    'missing-autodocs': 0,
    'dead-controls': 0,
  };
  for (const v of contractViolations) {
    violationsByKind[v.kind]++;
  }

  const coveragePercent =
    components.length === 0 ? 100 : Math.round((coveredCount / components.length) * 1000) / 10;

  return {
    rootDir,
    summary: {
      totalScannedTsx: allScannedAbs.length,
      excludedCount: excluded.length,
      inScopeCount: components.length,
      coveredCount,
      uncoveredCount,
      coveragePercent,
      storyFileCount: storyFiles.length,
      mdxFileCount: mdxFiles.length,
      contractViolationCount: contractViolations.length,
      violationsByKind,
    },
    tiers,
    components,
    excluded,
    storyAudits,
    contractViolations,
    wave2Plan,
  };
}

/**
 * Formats a concise human-readable report for CLI `--report` output.
 */
export function formatHumanReport(report: StorybookCoverageReport): string {
  const lines: string[] = [];
  const { summary, tiers, contractViolations, wave2Plan } = report;

  lines.push('Storybook Coverage & Contract Gate Report');
  lines.push('=========================================');
  lines.push(
    `In-scope UI components: ${summary.coveredCount}/${summary.inScopeCount} covered (${summary.coveragePercent}%) | ${summary.uncoveredCount} uncovered | ${summary.excludedCount} excluded`,
  );
  lines.push(
    `Audited Storybook files: ${summary.storyFileCount} *.stories.tsx, ${summary.mdxFileCount} *.mdx`,
  );
  lines.push('');
  lines.push('Coverage by Atomic Tier:');
  for (const tier of COMPONENT_ATOMIC_TIERS) {
    const t = tiers[tier];
    const pct = t.total === 0 ? 100 : Math.round((t.covered / t.total) * 1000) / 10;
    lines.push(`  ${tier.padEnd(14)} ${String(t.covered).padStart(3)}/${String(t.total).padEnd(3)} covered (${String(pct).padStart(5)}%)  |  ${t.uncovered} uncovered`);
  }

  lines.push('');
  lines.push('Wave 2 Rollout Batches (uncovered components):');
  for (const batchId of WAVE2_BATCH_IDS) {
    const items = wave2Plan.batches[batchId];
    const wave1Expected = items.filter((i) => i.wave1ExpectedOwner).length;
    const suffix = wave1Expected > 0 ? ` (${wave1Expected} expected from Wave 1 atoms-reorg)` : '';
    lines.push(`  ${batchId.padEnd(24)} ${String(items.length).padStart(3)} component(s)${suffix}`);
  }

  lines.push('');
  lines.push(
    `Contract Violations: ${summary.contractViolationCount} total` +
      ` (invalid-title=${summary.violationsByKind['invalid-title']},` +
      ` missing-title=${summary.violationsByKind['missing-title']},` +
      ` missing-autodocs=${summary.violationsByKind['missing-autodocs']},` +
      ` dead-controls=${summary.violationsByKind['dead-controls']})`,
  );

  if (contractViolations.length > 0) {
    const grouped = new Map<string, ContractViolation[]>();
    for (const v of contractViolations) {
      let list = grouped.get(v.file);
      if (!list) {
        list = [];
        grouped.set(v.file, list);
      }
      list.push(v);
    }
    for (const [file, list] of [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      for (const v of list) {
        const storyTag = v.storyName ? ` [${v.storyName}]` : '';
        lines.push(`  [${v.kind}] ${file}:${v.line}${storyTag} — ${v.message}`);
      }
    }
  } else {
    lines.push('  All Storybook contract checks passed.');
  }

  return lines.join('\n');
}

export function writeCoveragePlan(
  report: StorybookCoverageReport,
  outputPath: string = path.join(REPO_ROOT, DEFAULT_PLAN_PATH),
): void {
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, `${JSON.stringify(report.wave2Plan, null, 2)}\n`, 'utf8');
}

function parseCliArgs(argv: string[]): {
  rootDir: string;
  json: boolean;
  strict: boolean;
  checkContracts: boolean;
  writePlanPath: string | null;
} {
  let rootDir = REPO_ROOT;
  let json = false;
  let strict = false;
  let checkContracts = false;
  let writePlanPath: string | null = null;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      json = true;
    } else if (arg === '--strict') {
      strict = true;
    } else if (arg === '--check-contracts') {
      checkContracts = true;
    } else if (arg === '--root' && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1]);
      i++;
    } else if (arg === '--write-plan') {
      const next = argv[i + 1];
      if (next && !next.startsWith('--')) {
        writePlanPath = path.resolve(rootDir, next);
        i++;
      } else {
        writePlanPath = path.join(rootDir, DEFAULT_PLAN_PATH);
      }
    }
  }

  return { rootDir, json, strict, checkContracts, writePlanPath };
}

if (import.meta.main) {
  const args = parseCliArgs(process.argv.slice(2));
  const report = analyzeStorybookCoverage(args.rootDir);

  if (args.writePlanPath) {
    writeCoveragePlan(report, args.writePlanPath);
  }

  if (args.json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(formatHumanReport(report));
    if (args.writePlanPath) {
      console.log(`\nWrote Wave 2 coverage plan to ${toPosix(path.relative(args.rootDir, args.writePlanPath))}`);
    }
  }

  if (args.strict) {
    if (report.summary.contractViolationCount > 0 || report.summary.uncoveredCount > 0) {
      console.error(
        `\nStorybook strict gate FAILED: ${report.summary.contractViolationCount} contract violation(s), ${report.summary.uncoveredCount} uncovered component(s).`,
      );
      process.exit(1);
    }
  } else if (args.checkContracts) {
    if (report.summary.contractViolationCount > 0) {
      console.error(
        `\nStorybook contract gate FAILED: ${report.summary.contractViolationCount} contract violation(s).`,
      );
      process.exit(1);
    }
  }
}
