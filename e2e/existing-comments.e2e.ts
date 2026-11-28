import { test, expect } from '@playwright/test';
import { PDFDocument, PDFHexString, PDFString, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
async function fixture(angle = 0) {
  const pdf = await PDFDocument.create(), p = pdf.addPage([400, 600]); p.setCropBox(20, 30, 300, 500); p.setRotation(degrees(angle)); p.drawText('Keep original text', { x: 50, y: 200, size: 12 });
  for (const [text, flags] of [['Original note', 4], ['Remove this', 4], ['Locked note', 128]] as const) p.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Contents: PDFHexString.fromText(text), T: PDFString.of('Original author'), Rect: [50, 400, 72, 422], Name: 'Note', F: flags })));
  p.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 300, 150, 320], A: { S: 'URI', URI: PDFString.of('https://example.com') } })));
  return Buffer.from(await pdf.save());
}
for (const angle of [0, 90, 180, 270]) test(`edit original comments and preserve content at ${angle} degrees`, async ({ page }) => {
  await page.goto('/'); await page.getByRole('button', { name: /^Edit PDF comments/ }).click(); await page.locator('input[type=file]').first().setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: await fixture(angle) });
  await expect(page.getByRole('status')).toContainText('2 editable comments found. 1 unsupported');
  await page.getByLabel('Comment 1 text', { exact: true }).fill('Review\nनमस्ते 👋'); await page.getByLabel('Comment 1 author', { exact: true }).fill('新作者');
  await page.getByRole('button', { name: 'Remove comment 2', exact: true }).click(); await page.getByRole('button', { name: 'Undo comment change', exact: true }).click(); await expect(page.getByLabel('Comment 2 text', { exact: true })).toHaveValue('Remove this');
  await page.getByRole('button', { name: 'Remove comment 2', exact: true }).click(); await page.getByRole('button', { name: 'Save comment changes', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download updated comments PDF', exact: true }); await expect(link).toBeVisible(); const stale = await link.getAttribute('href');
  await page.getByLabel('Comment 1 text', { exact: true }).fill('Final\nनमस्ते 👋'); await expect(link).toHaveCount(0); expect(await page.evaluate(async u => { try { await fetch(u!); return false; } catch { return true; } }, stale)).toBe(true);
  await page.getByRole('button', { name: 'Save comment changes', exact: true }).click(); await expect(link).toBeVisible(); const download = page.waitForEvent('download'); await link.click(); const bytes = await readFile((await (await download).path())!);
  const task = pdfjs.getDocument({ data: new Uint8Array(bytes), isEvalSupported: false }), doc = await task.promise, p = await doc.getPage(1), annotations = await p.getAnnotations();
  expect(annotations).toHaveLength(3); expect(annotations[0].contentsObj.str).toBe('Final\nनमस्ते 👋'); expect(annotations[0].titleObj.str).toBe('新作者'); expect(annotations[0].rect).toEqual([50, 400, 72, 422]); expect(annotations[1].contentsObj.str).toBe('Locked note'); expect(annotations[2].url).toBe('https://example.com/'); expect(p.rotate).toBe(angle);
  expect((await p.getTextContent()).items.some(item => 'str' in item && item.str === 'Keep original text')).toBe(true); await task.destroy();
  const current = await link.getAttribute('href'); await page.getByRole('button', { name: 'Clear all', exact: true }).click(); await expect(page.getByRole('region', { name: 'Existing PDF comments' })).toHaveCount(0); expect(await page.evaluate(async u => { try { await fetch(u!); return false; } catch { return true; } }, current)).toBe(true);
});
test('comment editing validates empty text, retains independent fields and supports mobile keyboard undo', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto('/'); await page.getByRole('button', { name: /^Edit PDF comments/ }).click(); await page.locator('input[type=file]').first().setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: await fixture() });
  await page.getByLabel('Comment 1 text', { exact: true }).fill(''); await page.getByRole('button', { name: 'Save comment changes', exact: true }).click(); await expect(page.getByRole('alert')).toContainText('comment'); await expect(page.getByRole('link', { name: 'Download updated comments PDF' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Undo comment change', exact: true }).focus(); await page.keyboard.press('Enter'); await expect(page.getByLabel('Comment 1 text', { exact: true })).toHaveValue('Original note'); await expect(page.getByRole('button', { name: 'Save comment changes', exact: true })).toBeDisabled();
  await page.getByLabel('Comment 1 author', { exact: true }).fill('New author'); await page.getByLabel('Comment 1 text', { exact: true }).fill('Changed'); await page.getByLabel('Comment 1 text', { exact: true }).fill('Original note'); await expect(page.getByLabel('Comment 1 author', { exact: true })).toHaveValue('New author'); await expect(page.getByRole('button', { name: 'Save comment changes', exact: true })).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
test('PDF without comments has no enabled save action', async ({ page }) => {
  const pdf = await PDFDocument.create(); pdf.addPage(); await page.goto('/'); await page.getByRole('button', { name: /^Edit PDF comments/ }).click(); await page.locator('input[type=file]').first().setInputFiles({ name: 'blank.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) });
  await expect(page.getByRole('status')).toContainText('0 editable comments found'); await expect(page.getByRole('button', { name: 'Save comment changes', exact: true })).toBeDisabled();
});
