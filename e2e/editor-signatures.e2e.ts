import { expect, test } from '@playwright/test';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { readFile } from 'node:fs/promises';

test('types, draws, uploads, and repeats signatures in the editing session with verified export', async ({ page }) => {
  const source = await PDFDocument.create();
  const first = source.addPage([400, 600]);
  first.setCropBox(35, 40, 300, 500);
  first.setRotation(degrees(90));
  const second = source.addPage([400, 600]);
  second.drawText('Original page text', { x: 20, y: 550 });
  const field = source.getForm().createTextField('Applicant');
  field.addToPage(first, { x: 100, y: 400, width: 140, height: 20 });

  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'application.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await source.save()),
  });
  await page.getByRole('button', { name: 'Fill existing form fields', exact: true }).click();
  await page.getByRole('textbox', { name: 'Applicant', exact: true }).fill('Alex Example');
  await page.getByRole('button', { name: 'Apply field value', exact: true }).click();

  await page.getByRole('button', { name: 'Add signature', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Create signature' });
  const place = panel.getByRole('button', { name: 'Place signature on page', exact: true });
  const target = page.getByRole('button', { name: 'Choose signature position on page', exact: true });
  const draft = panel.getByAltText('Signature preview');
  await expect(place).toBeDisabled();
  await panel.getByLabel('Type signature', { exact: true }).fill('Alex Example');
  await panel.getByLabel('Style', { exact: true }).selectOption('Bold');
  await expect(draft).toBeVisible();

  await place.click();
  await expect(target).toBeFocused();
  await target.press('Escape');
  await expect(target).toHaveCount(0);
  await expect(page.getByRole('group', { name: /Signature overlay/ })).toHaveCount(0);
  await place.click();
  const bounds = (await target.boundingBox())!;
  await target.click({ position: { x: bounds.width * 0.15, y: bounds.height * 0.20 } });
  const firstSignature = page.getByRole('group', { name: 'Signature overlay 1', exact: true });
  await expect(firstSignature).toBeVisible();
  const left = firstSignature.getByLabel('Signature 1 x', { exact: true });
  const top = firstSignature.getByLabel('Signature 1 y', { exact: true });
  expect(Number(await left.inputValue())).toBeCloseTo(15, 0);
  expect(Number(await top.inputValue())).toBeCloseTo(20, 0);
  await left.fill('15');
  await top.fill('20');
  const selection = page.getByRole('button', { name: 'Select signature 1', exact: true });
  await selection.press('ArrowRight');
  await expect(left).toHaveValue('16');
  await page.getByRole('button', { name: 'Resize signature 1', exact: true }).press('ArrowRight');
  await expect(firstSignature.getByLabel('Signature 1 width', { exact: true })).toHaveValue('41');

  await page.getByLabel('Editing page', { exact: true }).selectOption('2');
  await place.click();
  await target.press('Enter');
  const repeated = page.getByRole('group', { name: 'Signature overlay 2', exact: true });
  await expect(repeated.getByLabel('Signature 2 page', { exact: true })).toHaveValue('2');
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(repeated).toHaveCount(0);
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();
  await expect(repeated).toBeVisible();

  await panel.getByRole('button', { name: 'Clear signature', exact: true }).click();
  await expect(place).toBeDisabled();
  const pad = panel.getByLabel('Draw signature', { exact: true });
  await pad.scrollIntoViewIfNeeded();
  const drawing = (await pad.boundingBox())!;
  await page.mouse.move(drawing.x + drawing.width * 0.12, drawing.y + drawing.height * 0.7);
  await page.mouse.down();
  await page.mouse.move(drawing.x + drawing.width * 0.3, drawing.y + drawing.height * 0.2, { steps: 8 });
  await page.mouse.move(drawing.x + drawing.width * 0.5, drawing.y + drawing.height * 0.75, { steps: 8 });
  await page.mouse.up();
  await expect(draft).toBeVisible();
  await place.click();
  await target.press('Enter');
  const drawn = page.getByRole('group', { name: 'Signature overlay 3', exact: true });
  await drawn.getByLabel('Signature 3 y', { exact: true }).fill('42');

  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 600;
    canvas.height = 160;
    const context = canvas.getContext('2d')!;
    context.fillStyle = 'blue';
    context.fillRect(0, 0, 600, 160);
    return canvas.toDataURL().split(',')[1];
  });
  await panel.getByLabel('Upload signature PNG or JPEG').setInputFiles({
    name: 'signature.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64'),
  });
  await expect(draft).toBeVisible();
  await page.getByLabel('Editing page', { exact: true }).selectOption('1');
  await place.click();
  await target.press('Enter');
  const uploaded = page.getByRole('group', { name: 'Signature overlay 4', exact: true });
  await expect(uploaded).toBeVisible();

  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF', exact: true });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download');
  await link.click();
  const bytes = new Uint8Array(await readFile((await (await download).path())!));
  const output = await PDFDocument.load(bytes);
  expect(output.getForm().getTextField('Applicant').getText()).toBe('Alex Example');
  expect(output.getForm().getTextField('Applicant').isReadOnly()).toBe(false);
  const task = getDocument({ data: bytes, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    expect(pdf.numPages).toBe(2);
    const pageOne = await pdf.getPage(1);
    const pageTwo = await pdf.getPage(2);
    expect(pageOne.rotate).toBe(90);
    expect(pageOne.view).toEqual([35, 40, 335, 540]);
    for (const sheet of [pageOne, pageTwo]) {
      const operators = await sheet.getOperatorList();
      expect(operators.fnArray.filter(operator => operator === OPS.paintImageXObject)).toHaveLength(2);
    }
    expect((await pageTwo.getTextContent()).items.some(item => 'str' in item && item.str === 'Original page text')).toBe(true);
  } finally {
    await task.destroy();
  }
  const canvas = page.getByRole('region', { name: 'PDF page preview' }).locator('canvas').first();
  await expect.poll(() => canvas.evaluate((element: HTMLCanvasElement) =>
    Array.from(element.getContext('2d')!.getImageData(element.width * 0.24, element.height * 0.77, 1, 1).data).slice(0, 3),
  )).toEqual([0, 0, 255]);

  const outputUrl = await link.getAttribute('href');
  await page.getByRole('button', { name: 'Remove signature 4', exact: true }).click();
  await expect(link).toHaveCount(0);
  expect(await page.evaluate(async url => { try { await fetch(url!); return true; } catch { return false; } }, outputUrl)).toBe(false);
});

test('signature controls fit on mobile, reject invalid uploads, and clear draft on file removal', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pdf = await PDFDocument.create();
  pdf.addPage([350, 500]);
  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'blank.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  });
  await page.getByRole('button', { name: 'Add signature', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Create signature' });
  const place = panel.getByRole('button', { name: 'Place signature on page', exact: true });
  await panel.getByLabel('Upload signature PNG or JPEG').setInputFiles({
    name: 'invalid.png', mimeType: 'image/png', buffer: Buffer.from('invalid'),
  });
  await expect(panel.getByRole('alert')).toContainText('Choose a PNG or JPEG signature');
  await expect(place).toBeDisabled();
  await panel.getByLabel('Type signature').fill('Alex');
  await expect(place).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByAltText('Signature preview')).toHaveCount(0);
});
