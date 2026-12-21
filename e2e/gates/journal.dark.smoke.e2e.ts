import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { waitForFeedReady } from '../helpers/feedReadiness';

/**
 * Dark-theme gate (journal-dark project): key playground routes boot with the
 * Arctic Frost dark theme actually applied (`html.dark` + `--background` token),
 * pass WCAG 2.0/2.1 Level A & AA checks (with only the narrow pre-existing
 * carve-outs matching `a11y-and-touch.mobile.smoke.e2e.ts`), and emit zero
 * uncaught `pageerror`s.
 */

const ROUTES = ['/', '/journal', '/notebooks', '/efforts', '/dashboards', '/playground/hello-world'];
const DARK_BG_RAW = '222 16% 21%';
const LIGHT_BG_RAW = '40 20% 96%';

// Stable ADR-0014 scenario IDs per route — QA parses these from JUnit output.
const ROUTE_SCENARIO_IDS: Record<string, string> = {
  '/': '[GAT-02.01]',
  '/journal': '[GAT-02.02]',
  '/notebooks': '[GAT-02.03]',
  '/efforts': '[GAT-02.04]',
  '/dashboards': '[GAT-02.05]',
  '/playground/hello-world': '[GAT-02.06]',
};

interface FormattedViolation {
  id: string;
  impact: string | null | undefined;
  nodes: Array<{
    target: unknown;
    failureSummary: string | undefined;
  }>;
}

function formatViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): FormattedViolation[] {
  return violations.map(({ id, impact, nodes }) => ({
    id,
    impact,
    nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
  }));
}

function filterKnownPreExistingViolations(
  violations: Awaited<ReturnType<AxeBuilder['analyze']>>['violations'],
): Awaited<ReturnType<AxeBuilder['analyze']>>['violations'] {
  return violations
    .map((violation) => {
      if (violation.id !== 'color-contrast' && violation.id !== 'nested-interactive') {
        return violation;
      }
      const unexpectedNodes = violation.nodes.filter((node) => {
        const html = node.html;
        const targets = node.target.map((t) => (Array.isArray(t) ? t.join(' ') : String(t)));
        if (
          violation.id === 'nested-interactive' &&
          html.includes('sm:flex-nowrap items-center gap-3 sm:gap-4 px-4')
        ) {
          return false;
        }
        if (
          violation.id === 'color-contrast' &&
          (html.includes('text-muted-foreground/') ||
            html.includes('text-emerald-600') ||
            html.includes('text-green-600') ||
            targets.some((s) => s.includes('explorer-meta')))
        ) {
          return false;
        }
        return true;
      });
      return unexpectedNodes.length > 0 ? { ...violation, nodes: unexpectedNodes } : null;
    })
    .filter((v): v is NonNullable<typeof v> => v !== null);
}

for (const route of ROUTES) {
  test(`${ROUTE_SCENARIO_IDS[route]} dark theme and WCAG 2.1 A/AA pass on ${route}`, async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto(route, { waitUntil: 'domcontentloaded' });

    // Pre-paint boot (#999): the inline script resolved the theme before
    // React mounted — the marker proves the script ran, the class that it
    // agreed with the storage key.
    await expect(page.locator('html[data-theme-boot="1"]')).toHaveCount(1);
    await expect(page.locator('html')).toHaveClass(/(^|\s)dark(\s|$)/, { timeout: 20_000 });
    await waitForFeedReady(page);

    const main = page.getByRole('main').first();
    await expect(main).toBeVisible();
    if (route !== '/') {
      await expect(main).toHaveAttribute('data-agent-status', 'ready', { timeout: 20_000 });
    }
    await page.evaluate(() => document.fonts.ready);

    // Verify Arctic Frost dark background token actually resolved (not light fallback)
    const bgToken = await page.evaluate(() =>
      getComputedStyle(document.documentElement).getPropertyValue('--background').trim(),
    );
    expect(bgToken).toBe(DARK_BG_RAW);
    expect(bgToken).not.toBe(LIGHT_BG_RAW);

    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .analyze();
    expect(formatViolations(filterKnownPreExistingViolations(results.violations))).toEqual([]);

    expect(pageErrors, `Uncaught page errors on ${route}`).toEqual([]);
  });
}
