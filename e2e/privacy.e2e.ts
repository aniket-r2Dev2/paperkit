import { test, expect } from '@playwright/test';

test('every tool explains local processing and limits before file selection', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  const cards = page.locator('.tool-card');
  expect(await cards.count()).toBeGreaterThan(20);
  for (let i = 0; i < await cards.count(); i++) {
    await cards.nth(i).click();
    const notice = page.getByLabel('Processing and file limits');
    await expect(notice).toContainText('processed in your browser');
    await expect(notice).toContainText('500 pages per PDF');
    await expect(notice).toContainText('250 MB');
    await expect(page.locator('.drop-subtitle')).toContainText('50 MB per file');
    await expect(page.locator('.drop-subtitle')).toContainText('200 MB total');
    await expect(page.locator('.drop-subtitle')).toContainText('20 files max');
  }
});

for (const colorScheme of ['light', 'dark'] as const) {
  test(`privacy details work by keyboard on mobile in ${colorScheme} mode`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.goto('/');
    await page.getByRole('link', { name: 'Privacy and cleanup', exact: true }).click();
    await expect(page.locator('#privacy')).toBeFocused();
    for (const summary of await page.locator('#privacy summary').all()) {
      await summary.focus();
      await page.keyboard.press('Enter');
      await expect(summary.locator('..')).toHaveAttribute('open', '');
    }
    await expect(page.locator('#privacy')).toContainText('does not delete your originals or downloads');
    await expect(page.locator('#privacy')).toContainText('IP address');
    await expect(page.getByRole('link', { name: 'Security and retention details' })).toHaveAttribute('href', 'https://github.com/aniket-r2Dev2/paperkit/blob/main/docs/SECURITY_AND_PRIVACY.md');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
}
