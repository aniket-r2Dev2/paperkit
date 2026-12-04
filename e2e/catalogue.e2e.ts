import { test, expect } from '@playwright/test';
import { PDFDocument } from 'pdf-lib';

test('catalogue groups every tool and combines search with categories', async ({ page }) => {
  await page.goto('/');
  const catalogue = page.getByRole('region', { name: 'Tool catalogue', exact: true });
  await expect(catalogue.locator('.tool-card')).toHaveCount(23);
  await expect(catalogue.getByRole('heading')).toHaveCount(4);
  await page.getByLabel('Search tools', { exact: true }).fill('  PDF   PASSWORD  ');
  await expect(catalogue.locator('.tool-card')).toHaveCount(2);
  await page.getByLabel('Category', { exact: true }).selectOption('Organize pages');
  await expect(catalogue.locator('.tool-card')).toHaveCount(0);
  await expect(catalogue.getByText('No tools match your search.', { exact: false })).toBeVisible();
  await catalogue.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.getByLabel('Search tools', { exact: true })).toBeFocused();
  await expect(catalogue.locator('.tool-card')).toHaveCount(23);
  for (const [category, count] of [['Organize pages',7],['Edit & annotate',8],['Convert & compress',4],['Sign & secure',4]] as const) {
    await page.getByLabel('Category', { exact: true }).selectOption(category);
    await expect(catalogue.locator('.tool-card')).toHaveCount(count);
  }
});

test('search and filters preserve uploaded files and completed output', async ({ page }) => {
  const pdf = await PDFDocument.create(); pdf.addPage();
  await page.goto('/');
  await page.locator('input[type=file]').setInputFiles({ name: 'sample.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await page.getByRole('button', { name: /Process PDF/ }).click();
  const link = page.getByRole('link', { name: 'Download PDF', exact: true });
  await expect(link).toBeVisible(); const href = await link.getAttribute('href');
  await page.getByLabel('Search tools', { exact: true }).fill('watermark');
  await page.getByLabel('Category', { exact: true }).selectOption('Edit & annotate');
  await expect(page.getByText('1 file added', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Merge PDF', exact: true })).toBeVisible();
  await expect(link).toHaveAttribute('href', href!);
  await page.getByRole('button', { name: 'Reset filters' }).click();
  await expect(page.locator('.tool-card[aria-pressed=true]')).toContainText('Merge PDF');
});

test('mobile catalogue supports keyboard search, escape and tool selection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/');
  const search = page.getByLabel('Search tools', { exact: true });
  await search.fill('watermark');
  await expect(page.locator('.tool-card')).toHaveCount(1);
  await search.press('Escape'); await expect(search).toHaveValue('');
  await expect(page.locator('.tool-card')).toHaveCount(23);
  await search.fill('watermark'); await search.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Tab'); await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Watermark & page labels', exact: true })).toBeVisible();
  await expect(page.locator('.tool-card')).toHaveAttribute('aria-pressed','true');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
