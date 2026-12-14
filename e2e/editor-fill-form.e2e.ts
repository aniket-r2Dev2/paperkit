import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { decodePDFRawStream, degrees, PDFDocument, PDFHexString, PDFName, PDFRawStream, StandardFonts } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

async function download(page: Page) {
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF', exact: true });
  await expect(link).toBeVisible();
  const pending = page.waitForEvent('download');
  await link.click();
  return new Uint8Array(await readFile((await (await pending).path())!));
}

test('fills a rotated form and exports field values, appearances, and other editor changes together', async ({ page }) => {
  const original = await PDFDocument.create();
  const first = original.addPage([400, 600]);
  first.setCropBox(35, 40, 320, 505);
  first.setRotation(degrees(90));
  const second = original.addPage([400, 600]);
  const form = original.getForm();

  const name = form.createTextField('Customer.Name');
  name.setMaxLength(15);
  name.setText('Original name');
  name.addToPage(first, { x: 115, y: 380, width: 150, height: 28 });
  name.addToPage(second, { x: 100, y: 485, width: 150, height: 28 });
  const notes = form.createTextField('Notes');
  notes.enableMultiline();
  notes.addToPage(first, { x: 115, y: 310, width: 150, height: 40 });
  const check = form.createCheckBox('Confirmed');
  check.addToPage(first, { x: 115, y: 265 });
  const dropdown = form.createDropdown('Delivery');
  dropdown.acroField.setOptions([
    { value: PDFHexString.fromText('STD'), display: PDFHexString.fromText('Standard') },
    { value: PDFHexString.fromText('EXP'), display: PDFHexString.fromText('Express') },
  ]);
  dropdown.select('Standard');
  dropdown.addToPage(second, { x: 100, y: 420, width: 150, height: 28 });
  dropdown.updateAppearances(await original.embedFont(StandardFonts.Helvetica));
  dropdown.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText('STD'));
  const radio = form.createRadioGroup('Contact');
  radio.addOptionToPage('Phone', second, { x: 100, y: 350 });
  radio.addOptionToPage('Email', second, { x: 150, y: 350 });
  const readonly = form.createTextField('Reference');
  readonly.setText('Keep this value');
  readonly.enableReadOnly();
  readonly.addToPage(first, { x: 115, y: 200, width: 150, height: 28 });

  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'existing-form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await original.save()),
  });
  await page.getByRole('button', { name: 'Fill existing form fields', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Fill existing fields' });
  const choice = panel.getByLabel('Existing form field', { exact: true });
  const apply = panel.getByRole('button', { name: 'Apply field value', exact: true });
  const nameInput = panel.getByRole('textbox', { name: 'Customer.Name', exact: true });
  const preview = page.getByRole('button', { name: 'Preview edited PDF', exact: true });

  const hit = page.getByRole('button', { name: 'Fill field: Customer.Name', exact: true });
  await hit.click();
  await expect(nameInput).toBeFocused();
  await expect(nameInput).toHaveValue('Original name');
  await expect(nameInput).toHaveAttribute('maxlength', '15');
  const x = await hit.evaluate(element => Number.parseFloat(element.style.left));
  expect(x).toBeGreaterThan(67);
  expect(x).toBeLessThan(68);
  await expect(page.getByRole('button', { name: 'Fill field: Reference', exact: true })).toHaveCount(0);
  await expect(choice.getByRole('option', { name: 'Reference', exact: true })).toHaveCount(0);
  await nameInput.fill('Café North');
  await expect(preview).toBeDisabled();
  await apply.click();
  const filledOnly = await PDFDocument.load(await download(page));
  expect(filledOnly.getForm().getTextField('Customer.Name').getText()).toBe('Café North');

  await choice.selectOption('Notes');
  await panel.getByRole('textbox', { name: 'Notes', exact: true }).fill('First line\nSecond line');
  await apply.click();
  await page.getByRole('button', { name: 'Fill field: Confirmed', exact: true }).click();
  await panel.getByRole('checkbox', { name: 'Confirmed', exact: true }).check();
  await apply.click();

  await page.getByLabel('Editing page', { exact: true }).selectOption('2');
  await hit.click();
  await expect(nameInput).toHaveValue('Café North');
  await page.getByRole('button', { name: 'Fill field: Delivery', exact: true }).click();
  const delivery = panel.getByRole('combobox', { name: 'Delivery', exact: true });
  await delivery.selectOption({ label: 'Express' });
  await apply.click();
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(delivery).toHaveValue('STD');
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();
  await expect(delivery).toHaveValue('EXP');
  await choice.selectOption('Contact');
  await panel.getByRole('combobox', { name: 'Contact', exact: true }).selectOption('Email');
  await apply.click();

  await page.getByRole('button', { name: 'Add form field', exact: true }).click();
  await page.getByLabel('Field name', { exact: true }).fill('New field');
  await page.getByRole('button', { name: 'Add text', exact: true }).click();
  await page.getByLabel('Overlay 2 y', { exact: true }).fill('60');
  const bytes = await download(page);

  const saved = (await PDFDocument.load(bytes)).getForm();
  expect(saved.getTextField('Notes').getText()).toBe('First line\nSecond line');
  const appearance = saved.getDropdown('Delivery').acroField.getWidgets()[0].getAppearances()?.normal;
  expect(appearance).toBeInstanceOf(PDFRawStream);
  expect(Buffer.from(decodePDFRawStream(appearance as PDFRawStream).decode()).toString())
    .toMatch(/<45787072657373> Tj/i);
  expect(saved.getRadioGroup('Contact').getSelected()).toBe('Email');
  expect(saved.getTextField('Reference').getText()).toBe('Keep this value');
  expect(saved.getTextField('Reference').isReadOnly()).toBe(true);
  expect(saved.getTextField('New field').isReadOnly()).toBe(false);

  const task = getDocument({ data: bytes, isEvalSupported: false });
  try {
    const pdf = await task.promise;
    const first = (await (await pdf.getPage(1)).getAnnotations()).filter(annotation => annotation.subtype === 'Widget');
    expect(first.find(widget => widget.fieldName === 'Customer.Name')).toMatchObject({ fieldValue: 'Café North', readOnly: false, hasAppearance: true });
    expect(first.find(widget => widget.fieldName === 'Confirmed')).toMatchObject({ fieldValue: 'Yes', hasAppearance: true });
    const secondPage = await pdf.getPage(2);
    const second = await secondPage.getAnnotations();
    expect(second.find(widget => widget.fieldName === 'Customer.Name')).toMatchObject({ fieldValue: 'Café North', hasAppearance: true });
    expect(second.find(widget => widget.fieldName === 'Delivery')).toMatchObject({ fieldValue: ['EXP'], hasAppearance: true });
    expect((await secondPage.getTextContent()).items.some(item => 'str' in item && item.str === 'New text')).toBe(true);
  } finally {
    await task.destroy();
  }
});
