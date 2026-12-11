import { describe, expect, it } from 'vitest';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { editPdf, placement, type EditorItem } from './pdfEditor';

type Field = Extract<EditorItem, { kind: 'form-field' }>;

const field = (overrides: Partial<Field> = {}): Field => ({
  id: 1, page: 1, x: 10, y: 10, width: 50, height: 16,
  kind: 'form-field', fieldType: 'text', fieldName: 'Account name', fieldValue: 'Café', required: true,
  ...overrides,
});

describe('PDF editor form authoring', () => {
  it.each([0, 90, 180, 270])('keeps new fields aligned with a cropped page rotated %i degrees', async angle => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([400, 600]);
    page.setCropBox(30, 40, 300, 500);
    page.setRotation(degrees(angle));

    const input = field();
    const box = placement(page, input);
    const edited = await PDFDocument.load(await editPdf(await pdf.save(), [input]));
    const text = edited.getForm().getTextField('Account name');
    expect(text.getText()).toBe('Café');
    expect(text.isRequired()).toBe(true);
    expect(text.isReadOnly()).toBe(false);
    const widget = text.acroField.getWidgets()[0];
    const rect = widget.getRectangle();
    expect(rect.width).toBeCloseTo(angle % 180 ? box.height : box.width);
    expect(rect.height).toBeCloseTo(angle % 180 ? box.width : box.height);
    expect(widget.getAppearanceCharacteristics()?.getRotation()).toBe(angle);
    expect(widget.getAppearances()?.normal).toBeDefined();
    expect(widget.P()).toBe(edited.getPage(0).ref);
  });

  it('exports multiline, checkbox, dropdown and mutually exclusive radio fields alongside existing fields', async () => {
    const pdf = await PDFDocument.create();
    const first = pdf.addPage([400, 600]);
    pdf.addPage([400, 600]);
    const prior = pdf.getForm().createTextField('Existing.Contact');
    prior.setText('Keep this');
    prior.enableReadOnly();
    prior.addToPage(first);
    const result = await PDFDocument.load(await editPdf(await pdf.save(), [
      field({ fieldType: 'multiline', fieldName: 'Notes', fieldValue: 'First line\nSecond line' }),
      field({ id: 2, fieldType: 'checkbox', fieldName: 'Consent', fieldValue: 'Yes', page: 2 }),
      field({ id: 3, fieldType: 'dropdown', fieldName: 'Country', choices: 'India\nJapan', fieldValue: 'Japan', page: 2 }),
      field({ id: 4, fieldType: 'radio', fieldName: 'Contact method', choices: 'Email\nPhone', fieldValue: 'Email', page: 2 }),
    ]));
    const form = result.getForm();
    expect(form.getFields()).toHaveLength(5);
    expect(form.getTextField('Existing.Contact').getText()).toBe('Keep this');
    expect(form.getTextField('Existing.Contact').isReadOnly()).toBe(true);
    expect(form.getTextField('Notes').isMultiline()).toBe(true);
    expect(form.getTextField('Notes').getText()).toBe('First line\nSecond line');
    expect(form.getCheckBox('Consent').isChecked()).toBe(true);
    expect(form.getDropdown('Country').getOptions()).toEqual(['India', 'Japan']);
    expect(form.getDropdown('Country').getSelected()).toEqual(['Japan']);
    const group = form.getRadioGroup('Contact method');
    expect(group.getOptions()).toEqual(['Email', 'Phone']);
    expect(group.getSelected()).toBe('Email');
    expect(group.acroField.getWidgets()).toHaveLength(2);
    expect(group.acroField.getWidgets()[0].getRectangle().y).toBeGreaterThan(group.acroField.getWidgets()[1].getRectangle().y);
    group.select('Phone');
    expect(group.getSelected()).toBe('Phone');
    expect(result.getPage(1).node.Annots()?.size()).toBe(4);
  });

  it.each([
    [field({ fieldName: 'Existing' }), /already exists/],
    [field({ fieldName: 'New.Field' }), /without periods/],
    [field({ fieldType: 'dropdown', choices: 'First\nFirst', fieldValue: '' }), /different dropdown choices/],
    [field({ fieldType: 'radio', choices: 'Only one' }), /different radio choices/],
    [field({ fieldType: 'dropdown', choices: 'One\nTwo', fieldValue: 'Three' }), /from the field options/],
    [field({ fieldValue: 'First\nSecond' }), /multiline field/],
    [field({ fieldValue: 'Ω' }), /supported by Helvetica/],
    [field({ width: 1 }), /12 pt/],
  ])('rejects invalid fields without producing a download', async (input, error) => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage([400, 600]);
    pdf.getForm().createTextField('Existing.Name').addToPage(page);
    await expect(editPdf(await pdf.save(), [input])).rejects.toThrow(error);
  });

  it('refuses XFA without stripping it', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.getForm().acroForm.dict.set(PDFName.of('XFA'), pdf.context.register(pdf.context.stream('')));
    await expect(editPdf(await pdf.save({ updateFieldAppearances: false }), [field()])).rejects.toThrow(/XFA/);
  });
});
