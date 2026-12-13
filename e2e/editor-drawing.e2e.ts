import { expect, test, type Locator, type Page } from '@playwright/test';
import { PDFDocument, degrees, rgb } from 'pdf-lib';
import { readFile } from 'node:fs/promises';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

async function openEditor(page: Page, rotation = 0) {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([400, 600]);
  sheet.setCropBox(20, 30, 300, 500);
  sheet.setRotation(degrees(rotation));
  sheet.drawRectangle({ x: 20, y: 30, width: 300, height: 500, color: rgb(1, 0.94, 0.65) });
  sheet.drawText('Underlying content', { x: 75, y: 110, size: 12, rotate: degrees(rotation) });
  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'drawing.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  });
  await expect(page.getByRole('img', { name: 'Editing page 1' })).toBeVisible();
}

async function add(page: Page, name: string, index: number, box: number[]) {
  await page.getByRole('button', { name: `Add ${name}`, exact: true }).click();
  for (const [i, key] of ['x', 'y', 'width', 'height'].entries()) {
    await page.getByLabel(`Overlay ${index} ${key}`, { exact: true }).fill(String(box[i]));
  }
}

async function draw(page: Page, points: [number, number][]) {
  await page.getByRole('button', { name: 'Draw freehand', exact: true }).click();
  const layer = page.getByRole('region', { name: 'Freehand drawing area', exact: true });
  await layer.scrollIntoViewIfNeeded();
  const box = (await layer.boundingBox())!;
  const [start, ...rest] = points.map(([x, y]) => [box.x + x * box.width, box.y + y * box.height]);
  await page.mouse.move(...start as [number, number]);
  await page.mouse.down();
  for (const [x, y] of rest) await page.mouse.move(x, y, { steps: 5 });
  await page.mouse.up();
}

function pixel(canvas: Locator, x: number, y: number) {
  return canvas.evaluate((element: HTMLCanvasElement, point) =>
    Array.from(element.getContext('2d')!.getImageData(element.width * point.x, element.height * point.y, 1, 1).data).slice(0, 3),
  { x, y });
}

test('exports whiteout, underline, lines, arrows, shape fills and freehand on a rotated crop', async ({ page }) => {
  test.slow();
  await openEditor(page, 90);
  await add(page, 'whiteout', 1, [10, 10, 35, 15]);
  await expect(page.getByText('The underlying content can still be recovered.', { exact: false })).toBeVisible();

  await add(page, 'ellipse', 2, [54, 10, 25, 15]);
  await page.getByLabel('Overlay 2 fill shape').check();
  await page.getByLabel('Overlay 2 fill color').fill('#28b854');

  await add(page, 'underline', 3, [10, 35, 35, 10]);
  await page.getByLabel('Overlay 3 thickness').fill('8');
  await add(page, 'arrow', 4, [54, 33, 25, 18]);
  await page.getByLabel('Overlay 4 direction').selectOption('down-right');
  await page.getByLabel('Overlay 4 thickness').fill('8');
  await add(page, 'line', 5, [10, 55, 30, 10]);
  await page.getByLabel('Overlay 5 direction').selectOption('down');
  await page.getByLabel('Overlay 5 thickness').fill('8');

  await draw(page, [[0.53, 0.58], [0.64, 0.64], [0.75, 0.58]]);
  const freehand = page.getByRole('group', { name: 'Freehand overlay 6', exact: true });
  await expect(freehand).toBeVisible();
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(freehand).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();
  await freehand.getByLabel('Overlay 6 thickness').fill('8');
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF' });
  await expect(link).toBeVisible();
  const preview = page.getByRole('region', { name: 'PDF page preview' }).locator('canvas').first();

  await expect.poll(() => pixel(preview, 0.32, 0.18)).toEqual([255, 255, 255]);
  await expect.poll(() => pixel(preview, 0.66, 0.17)).toEqual([40, 184, 84]);
  const isRed = async (x: number, y: number) => {
    const [r, g, b] = await pixel(preview, x, y);
    return r > 210 && g < 70 && b < 60;
  };
  await expect.poll(() => isRed(0.26, 0.437)).toBe(true);
  await expect.poll(() => isRed(0.665, 0.42)).toBe(true);
  await expect.poll(() => isRed(0.25, 0.6)).toBe(true);
  await expect.poll(async () => {
    const [r, g, b] = await pixel(preview, 0.64, 0.635);
    return r < 90 && g < 135 && b > 145;
  }).toBe(true);

  const download = page.waitForEvent('download');
  await link.click();
  const bytes = new Uint8Array(await readFile((await (await download).path())!));
  const reader = getDocument({ data: bytes, isEvalSupported: false });
  try {
    const document = await reader.promise;
    const saved = await document.getPage(1);
    expect(saved.rotate).toBe(90);
    expect(saved.view).toEqual([20, 30, 320, 530]);
    expect((await saved.getTextContent()).items.some(item => 'str' in item && item.str === 'Underlying content')).toBe(true);
  } finally {
    await reader.destroy();
  }
});

test('cancels a freehand stroke with Escape and keeps markup controls on screen on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openEditor(page);
  await page.getByRole('button', { name: 'Draw freehand', exact: true }).click();
  const layer = page.getByRole('region', { name: 'Freehand drawing area', exact: true });
  await layer.scrollIntoViewIfNeeded();
  const box = (await layer.boundingBox())!;
  await page.mouse.move(box.x + box.width / 4, box.y + box.height / 4);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 3, { steps: 5 });
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await expect(layer).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Undo last change', exact: true })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Preview edited PDF', exact: true })).toBeDisabled();
  await page.getByRole('button', { name: 'Add whiteout', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Whiteout overlay 1', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
