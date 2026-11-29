import { test, expect } from '@playwright/test';
import { PDFDocument, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
async function fixture(prefix: string, count: number, annotation = false) {
  const pdf = await PDFDocument.create();
  for (let i = 1; i <= count; i++) { const p = pdf.addPage([400, 600]); p.setCropBox(20, 30, 350, 550); p.setRotation(degrees(90)); p.drawText(`${prefix}${i}`, { x: 50, y: 200, size: 12 }); if (annotation) p.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [50, 400, 72, 422] }))); }
  return { name: `${prefix}.pdf`, mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}
for (const scenario of [
  { a: 2, b: 2, reverse: false, swap: false, expected: ['A1', 'B1', 'A2', 'B2'] },
  { a: 3, b: 1, reverse: false, swap: false, expected: ['A1', 'B1', 'A2', 'A3'] },
  { a: 1, b: 3, reverse: true, swap: false, expected: ['A1', 'B3', 'B2', 'B1'] },
  { a: 2, b: 2, reverse: true, swap: true, expected: ['B1', 'A2', 'B2', 'A1'] },
]) test(`alternate PDFs ${JSON.stringify(scenario)}`, async ({ page }) => {
  if (scenario.swap) await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/'); await page.getByRole('button', { name: /^Alternate & mix PDFs/ }).click(); await page.locator('input[type=file]').setInputFiles([await fixture('A', scenario.a), await fixture('B', scenario.b)]);
  if (scenario.swap) await page.getByRole('button', { name: 'Move file 2 up: B.pdf', exact: true }).click();
  if (scenario.reverse) await page.getByRole('checkbox', { name: 'Reverse second PDF', exact: true }).check();
  await page.getByRole('button', { name: /Process PDF/ }).click(); const link = page.getByRole('link', { name: 'Download PDF', exact: true }); await expect(link).toBeVisible();
  const download = page.waitForEvent('download'); await link.click(); const bytes = await readFile((await (await download).path())!);
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }); const doc = await task.promise; expect(doc.numPages).toBe(scenario.expected.length);
  for (let i = 1; i <= doc.numPages; i++) { const p = await doc.getPage(i); const text = (await p.getTextContent()).items.filter(item => 'str' in item).map(item => 'str' in item ? item.str : '').join(''); expect(text).toBe(scenario.expected[i - 1]); expect(p.rotate).toBe(90); expect(p.view).toEqual([20, 30, 370, 580]); }
  await task.destroy();
  const stale = await link.getAttribute('href'); await page.getByRole('checkbox', { name: 'Reverse second PDF', exact: true }).setChecked(!scenario.reverse); await expect(link).toHaveCount(0);
  expect(await page.evaluate(async u => { try { await fetch(u!); return false; } catch { return true; } }, stale)).toBe(true);
  await page.getByRole('button', { name: /Process PDF/ }).click(); await expect(link).toBeVisible(); const current = await link.getAttribute('href');
  if (scenario.swap) expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click(); await expect(link).toHaveCount(0); await expect(page.getByRole('checkbox', { name: 'Reverse second PDF', exact: true })).not.toBeChecked();
  expect(await page.evaluate(async u => { try { await fetch(u!); return false; } catch { return true; } }, current)).toBe(true);
});
test('mix requires exactly two PDFs and rejects malformed input', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: /^Alternate & mix PDFs/ }).click(); await page.locator('input[type=file]').setInputFiles(await fixture('A', 1)); await page.getByRole('button', { name: /Process PDF/ }).click(); await expect(page.getByRole('alert')).toContainText('exactly two');
  await page.locator('input[type=file]').setInputFiles({ name: 'bad.pdf', mimeType: 'application/pdf', buffer: Buffer.from('not a pdf') }); await page.getByRole('button', { name: /Process PDF/ }).click(); await expect(page.getByRole('alert')).toBeVisible(); await expect(page.getByRole('link', { name: 'Download PDF', exact: true })).toHaveCount(0);
});
test('mix refuses annotations without offering a broken download', async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: /^Alternate & mix PDFs/ }).click(); await page.locator('input[type=file]').setInputFiles([await fixture('A', 1, true), await fixture('B', 1)]); await page.getByRole('button', { name: /Process PDF/ }).click(); await expect(page.getByRole('alert')).toContainText('annotations'); await expect(page.getByRole('link', { name: 'Download PDF', exact: true })).toHaveCount(0);
});
