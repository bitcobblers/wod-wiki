/**
 * legacyReceiverCss.ts — lower receiver CSS to the Cast Android TV floor.
 *
 * The receiver runs on the Cast Android TV engine: Chromium 92 (CrKey UA,
 * verified on a real device). Three passes, in order:
 *
 *   1. postcss
 *      a. unwrap `@layer` blocks — Tailwind v4 emits every rule inside
 *         `@layer`, and Chromium < 99 discards those blocks wholesale, so the
 *         receiver would render with no styling at all.
 *      b. drop `@property` registrations — unsupported; old parsers skip them.
 *      c. container-query units (`cqw`, `cqh`, …) → viewport units. The TV
 *         timer surface sizes its padding, gaps, clock type and buttons
 *         against its `@container` root, and Chromium 92 has no container
 *         queries: every `cqw` declaration is dropped, so the timer collapses
 *         (no padding, no gaps, no clock size, buttons at zero size).
 *         The receiver's timer surface is full-bleed (`h-screen w-screen`),
 *         so the container is the viewport and `cqw` → `vw` is faithful
 *         there. It is not exact: a container-query unit resolves against the
 *         container's *content* box (inside the surface's own padding),
 *         while `vw` resolves against the viewport — the legacy sizes come
 *         out ~9% larger on a 1280px screen. The layout is right and nothing
 *         overflows; the scale is a shade off the design.
 *      d. dynamic viewport units (`dvh`, `svh`, `lvh`, …) → `vh`/`vw`
 *         (Chromium 108+).
 *      e. individual transform properties (`translate`, `rotate`, `scale` —
 *         Chromium 104+) → the `transform` shorthand, applied in the spec
 *         order (translate → rotate → scale, then the shorthand).
 *   2. lightningcss at chrome 87 — lowers oklch/lab colors to hex/rgb
 *      fallbacks, keeping modern values behind `@supports` upgrades.
 *
 * The CSS *selectors* are never rewritten: Tailwind escapes units into class
 * names (`.h-\[100dvh\]`), and those class names must keep matching the
 * markup. Only declaration values are rewritten.
 */

import postcss from 'postcss';
import { transform as lightningTransform } from 'lightningcss';

/** lightningcss packs versions as `major << 16 | minor << 8 | patch`. */
const CHROME_TARGET = 87 << 16;

/**
 * Unit rewrites. Each entry maps a unit to its viewport equivalent; the
 * numeric factor is preserved.
 */
const UNIT_REWRITES: ReadonlyArray<{
    pattern: RegExp;
    replace: (factor: string) => string;
}> = [
    // Container-query units (Chromium 105+).
    { pattern: /(\d*\.?\d+)cqw\b/g, replace: (f) => `${f}vw` },
    { pattern: /(\d*\.?\d+)cqh\b/g, replace: (f) => `${f}vh` },
    { pattern: /(\d*\.?\d+)cqi\b/g, replace: (f) => `${f}vw` },
    { pattern: /(\d*\.?\d+)cqb\b/g, replace: (f) => `${f}vw` },
    { pattern: /(\d*\.?\d+)cqmin\b/g, replace: (f) => `min(${f}vw,${f}vh)` },
    { pattern: /(\d*\.?\d+)cqmax\b/g, replace: (f) => `max(${f}vw,${f}vh)` },
    // Dynamic viewport units (Chromium 108+).
    { pattern: /(\d*\.?\d+)[dsl]vh\b/g, replace: (f) => `${f}vh` },
    { pattern: /(\d*\.?\d+)[dsl]vw\b/g, replace: (f) => `${f}vw` },
    { pattern: /(\d*\.?\d+)[dsl]vmin\b/g, replace: (f) => `min(${f}vw,${f}vh)` },
    { pattern: /(\d*\.?\d+)[dsl]vmax\b/g, replace: (f) => `max(${f}vw,${f}vh)` },
];

/** Split a value on top-level whitespace (whitespace inside functions stays). */
function splitTopLevel(value: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const char of value) {
        if (char === '(') depth += 1;
        else if (char === ')') depth -= 1;
        if (/\s/.test(char) && depth === 0) {
            if (current) parts.push(current);
            current = '';
            continue;
        }
        current += char;
    }
    if (current) parts.push(current);
    return parts;
}

/**
 * Fold the individual transform properties of one rule into a single
 * `transform` declaration, in the order the spec applies them
 * (translate → rotate → scale, then the `transform` shorthand).
 */
