import { expect, test, type Locator, type Page } from '@playwright/test';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

async function colorPng(page: Page, color: string, width: number, height: number) {
  const data = await page.evaluate(({ color, width, height }) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.fillStyle = color;
    context.fillRect(0, 0, width, height);
    return canvas.toDataURL('image/png').split(',')[1];
  }, { color, width, height });
  return Buffer.from(data, 'base64');
}

async function upload(page: Page, bytes: Uint8Array) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'images.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes),
  });
}

async function exportPdf(page: Page) {
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF' });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download');
  await link.click();
  return new Uint8Array(await readFile((await (await download).path())!));
}

function pixel(canvas: Locator, x: number, y: number) {
  return canvas.evaluate((element: HTMLCanvasElement, point) =>
    Array.from(element.getContext('2d')!.getImageData(element.width * point.x, element.height * point.y, 1, 1).data).slice(0, 3), { x, y });
}

test('replaces and removes independently painted images, supports undo, and preserves shared page graphics in the downloaded file', async ({ page }) => {
  await page.goto('/');
  const red = await colorPng(page, '#e42030', 8, 6);
  const green = await colorPng(page, '#20bf31', 6, 4);
  const pdf = await PDFDocument.create();
  const source = pdf.addPage([400, 400]);
  source.setCropBox(20, 20, 360, 360);
  source.setRotation(degrees(90));
  const image = await pdf.embedPng(red);
  source.drawImage(image, { x: 60, y: 65, width: 80, height: 60 });
  source.drawImage(image, { x: 210, y: 210, width: 80, height: 60 });
  source.drawText('Shared source text', { x: 35, y: 355, size: 12 });
  const shared = pdf.addPage([400, 400]);
  shared.setCropBox(20, 20, 360, 360);
  shared.setRotation(degrees(90));
  for (const key of [PDFName.of('Contents'), PDFName.of('Resources')]) shared.node.set(key, source.node.get(key)!);

  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await upload(page, await pdf.save());
  await page.getByRole('button', { name: 'Edit existing images', exact: true }).click();
  const canvas = page.getByRole('img', { name: 'Editing page 1', exact: true });
  const first = page.getByRole('button', { name: 'Select existing image 1', exact: true });
  const second = page.getByRole('button', { name: 'Select existing image 2', exact: true });
  await first.click();
  await page.getByLabel('Replace image with PNG or JPEG', { exact: true }).setInputFiles({
    name: 'replacement.png', mimeType: 'image/png', buffer: green,
  });
  await expect(page.getByText('Selected image replaced.', { exact: true })).toBeVisible();
  await expect.poll(() => pixel(canvas, 0.21, 0.22)).toEqual([32, 191, 49]);

  await second.press('Enter');
  await page.getByRole('button', { name: 'Remove selected image', exact: true }).click();
  await expect.poll(() => pixel(canvas, 0.61, 0.64)).toEqual([255, 255, 255]);
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect.poll(() => pixel(canvas, 0.61, 0.64)).toEqual([228, 32, 48]);
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();
  await page.getByRole('button', { name: 'Edit existing text', exact: true }).click();
  await page.getByRole('button', { name: 'Edit text: Shared source text', exact: true }).click();
  const text = page.getByRole('textbox', { name: 'Edit selected text', exact: true });
  await text.fill('Edited text');
  await text.press('Enter');
  await expect(page.getByText('Edited existing PDF text.', { exact: true })).toBeVisible();
  const bytes = await exportPdf(page);

  const reader = getDocument({ data: bytes.slice(), isEvalSupported: false });
  try {
    const downloaded = await reader.promise;
    expect(downloaded.numPages).toBe(2);
    for (const number of [1, 2]) {
      const savedPage = await downloaded.getPage(number);
      expect(savedPage.rotate).toBe(90);
      expect((await savedPage.getTextContent()).items.some(item => 'str' in item && item.str === (number === 1 ? 'Edited text' : 'Shared source text'))).toBe(true);
    }
  } finally {
    await reader.destroy();
  }
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await upload(page, bytes);
  await expect.poll(() => pixel(canvas, 0.21, 0.22)).toEqual([32, 191, 49]);
  await expect.poll(() => pixel(canvas, 0.61, 0.64)).toEqual([255, 255, 255]);
  await page.getByRole('combobox', { name: 'Editing page', exact: true }).selectOption('2');
  const untouched = page.getByRole('img', { name: 'Editing page 2', exact: true });
  await expect.poll(() => pixel(untouched, 0.21, 0.22)).toEqual([228, 32, 48]);
  await expect.poll(() => pixel(untouched, 0.61, 0.64)).toEqual([228, 32, 48]);
});

test('uses the image list on mobile and rejects a malformed replacement while retaining the original', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([400, 400]);
  const image = await pdf.embedPng(await colorPng(page, '#e42030', 8, 6));
  sheet.drawImage(image, { x: 80, y: 80, width: 80, height: 60 });
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await upload(page, await pdf.save());
  await page.getByRole('button', { name: 'Edit existing images' }).click();
  const list = page.getByRole('combobox', { name: 'Images on this page' });
  await list.selectOption({ index: 1 });
  await page.getByLabel('Replace image with PNG or JPEG', { exact: true }).setInputFiles({
    name: 'wrong.png', mimeType: 'image/png', buffer: Buffer.from('not an image'),
  });
  await expect(page.getByRole('alert')).toContainText('Choose a genuine PNG or JPEG');
  await expect(page.getByRole('button', { name: 'Preview edited PDF' })).toBeDisabled();
  await page.getByRole('button', { name: 'Remove selected image' }).click();
  await page.getByRole('button', { name: 'Restore original image' }).click();
  await expect(page.getByRole('button', { name: 'Preview edited PDF' })).toBeDisabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
