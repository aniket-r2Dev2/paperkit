import { expect, test, type Locator, type Page } from '@playwright/test';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFile } from 'node:fs/promises';

async function openEditor(page: Page, rotated: boolean) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([400, 600]);
  sheet.setCropBox(20, 30, 300, 500);
  if (rotated) sheet.setRotation(degrees(90));
  const first = rotated ? { x: 160, y: 130, rotate: degrees(90) } : { x: 100, y: 395 };
  const second = rotated ? { x: 210, y: 130, rotate: degrees(90) } : { x: 100, y: 345 };
  sheet.drawText('Alpha Bravo', { ...first, size: 20 });
  sheet.drawText('Charlie Delta', { ...second, size: 20 });
  pdf.addPage([400, 600]);
  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'text-markup.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  });
  await page.getByRole('button', { name: 'Mark up selected text', exact: true }).click();
}

function textSpan(page: Page, text: string) {
  return page.getByRole('region', { name: 'Selectable PDF text' }).locator('span').filter({ hasText: text });
}

async function selectCharacters(start: Locator, from: number, to: number, finishText?: string) {
  await expect(start).toBeVisible();
  return start.evaluate((element, { from, to, finishText }) => {
    const layer = element.parentElement!;
    const end = finishText
      ? Array.from(layer.querySelectorAll('span')).find(span => span.textContent === finishText)!.firstChild!
      : element.firstChild!;
    const range = document.createRange();
    range.setStart(element.firstChild!, from);
    range.setEnd(end, to);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    return selection.toString();
  }, { from, to, finishText });
}

async function downloadPdf(page: Page) {
  await page.getByRole('button', { name: 'Preview edited PDF' }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF' });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download');
  await link.click();
  return new Uint8Array(await readFile((await (await download).path())!));
}

test('exports selection-sized annotations across lines on a rotated crop and retains undo and deletion', async ({ page }) => {
  await openEditor(page, true);
  const first = textSpan(page, 'Alpha Bravo');
  const second = textSpan(page, 'Charlie Delta');
  await expect(second).toBeVisible();
  expect(await selectCharacters(first, 6, 7, 'Charlie Delta')).toMatch(/Bravo\s*Charlie/);
  await page.getByRole('button', { name: 'Highlight selection' }).click();
  await expect(page.getByRole('group', { name: 'Highlight annotation 1' })).toBeVisible();

  expect(await selectCharacters(second, 8, 13)).toBe('Delta');
  await page.getByRole('button', { name: 'Underline selection' }).click();
  await expect(page.getByRole('group', { name: 'Underline annotation 2' })).toBeVisible();
  expect(await selectCharacters(first, 0, 5)).toBe('Alpha');
  await page.getByRole('button', { name: 'Strike through selection' }).click();
  await expect(page.getByRole('group', { name: 'Strike-through annotation 3' })).toBeVisible();

  await page.getByRole('button', { name: 'Undo last change' }).click();
  await expect(page.getByRole('group', { name: 'Strike-through annotation 3' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo last change' }).click();
  await expect(page.getByRole('group', { name: 'Strike-through annotation 3' })).toBeVisible();

  const bytes = await downloadPdf(page);
  const task = getDocument({ data: bytes, isEvalSupported: false });
  try {
    const doc = await task.promise;
    const saved = await doc.getPage(1);
    expect(saved.rotate).toBe(90);
    const annotations = await saved.getAnnotations();
    expect(annotations.map(annotation => annotation.subtype)).toEqual(['Highlight', 'Underline', 'StrikeOut']);
    expect(annotations.map(annotation => annotation.quadPoints.length)).toEqual([16, 8, 8]);
    expect(annotations.every(annotation => annotation.hasAppearance)).toBe(true);
    expect((await saved.getTextContent()).items.filter(item => 'str' in item && item.str).map(item => item.str))
      .toEqual(['Alpha Bravo', 'Charlie Delta']);

    const viewport = saved.getViewport({ scale: 1 });
    const [firstX, firstY] = viewport.convertToViewportPoint(annotations[0].quadPoints[0], annotations[0].quadPoints[1]);
    const [lastX, lastY] = viewport.convertToViewportPoint(annotations[0].quadPoints[6], annotations[0].quadPoints[7]);
    expect(Math.min(firstX, lastX)).toBeGreaterThan(130);
    const preview = page.getByRole('region', { name: 'PDF page preview' }).locator('canvas').first();
    await expect.poll(async () => {
      const pixel = await preview.evaluate((canvas: HTMLCanvasElement, point) =>
        Array.from(canvas.getContext('2d')!.getImageData(Math.floor(point.x * canvas.width), Math.floor(point.y * canvas.height), 1, 1).data),
      { x: (firstX + lastX) / (2 * viewport.width), y: (Math.min(firstY, lastY) + 3) / viewport.height });
      return pixel[0] > 190 && pixel[1] > 190 && pixel[2] < 200;
    }).toBe(true);
    expect(await (await doc.getPage(2)).getAnnotations()).toHaveLength(0);
  } finally {
    await task.destroy();
  }
  await page.getByRole('button', { name: 'Remove annotation 2' }).click();
  await expect(page.getByRole('link', { name: 'Download edited PDF' })).toHaveCount(0);
  await expect(page.getByRole('group', { name: /Underline annotation/ })).toHaveCount(0);
});

test('selects a word by dragging on the text layer and handles a page without text', async ({ page }) => {
  await openEditor(page, false);
  const first = textSpan(page, 'Alpha Bravo');
  await first.scrollIntoViewIfNeeded();
  const [from, to, y] = await first.evaluate(element => {
    const word = document.createRange();
    word.setStart(element.firstChild!, 0);
    word.setEnd(element.firstChild!, 5);
    const rect = word.getBoundingClientRect();
    return [rect.left + 0.75, rect.right - 0.75, rect.top + rect.height * 0.5];
  });
  await page.mouse.move(from, y);
  await page.mouse.down();
  await page.mouse.move(to, y, { steps: 12 });
  await page.mouse.up();
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe('Alpha');
  await page.getByRole('button', { name: 'Highlight selection' }).click();
  await expect(page.getByRole('group', { name: 'Highlight annotation 1' })).toBeVisible();
  await page.getByLabel('Editing page', { exact: true }).selectOption('2');
  await expect(page.getByText('This page has no selectable text.', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Highlight selection' })).toBeDisabled();
});