function foldTransformProperties(root: postcss.Root): void {
    root.walkRules((rule) => {
        const translate: string[] = [];
        const rotate: string[] = [];
        const scale: string[] = [];

        rule.each((node) => {
            if (node.type !== 'decl') return;
            if (node.prop === 'translate') {
                translate.push(...splitTopLevel(node.value));
                node.remove();
            } else if (node.prop === 'rotate') {
                // The `rotate` property takes an angle plus an optional axis;
                // Tailwind emits one angle per axis, and the x axis is the one
                // utilities use. The legacy `rotate()` takes a single angle.
                const [angle] = splitTopLevel(node.value);
                if (angle) rotate.push(angle);
                node.remove();
            } else if (node.prop === 'scale') {
                scale.push(...splitTopLevel(node.value));
                node.remove();
            }
        });

        if (!translate.length && !rotate.length && !scale.length) return;

        const parts: string[] = [];
        if (translate.length) parts.push(`translate(${translate.join(',')})`);
        if (rotate.length) parts.push(`rotate(${rotate.join(',')})`);
        if (scale.length) parts.push(`scale(${scale.join(',')})`);
        const composed = parts.join(' ');

        const shorthand = rule.nodes?.find(
            (node): node is postcss.Declaration => node.type === 'decl' && node.prop === 'transform',
        );
        if (shorthand) {
            // The individual properties apply before the shorthand.
            shorthand.value = `${composed} ${shorthand.value}`;
        } else {
            rule.append({ prop: 'transform', value: composed });
        }
    });
}

/** Rewrite unsupported units in declaration values (never in selectors). */
function lowerUnits(root: postcss.Root): void {
    root.walkDecls((decl) => {
        if (!decl.value) return;
        let value = decl.value;
        for (const { pattern, replace } of UNIT_REWRITES) {
            value = value.replace(pattern, (_match, factor: string) => replace(factor));
        }
        decl.value = value;
    });
}

/**
 * Collect custom property definitions from `:root` and `.dark` rules so
 * `color-mix()` lowering can resolve static palette variables (`--color-*`,
 * `--ui-*`). `.dark` wins over `:root` because the TV receiver always runs
 * in dark mode (`document.documentElement.classList.add('dark')`).
 */
function collectThemeVars(root: postcss.Root): Map<string, string> {
    const rootVars = new Map<string, string>();
    const darkVars = new Map<string, string>();

    root.walkRules((rule) => {
        const selectors = rule.selector.split(',').map((s) => s.trim());
        const isRoot = selectors.some((s) => s === ':root' || s === ':host');
        const isDark = selectors.some((s) => s === '.dark');
        if (!isRoot && !isDark) return;

        rule.each((node) => {
            if (node.type !== 'decl' || !node.prop.startsWith('--')) return;
            const val = node.value.trim();
            if (!val) return;
            if (isDark) darkVars.set(node.prop, val);
            else rootVars.set(node.prop, val);
        });
    });

    const merged = new Map<string, string>(rootVars);
    for (const [k, v] of darkVars.entries()) {
        merged.set(k, v);
    }
    return merged;
}

function formatAlpha(pct: number): string {
    const clamped = Math.max(0, Math.min(100, pct)) / 100;
    return Number(clamped.toFixed(4)).toString();
}

function applyAlphaToColorExpr(
    expr: string,
    alphaStr: string,
    varMap: Map<string, string>,
    depth = 0,
): string | null {
    if (depth > 4) return null;
    const trimmed = expr.trim();

    // Tailwind v4 semantic HSL channel variables: `hsl(var(--primary))` -> `hsl(var(--primary) / 0.15)`
    // Space-separated CSS Color 4 slash-alpha HSL is supported since Chrome 65 (well below Chrome 92).
    const hslVarMatch = /^hsl\(\s*(var\(--[A-Za-z0-9_-]+\))\s*\)$/.exec(trimmed);
    if (hslVarMatch?.[1]) {
        return `hsl(${hslVarMatch[1]} / ${alphaStr})`;
    }

    // CSS variable reference: resolve through `:root` / `.dark` definitions.
    const varMatch = /^var\(\s*(--[A-Za-z0-9_-]+)\s*\)$/.exec(trimmed);
    if (varMatch?.[1]) {
        const resolved = varMap.get(varMatch[1]);
        if (!resolved) return null;
        return applyAlphaToColorExpr(resolved, alphaStr, varMap, depth + 1);
    }

    // Hex colors (#rgb or #rrggbb) -> rgba(r, g, b, alpha)
    const hexMatch = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(trimmed);
    if (hexMatch?.[1]) {
        const hex = hexMatch[1];
        const full = hex.length === 3
            ? `${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`
            : hex;
        const r = Number.parseInt(full.slice(0, 2), 16);
        const g = Number.parseInt(full.slice(2, 4), 16);
        const b = Number.parseInt(full.slice(4, 6), 16);
        return `rgba(${r}, ${g}, ${b}, ${alphaStr})`;
    }

    // Modern/functional colors without an existing alpha slash: inject `/ alpha` so
    // lightningcss at Chrome 87 compiles oklch/lab/rgb/hsl directly into #rrggbbaa.
    const fnMatch = /^(oklch|oklab|lab|lch|rgb|hsl)\(([^/()]+)\)$/.exec(trimmed);
    if (fnMatch?.[1] && fnMatch[2]) {
        return `${fnMatch[1]}(${fnMatch[2].trim()} / ${alphaStr})`;
    }

    return null;
}

