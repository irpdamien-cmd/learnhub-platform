import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { PAGES, signInAs } from './helpers.ts';

/** Opens a page and fails on script errors, refused requests or accessibility problems. */
async function check(page: Page, path: string, shot: string) {
  const problems: string[] = [];
  const onError = (e: Error) => problems.push(`script: ${e.message}`);
  const onConsole = (m: { type(): string; text(): string }) => { if (m.type() === 'error') problems.push(`console: ${m.text()}`); };
  page.on('pageerror', onError);
  page.on('console', onConsole);
  await page.goto(path);
  await expect(page.locator('h1').first()).toBeVisible();
  await expect(page.getByText('Loading…')).toHaveCount(0);
  await page.screenshot({ path: `test-results/shots/${test.info().project.name}-${shot}.png`, fullPage: true });
  const axe = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
  problems.push(...axe.violations.map((v) => `accessibility ${v.id}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(' ')} ${n.any[0]?.message ?? ''}`).join(' | ')}`));
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  if (wide > 1) problems.push(`the page is ${wide}px wider than the screen`);
  page.off('pageerror', onError);
  page.off('console', onConsole);
  expect.soft(problems, path).toEqual([]);
}

for (const theme of ['light', 'dark'] as const) {
  for (const path of ['/', '/courses', '/how-to-enrol', '/learning', '/about', '/contact', '/privacy', '/login', '/register', '/forgot']) {
    test(`website ${path} ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await check(page, path, `${theme}${path.replaceAll('/', '_')}`);
    });
  }
  for (const [role, paths] of Object.entries(PAGES)) {
    test(`${role} pages ${theme}`, async ({ page }) => {
      await page.emulateMedia({ colorScheme: theme });
      await signInAs(page, role);
      for (const path of paths) await check(page, `/portal/${path}`, `${theme}-${role}-${path || 'home'}`.replaceAll('/', '_'));
    });
  }
}
