import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';

async function openEditor(page: Page, rotation = 0) {
  const pdf = await PDFDocument.create();
  pdf.addPage([400,600]).drawText('Original text');
  pdf.addPage([400,600]).setRotation(degrees(rotation));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({ name: 'workspace.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.getByRole('img', { name: 'Editing page 1', exact: true })).toBeVisible();
}

for (const rotation of [0,90,180,270]) test(`visual editor moves and resizes on page rotation ${rotation}`, async ({ page }) => {
  await openEditor(page, rotation);
  await page.getByLabel('Editing page', { exact: true }).selectOption('2');
  await page.getByRole('button', { name: 'Add text', exact: true }).click();
  await page.getByLabel('Overlay 1 text', { exact: true }).fill('Visual edit');
  await expect(page.getByLabel('Overlay 1 page', { exact: true })).toHaveValue('2');
  const object = page.getByRole('button', { name: 'Select overlay 1', exact: true });
  await expect(object).toBeVisible();
  const bounds = (await object.boundingBox())!;
  await page.mouse.move(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2);
  await page.mouse.down(); await page.mouse.move(bounds.x + bounds.width / 2 + 35, bounds.y + bounds.height / 2 + 25, { steps: 5 }); await page.mouse.up();
  const x = Number(await page.getByLabel('Overlay 1 x', { exact: true }).inputValue());
  expect(x).toBeGreaterThan(10);
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByLabel('Overlay 1 x', { exact: true })).toHaveValue('10');
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();
  expect(Number(await page.getByLabel('Overlay 1 x', { exact: true }).inputValue())).toBeCloseTo(x);
  await object.click(); await object.press('ArrowRight');
  expect(Number(await page.getByLabel('Overlay 1 x', { exact: true }).inputValue())).toBeCloseTo(x + 1);
  const resize = page.getByRole('button', { name: 'Resize overlay 1', exact: true });
  await resize.press('ArrowRight');
  await expect(page.getByLabel('Overlay 1 width', { exact: true })).toHaveValue('41');
  await page.getByRole('button', { name: 'Duplicate selected object', exact: true }).click();
  await expect(page.getByLabel('Overlay 2 page', { exact: true })).toHaveValue('2');
  await page.getByRole('button', { name: 'Delete selected object', exact: true }).click();
  await expect(page.getByLabel('Overlay 2 page', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF', exact: true });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download'); await link.click();
  const bytes = await readFile((await (await download).path())!);
  const saved = await PDFDocument.load(bytes);
  expect(saved.getPageCount()).toBe(2); expect(saved.getPage(1).getRotation().angle).toBe(rotation);
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  const doc = await task.promise;
  expect((await (await doc.getPage(1)).getTextContent()).items.some(i => 'str' in i && i.str === 'Original text')).toBe(true);
  expect((await (await doc.getPage(2)).getTextContent()).items.some(i => 'str' in i && i.str === 'Visual edit')).toBe(true);
  await task.destroy();
  const url = await link.getAttribute('href');
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(link).toHaveCount(0);
  expect(await page.evaluate(async u => { try { await fetch(u!); return false; } catch { return true; } }, url)).toBe(true);
});

for (const colorScheme of ['light','dark'] as const) test(`mobile editor retains keyboard controls in ${colorScheme}`, async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page);
  await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'Add rectangle', exact: true }).click();
  const object = page.getByRole('button', { name: 'Select overlay 1', exact: true });
  await object.click(); await object.press('Shift+ArrowRight');
  await expect(page.getByLabel('Overlay 1 x', { exact: true })).toHaveValue('15');
  await object.press('Delete');
  await expect(page.getByLabel('Overlay 1 x', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByLabel('Overlay 1 x', { exact: true })).toHaveValue('15');
  await page.getByLabel('Overlay 1 x', { exact: true }).fill('20');
  await expect(page.getByRole('button', { name: 'Redo last change', exact: true })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Visual page editor', exact: true })).toHaveCount(0);
});