function splitTopLevelCommas(input: string): string[] {
    const parts: string[] = [];
    let depth = 0;
    let current = '';
    for (const ch of input) {
        if (ch === '(') depth += 1;
        else if (ch === ')') depth -= 1;
        if (ch === ',' && depth === 0) {
            parts.push(current.trim());
            current = '';
            continue;
        }
        current += ch;
    }
    if (current.trim()) parts.push(current.trim());
    return parts;
}

/**
 * Rewrite `color-mix(in <space>, <color> <pct>%, transparent)` inside a CSS
 * declaration value into a Chromium 92-compatible alpha color expression.
 * Returns `null` when nothing could be rewritten.
 */
function rewriteColorMixInValue(value: string, varMap: Map<string, string>): string | null {
    if (!value.includes('color-mix(')) return null;

    let result = '';
    let idx = 0;
    let changed = false;

    while (idx < value.length) {
        const start = value.indexOf('color-mix(', idx);
        if (start === -1) {
            result += value.slice(idx);
            break;
        }
        result += value.slice(idx, start);

        // Scan to the matching closing parenthesis for this color-mix(...) call.
        let cursor = start + 'color-mix('.length;
        let depth = 1;
        while (cursor < value.length && depth > 0) {
            if (value[cursor] === '(') depth += 1;
            else if (value[cursor] === ')') depth -= 1;
            cursor += 1;
        }
        if (depth !== 0) {
            result += value.slice(start);
            break;
        }

        const fullCall = value.slice(start, cursor);
        const inner = value.slice(start + 'color-mix('.length, cursor - 1);
        const args = splitTopLevelCommas(inner);

        let replacement: string | null = null;
        if (args.length === 3 && /^in\s+(?:oklab|srgb|lab)\b/i.test(args[0] ?? '')) {
            const [, arg1, arg2] = args;
            let colorPart: string | null = null;
            if (arg2?.toLowerCase() === 'transparent' && arg1) {
                colorPart = arg1;
            } else if (arg1?.toLowerCase() === 'transparent' && arg2) {
                colorPart = arg2;
            }
            if (colorPart) {
                const trimmedPart = colorPart.trim();
                const pctMatch = /^(.+?)\s+(\d+(?:\.\d+)?)%$/.exec(trimmedPart);
                if (pctMatch?.[1] && pctMatch[2]) {
                    const pct = Number.parseFloat(pctMatch[2]);
                    if (Number.isFinite(pct)) {
                        replacement = applyAlphaToColorExpr(pctMatch[1], formatAlpha(pct), varMap);
                    }
                } else {
                    // Tailwind v4 shadow utilities wrap an inner color-mix() in a dynamic alpha
                    // multiplier (e.g. `color-mix(in oklab, color-mix(in oklab, hsl(var(--primary)) 20%, transparent) var(--tw-shadow-alpha), transparent)`).
                    // Lower using the default 100% outer alpha by unwrapping the inner color-mix().
                    const varAlphaMatch = /^(.+?)\s+var\(--[A-Za-z0-9_-]+\)$/.exec(trimmedPart);
                    if (varAlphaMatch?.[1]?.includes('color-mix(')) {
                        replacement = rewriteColorMixInValue(varAlphaMatch[1], varMap);
                    }
                }
            }
        }

        if (replacement) {
            result += replacement;
            changed = true;
        } else {
            result += fullCall;
        }
        idx = cursor;
    }

    return changed ? result : null;
}

/**
 * Lower Tailwind v4's `color-mix()` alpha utilities so Chromium 92 renders
 * true translucent surfaces instead of Tailwind's 100%-opaque fallback colors.
 *
 * Tailwind emits:
 *   .bg-primary\/15 { background-color: hsl(var(--primary)); }
 *   @supports (color: color-mix(in lab, red, red)) {
 *     .bg-primary\/15 { background-color: color-mix(in oklab, hsl(var(--primary)) 15%, transparent); }
 *   }
 *
 * Chromium 92 skips the `@supports` block and falls back to opaque
 * `hsl(var(--primary))`, turning `bg-primary/15 text-primary` pills into solid
 * unreadable blocks. This pass replaces the fallback declaration with
 * `hsl(var(--primary) / 0.15)` (or `rgba(...)` for static palette colors).
 */
