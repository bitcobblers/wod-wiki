import { describe, expect, it } from 'bun:test';
import { ROUTE_PATTERNS } from '../apps/playground/src/lib/routePatterns';
import { buildShell, collectFiniteAppRouteShells, FINITE_ROUTE_META } from './generate-static-shells';

describe('generate-static-shells finite app routes (#1119)', () => {
  const shells = collectFiniteAppRouteShells();
  const shellRoutes = shells.map((s) => s.route);

  it('emits a shell for every finite parameter-less non-root ROUTE_PATTERNS entry', () => {
    const expected = Object.values(ROUTE_PATTERNS).filter(
      (pattern) => pattern !== '/' && !pattern.includes(':') && !pattern.includes('*'),
    );
    for (const route of expected) {
      expect(shellRoutes).toContain(route);
    }
    expect(shellRoutes).toHaveLength(new Set(expected).size);
  });

  it('never emits parameterised or retired route patterns', () => {
    const retired = [
      '/collections',
      '/catalogs',
      '/c/:slug',
      '/analytics',
      '/analytics/explorer',
      '/dashboard',
      '/feed',
      '/playgrounds',
      '/legacy',
    ];
    for (const route of shellRoutes) {
      expect(route).not.toContain(':');
      expect(route).not.toContain('*');
      expect(route.startsWith('/collections/')).toBe(false);
      expect(retired).not.toContain(route);
    }
    expect(shellRoutes).not.toContain('/day/:date');
    expect(shellRoutes).not.toContain('/note/:noteId');
    expect(shellRoutes).not.toContain('/run/:runtimeId');
    expect(shellRoutes).not.toContain('/effort/:slug');
  });

  it('gives every finite route non-empty metadata and injects metadata-only head tags', () => {
    for (const { route, title, desc } of shells) {
      expect(FINITE_ROUTE_META[route]?.title ?? title).toBeTruthy();
      expect(desc.length).toBeGreaterThan(10);
    }
    const template = '<html><head><title>Wod.Wiki</title></head><body><div id="root"></div></body></html>';
    const html = buildShell(template, 'Journal', 'Daily training journal', '/journal');
    expect(html).toContain('<title>Journal — Wod.Wiki</title>');
    expect(html).toContain('<link rel="canonical" href="https://wod.wiki/journal" />');
    expect(html).toContain('property="og:image"');
    expect(html).toContain('<body><div id="root"></div></body>');
  });
});
