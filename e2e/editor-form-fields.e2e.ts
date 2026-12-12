import { readFile } from 'node:fs/promises';
import { expect, test, type Page } from '@playwright/test';
import { PDFDocument, degrees } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';

async function upload(page: Page, pdf: PDFDocument) {
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'form-source.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  });
}

async function addField(page: Page, type: string, legend: string, name: string, top: string) {
  await page.getByRole('combobox', { name: 'Form field type' }).selectOption(type);
  await page.getByRole('button', { name: 'Add form field', exact: true }).click();
  const settings = page.getByRole('group', { name: legend, exact: true });
  await settings.getByLabel('Field name', { exact: true }).fill(name);
  await settings.getByRole('spinbutton', { name: / y$/ }).fill(top);
  return settings;
}

async function editorDownload(page: Page) {
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  const link = page.getByRole('link', { name: 'Download edited PDF', exact: true });
  await expect(link).toBeVisible();
  const download = page.waitForEvent('download');
  await link.click();
  return new Uint8Array(await readFile((await (await download).path())!));
}

test('creates five fillable field types with preserved PDF content and reopens the result in Fill PDF Form', async ({ page }) => {
  const pdf = await PDFDocument.create();
  const sheet = pdf.addPage([400, 600]);
  sheet.setCropBox(30, 40, 300, 500);
  sheet.setRotation(degrees(90));
  const second = pdf.addPage([400, 600]);
  second.drawText('Unchanged page text');
  const existing = pdf.getForm().createTextField('Prior field');
  existing.setText('Existing value');
  existing.addToPage(second);

  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await upload(page, pdf);

  const text = await addField(page, 'text', 'Text field 1', 'Customer', '10');
  await text.getByLabel('Initial value', { exact: true }).fill('Café');
  await text.getByLabel('Required field', { exact: true }).check();

  const multiline = await addField(page, 'multiline', 'Multiline text field 2', 'Notes', '20');
  await multiline.getByLabel('Initial value', { exact: true }).fill('First line\nSecond line');

  const check = await addField(page, 'checkbox', 'Checkbox field 3', 'Agreed', '45');
  await check.getByLabel('Initially checked', { exact: true }).check();

  const dropdown = await addField(page, 'dropdown', 'Dropdown field 4', 'Delivery', '55');
  await dropdown.getByRole('textbox', { name: 'Choices (one per line)', exact: true }).fill('Standard\nExpress');
  await dropdown.getByRole('combobox', { name: 'Initial selection', exact: true }).selectOption('Express');

  const radio = await addField(page, 'radio', 'Radio group field 5', 'Contact', '70');
  await radio.getByRole('textbox', { name: 'Choices (one per line)', exact: true }).fill('Email\nPhone');
  await radio.getByRole('combobox', { name: 'Initial selection', exact: true }).selectOption('Phone');
  const radioButton = page.getByRole('button', { name: 'Select form field 5', exact: true });
  await radioButton.press('ArrowRight');
  await expect(radio.getByRole('spinbutton', { name: 'Field 5 x', exact: true })).toHaveValue('11');
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(radio.getByRole('spinbutton', { name: 'Field 5 x', exact: true })).toHaveValue('10');
  await page.getByRole('button', { name: 'Redo last change', exact: true }).click();

  const bytes = await editorDownload(page);
  const reader = getDocument({ data: bytes.slice(), isEvalSupported: false });
  try {
    const exported = await reader.promise;
    const first = await exported.getPage(1);
    const fields = (await first.getAnnotations()).filter(widget => widget.subtype === 'Widget');
    expect(fields.map(widget => widget.fieldName)).toEqual(['Customer', 'Notes', 'Agreed', 'Delivery', 'Contact', 'Contact']);
    expect(fields.find(widget => widget.fieldName === 'Customer')).toMatchObject({ fieldType: 'Tx', fieldValue: 'Café', required: true, readOnly: false });
    expect(fields.find(widget => widget.fieldName === 'Notes')).toMatchObject({ fieldType: 'Tx', multiLine: true });
    expect(fields.find(widget => widget.fieldName === 'Agreed')).toMatchObject({ fieldType: 'Btn', fieldValue: 'Yes', checkBox: true });
    expect(fields.find(widget => widget.fieldName === 'Delivery')).toMatchObject({ fieldType: 'Ch', fieldValue: ['Express'], combo: true });
    expect(fields.filter(widget => widget.radioButton)).toHaveLength(2);
    const untouched = await exported.getPage(2);
    expect((await untouched.getAnnotations())[0]).toMatchObject({ fieldName: 'Prior field', fieldValue: 'Existing value' });
    expect((await untouched.getTextContent()).items.some(item => 'str' in item && item.str === 'Unchanged page text')).toBe(true);
  } finally {
    await reader.destroy();
  }

  await page.getByRole('button', { name: 'Clear all', exact: true }).click();
  await page.getByRole('button', { name: /^Fill PDF Form/ }).click();
  await page.locator('input[type=file]').first().setInputFiles({
    name: 'authored-form.pdf', mimeType: 'application/pdf', buffer: Buffer.from(bytes),
  });
  await page.getByLabel('Delivery', { exact: true }).selectOption('Standard');
  await page.getByLabel('Notes', { exact: true }).fill('Filled on PaperKit\nSecond line');
  await page.getByRole('button', { name: 'Save filled PDF', exact: true }).click();
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download filled PDF', exact: true }).click();
  const filled = await PDFDocument.load(await readFile((await (await download).path())!));
  expect(filled.getForm().getDropdown('Delivery').getSelected()).toEqual(['Standard']);
  expect(filled.getForm().getTextField('Notes').getText()).toBe('Filled on PaperKit\nSecond line');
});

test('rejects duplicate names, verifies names after undo, and keeps field controls usable on mobile', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const pdf = await PDFDocument.create();
  pdf.addPage([400, 600]);
  await page.goto('/');
  await page.getByRole('button', { name: /^Add text & images/ }).click();
  await upload(page, pdf);

  await addField(page, 'text', 'Text field 1', 'Customer', '10');
  await addField(page, 'text', 'Text field 2', 'Customer', '30');
  await page.getByRole('button', { name: 'Preview edited PDF', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Choose a unique name');
  await expect(page.getByRole('link', { name: 'Download edited PDF', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Remove field 2', exact: true }).click();
  const bytes = await editorDownload(page);
  expect((await PDFDocument.load(bytes)).getForm().getFields().map(field => field.getName())).toEqual(['Customer']);
  await page.getByRole('button', { name: 'Undo last change', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Text field 2', exact: true })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Download edited PDF', exact: true })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});