function lowerColorMixAlpha(root: postcss.Root): void {
    const varMap = collectThemeVars(root);

    root.walkAtRules('supports', (atRule) => {
        if (!atRule.params.includes('color-mix')) return;

        // Track preceding sibling rule (Tailwind emits fallback rule right before @supports).
        const prevSibling = atRule.prev();
        const prevRule = prevSibling && prevSibling.type === 'rule' ? prevSibling : null;

        atRule.walkRules((rule) => {
            const loweredDecls: Array<{ prop: string; value: string; important: boolean }> = [];
            rule.each((node) => {
                if (node.type !== 'decl') return;
                const lowered = rewriteColorMixInValue(node.value, varMap);
                if (lowered) {
                    loweredDecls.push({ prop: node.prop, value: lowered, important: node.important });
                }
            });
            if (loweredDecls.length === 0) return;

            if (prevRule && prevRule.selector === rule.selector) {
                for (const decl of loweredDecls) {
                    const existing = prevRule.nodes?.find(
                        (n): n is postcss.Declaration => n.type === 'decl' && n.prop === decl.prop,
                    );
                    if (existing) {
                        existing.value = decl.value;
                        existing.important = decl.important;
                    } else {
                        prevRule.append({ prop: decl.prop, value: decl.value, important: decl.important });
                    }
                }
            } else {
                const fallbackRule = postcss.rule({ selector: rule.selector });
                for (const decl of loweredDecls) {
                    fallbackRule.append({ prop: decl.prop, value: decl.value, important: decl.important });
                }
                atRule.before(fallbackRule);
            }
        });
    });

    // Also lower any standalone (non-@supports) color-mix() declarations in place.
    root.walkDecls((decl) => {
        if (!decl.value.includes('color-mix(')) return;
        let parent: postcss.Container | postcss.Document | undefined = decl.parent;
        while (parent) {
            if (parent.type === 'atrule' && (parent as postcss.AtRule).name === 'supports') return;
            parent = parent.parent;
        }
        const lowered = rewriteColorMixInValue(decl.value, varMap);
        if (lowered) decl.value = lowered;
    });
}

/**
 * Lower a receiver stylesheet to the Chromium 92 feature floor.
 *
 * @param css     Stylesheet source (as emitted by the Vite CSS pipeline).
 * @param filename Name used for source maps and error messages.
 */
export function lowerReceiverCss(css: string, filename: string): { code: string; map?: string } {
    const root = postcss.parse(css, { from: filename });

    // 1a. @layer blocks: unwrap in document order (loop for nested @layer imports).
    let hadLayer = true;
    while (hadLayer) {
        hadLayer = false;
        root.walkAtRules('layer', (rule) => {
            hadLayer = true;
            if (rule.nodes && rule.nodes.length > 0) {
                rule.replaceWith(...rule.nodes);
            } else {
                rule.remove();
            }
        });
    }
    // 1b. @property registrations.
    root.walkAtRules('property', (rule) => {
        rule.remove();
    });

    // 1b2. `:has()` selectors (Chromium 105+). The engine drops such a rule
    // whole — including the other selectors in its list — so removing it
    // here preserves the rendered result and keeps the sheet small.
    root.walkRules((rule) => {
        if (rule.selector.includes(':has(')) rule.remove();
    });

    // 1b3. `container-type` / `container-name` (Chromium 105+). Without
    // container queries the container is inert — the units it sized have
    // been rewritten to viewport units already.
    root.walkDecls((decl) => {
        if (/^container(-type|-name)?$/.test(decl.prop)) decl.remove();
    });

    // 1c-1e. Units and transform properties.
    lowerUnits(root);
    foldTransformProperties(root);

    // 1f. Lower `color-mix()` alpha utilities so Chromium 92 gets translucent
    // fallbacks instead of 100%-opaque token colors.
    lowerColorMixAlpha(root);

    // 2. Colors and any remaining modern syntax.
    const { code, map } = lightningTransform({
        filename,
        code: Buffer.from(root.toString()),
        minify: true,
        sourceMap: true,
        targets: { chrome: CHROME_TARGET },
    });
    return {
        code: typeof code === 'string' ? code : Buffer.from(code).toString('utf-8'),
        map: map ? Buffer.from(map).toString('utf-8') : undefined,
    };
}
