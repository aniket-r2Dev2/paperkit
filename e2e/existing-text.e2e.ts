import { test, expect, type Page } from '@playwright/test';
import { PDFDocument, PDFName, StandardFonts, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

async function openEditor(page: Page) {
  const source = await PDFDocument.create();
  const font = await source.embedFont(StandardFonts.Helvetica);
  const first = source.addPage([400, 600]);
  first.drawText('Draft report', { x: 50, y: 500, size: 14, font });
  first.drawText('Unchanged text', { x: 50, y: 450, size: 14, font });
  first.drawText('Draft report', { x: 50, y: 400, size: 14, font });
  const second = source.addPage([400, 600]);
  second.node.set(PDFName.of('Contents'), first.node.get(PDFName.of('Contents'))!);
  second.node.set(PDFName.of('Resources'), first.node.get(PDFName.of('Resources'))!);
  source.addPage([400, 600]);

  await uploadToEditor(page, source);
}

async function uploadToEditor(page: Page, source: PDFDocument) {
  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'existing-text.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()),
  });
  await page.getByRole('button', { name: 'Edit existing text', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Edit existing PDF text' })).toBeVisible();
}

async function exportText(page: Page) {
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF', exact: true });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download');
  await link.click();
  const bytes = await readFile((await (await download).path())!);
  const task = getDocument({ data: new Uint8Array(bytes), isEvalSupported: false });
  try {
    const pdf = await task.promise;
    return await Promise.all(Array.from({ length: pdf.numPages }, async (_, index) => {
      const content = await (await pdf.getPage(index + 1)).getTextContent();
      return content.items.flatMap(item => 'str' in item && item.str ? [{ text: item.str, position: item.transform.slice(4) }] : []);
    }));
  } finally {
    await task.destroy();
  }
}

test('edits a selected source text operand, preserves adjacent and shared page content, and exports undo/redo', async ({ page }) => {
  await openEditor(page);
  const identical = page.getByRole('button', { name: 'Edit text: Draft report', exact: true });
  await expect(identical).toHaveCount(2);
  await identical.last().click();
  const edit = page.getByLabel('Edit selected text', { exact: true });
  await expect(edit).toBeFocused();
  await expect(edit).toHaveValue('Draft report');
  await edit.fill('Final report');
  await edit.press('Enter');
  await expect(page.getByText('Edited existing PDF text.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Edit existing text', exact: true }).click();
  await page.getByRole('button', { name: 'Add text', exact: true }).click();
  await page.getByLabel('Overlay 1 text', { exact: true }).fill('Overlay text');
  const saved = await exportText(page);
  expect(saved[0]).toEqual([
    { text: 'Draft report', position: [50, 500] },
    { text: 'Unchanged text', position: [50, 450] },
    { text: 'Final report', position: [50, 400] },
    expect.objectContaining({ text: 'Overlay text' }),
  ]);
  expect(saved[1].map(item => item.text)).toEqual(['Draft report', 'Unchanged text', 'Draft report']);
  expect(saved[2]).toEqual([]);
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Download edited PDF' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Preview edited PDF', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();
  expect((await exportText(page))[0][2].text).toBe('Final report');
});

test('finds matching source text across pages and commits Replace All as one verified edit', async ({ page }) => {
  await openEditor(page);
  await page.getByLabel('Find text', { exact: true }).fill('draft');
  await expect(page.getByText('4 matches in 4 supported text runs.')).toBeVisible();
  await page.getByLabel('Match case', { exact: true }).check();
  await expect(page.getByText('0 matches in 0 supported text runs.')).toBeVisible();
  await page.getByLabel('Match case', { exact: true }).uncheck();
  await page.getByRole('button', { name: 'Find next', exact: true }).click();
  await expect(page.getByLabel('Edit selected text', { exact: true })).toHaveValue('Draft report');
  await page.getByLabel('Replace with', { exact: true }).fill('A replacement that is much too long');
  await page.getByRole('button', { name: 'Replace all', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('wider than the original text');
  await expect(page.getByRole('button', { name: 'Undo last change', exact: true })).toBeDisabled();
  await page.getByLabel('Replace with', { exact: true }).fill('Final');
  await page.getByRole('button', { name: 'Replace match' }).click();
  await expect(page.getByText('3 matches in 3 supported text runs.')).toBeVisible();
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByText('4 matches in 4 supported text runs.')).toBeVisible();
  await page.getByRole('button', { name: 'Replace all', exact: true }).click();
  await expect(page.getByText('Replaced 4 matches across 4 text runs.')).toBeVisible();
  const saved = await exportText(page);
  for (const entries of saved.slice(0, 2)) {
    expect(entries.map(item => item.text)).toEqual(['Final report', 'Unchanged text', 'Final report']);
  }
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByText('4 matches in 4 supported text runs.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Preview edited PDF', exact: true })).toBeDisabled();
  await page.getByLabel('Editing page', { exact: true }).selectOption('3');
  await expect(page.getByLabel('Text on this page', { exact: true })).toBeDisabled();
});

test('replaces one of two literal matches in a run and preserves unsupported text on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const source = await PDFDocument.create();
  const sheet = source.addPage([400, 600]);
  sheet.drawText('Case? Case?', { x: 50, y: 500, size: 14 });
  sheet.drawText('Rotated marker', { x: 70, y: 100, size: 14, rotate: degrees(90) });
  await uploadToEditor(page, source);

  const find = page.getByRole('textbox', { name: 'Find text', exact: true });
  await find.fill('Rotated marker');
  await expect(page.getByText('0 matches in 0 supported text runs.')).toBeVisible();
  await find.fill('Case?');
  await expect(page.getByText('2 matches in 1 supported text run.')).toBeVisible();
  await find.press('Enter');
  await expect(page.getByText('Match 1 of 2 on page 1.')).toBeVisible();
  await find.press('Enter');
  await expect(page.getByText('Match 2 of 2 on page 1.')).toBeVisible();

  const replacement = page.getByRole('textbox', { name: 'Replace with', exact: true });
  await replacement.fill('Ω');
  await page.getByRole('button', { name: 'Replace match' }).click();
  await expect(page.getByRole('alert')).toContainText('original font cannot encode');
  await expect(page.getByRole('button', { name: 'Preview edited PDF' })).toBeDisabled();
  await replacement.fill('$');
  await page.getByRole('button', { name: 'Replace match' }).click();
  await expect(page.getByRole('textbox', { name: 'Edit selected text' })).toHaveValue('Case? $');
  expect((await exportText(page))[0].map(item => item.text)).toEqual(['Case? $', 'Rotated marker']);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Edit existing PDF text' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Download edited PDF' })).toHaveCount(0);
});
