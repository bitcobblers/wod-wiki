/**
 * legacyReceiverCss.test.ts — the receiver's CSS floor.
 *
 * The Cast Android TV engine is Chromium 92. Any CSS feature it lacks is
 * silently dropped by the engine, which is how the TV timer ended up with no
 * padding, no gaps and no clock size: the TV timer surface sizes itself in
 * container-query units (`cqw`), a Chromium 105 feature.
 */

import { describe, expect, it } from 'bun:test';
import { lowerReceiverCss } from './legacyReceiverCss';

const lower = (css: string): string => lowerReceiverCss(css, 'test.css').code;

describe('lowerReceiverCss', () => {
    it('unwraps @layer blocks (including nested @layer imports) so the engine keeps the rules', () => {
        const out = lower('@layer ui-sdk;@layer components{@layer ui-sdk{.a{color:red}}}');

        expect(out).toContain('color:red');
        expect(out).not.toContain('@layer');
    });

    it('drops @property registrations', () => {
        const out = lower('@property --x{syntax:"<length>"}');

        expect(out).not.toContain('@property');
    });

    it('drops :has() rules and inert container declarations', () => {
        const out = lower('.a:has(.b){color:red}.c{container-type:inline-size;color:blue}');

        expect(out).not.toContain(':has(');
        expect(out).not.toContain('container-type');
        expect(out).toMatch(/color:(blue|#00f)/);
    });

    it('rewrites container-query units to viewport units', () => {
        const out = lower('.a{font-size:21cqw;padding:3cqw 4cqw;gap:1.2cqw;height:8.6cqh}');

        expect(out).toContain('font-size:21vw');
        expect(out).toContain('padding:3vw 4vw');
        expect(out).toContain('gap:1.2vw');
        expect(out).toContain('height:8.6vh');
        expect(out).not.toContain('cqw');
        expect(out).not.toContain('cqh');
    });

    it('rewrites dynamic viewport units', () => {
        const out = lower('.a{height:100dvh;min-height:calc(100dvh - 65px)}');

        expect(out).toContain('height:100vh');
        expect(out).toContain('min-height:calc(100vh - 65px)');
        expect(out).not.toContain('dvh');
    });

    it('folds individual transform properties into the transform shorthand', () => {
        const out = lower('.a{translate:var(--tw-translate-x) var(--tw-translate-y)}');
        expect(out).toContain('transform:translate(var(--tw-translate-x),var(--tw-translate-y))');

        const rotated = lower('.b{rotate:-45deg}');
        expect(rotated).toContain('transform:rotate(-45deg)');

        const scaled = lower('.c{scale:var(--tw-scale-x) var(--tw-scale-y)}');
        expect(scaled).toContain('transform:scale(var(--tw-scale-x),var(--tw-scale-y))');
    });

    it('applies individual transform properties before the transform shorthand', () => {
        const out = lower('.a{transform:rotate(3deg);translate:var(--tw-translate-x) var(--tw-translate-y)}');

        expect(out).toContain('transform:translate(var(--tw-translate-x),var(--tw-translate-y)) rotate(3deg)');
    });

    it('leaves escaped class names intact so the rules still match the markup', () => {
        // Tailwind escapes the unit into the class name: the markup carries
        // `h-[100dvh]`, so the selector must keep the original spelling.
        const out = lower('.h-\\[100dvh\\]{height:100dvh}');

        expect(out).toContain('.h-\\[100dvh\\]');
        expect(out).toContain('height:100vh');
    });

    it('lowers Tailwind v4 color-mix() HSL token opacity fallbacks to slash-alpha HSL for Chrome 92', () => {
        const css = `
            .dark { --primary: 210 52% 78%; --metric-time: 210 35% 64%; --color-amber-400: oklch(82.8% .189 84.429); --ui-primary: hsl(var(--primary)); }
            .bg-primary\\/15 { background-color: hsl(var(--primary)); }
            @supports (color: color-mix(in lab, red, red)) {
                .bg-primary\\/15 { background-color: color-mix(in oklab, hsl(var(--primary)) 15%, transparent); }
            }
            .bg-metric-time\\/15 { background-color: hsl(var(--metric-time)); }
            @supports (color: color-mix(in lab, red, red)) {
                .bg-metric-time\\/15 { background-color: color-mix(in oklab, hsl(var(--metric-time)) 15%, transparent); }
            }
            .border-amber-400\\/30 { border-color: var(--color-amber-400); }
            @supports (color: color-mix(in lab, red, red)) {
                .border-amber-400\\/30 { border-color: color-mix(in oklab, var(--color-amber-400) 30%, transparent); }
            }
            .shadow-primary\\/20 { --tw-shadow-color: hsl(var(--primary)); }
            @supports (color: color-mix(in lab, red, red)) {
                .shadow-primary\\/20 { --tw-shadow-color: color-mix(in oklab, color-mix(in oklab, hsl(var(--primary)) 20%, transparent) var(--tw-shadow-alpha), transparent); }
            }
        `;
        const out = lower(css);

        // Chrome 92 fallback rules must carry translucent alpha instead of opaque token colors
        expect(out).toContain('.bg-primary\\/15{background-color:hsl(var(--primary) / .15)}');
        expect(out).toContain('.bg-metric-time\\/15{background-color:hsl(var(--metric-time) / .15)}');
        // Static oklch variable lowers to 8-digit hex with alpha for Chrome 92
        expect(out).toMatch(/\.border-amber-400\\\/30\{border-color:#[0-9a-f]{8}/);
        // Nested Tailwind v4 shadow color-mix() unwraps cleanly for Chrome 92
        expect(out).toContain('.shadow-primary\\/20{--tw-shadow-color:hsl(var(--primary) / .2)}');
    });
});
