import { PDFCheckBox, PDFDict, PDFDropdown, PDFHexString, PDFName, PDFRadioGroup, PDFStream, PDFTextField, type PDFDocument, type PDFField, type PDFFont, type PDFForm } from 'pdf-lib';

export type FormValue = string | boolean;
export type FormValueChanges = ReadonlyMap<string, FormValue>;
type Choice = { value: string; label: string };
export type FillableField = { name: string } & (
  { kind: 'text'; value: string; maxLength?: number; multiline: boolean }
  | { kind: 'check'; value: boolean }
  | { kind: 'radio' | 'dropdown'; value: string; options: Choice[] }
);

function fillable(field: PDFField) {
  if (field.isReadOnly()) return undefined;
  if (field instanceof PDFTextField && !field.isRichFormatted() && !field.isFileSelector()) return field;
  if (field instanceof PDFCheckBox || field instanceof PDFRadioGroup) return field;
  if (field instanceof PDFDropdown && !field.isMultiselect() && !field.isEditable()) return field;
  return undefined;
}

function fieldValue(field: NonNullable<ReturnType<typeof fillable>>): FormValue {
  if (field instanceof PDFTextField) return field.getText() ?? '';
  if (field instanceof PDFCheckBox) return field.isChecked();
  if (field instanceof PDFDropdown) return field.getSelected()[0] ?? '';
  return field.getSelected() ?? '';
}

export function readFillableFields(pdf: PDFDocument): FillableField[] {
  const acroForm = pdf.catalog.getAcroForm();
  if (!acroForm) return [];
  if (acroForm.dict.has(PDFName.of('XFA'))) throw new Error('XFA forms are unsupported. Choose a standard PDF form.');
  const fields = pdf.getForm().getFields();
  if (fields.length > 200) throw new Error('PaperKit supports up to 200 form fields.');
  return fields.flatMap((candidate): FillableField[] => {
    const field = fillable(candidate);
    if (!field) return [];
    const name = field.getName();
    if (field instanceof PDFTextField) return [{ name, kind: 'text', value: field.getText() ?? '',
      maxLength: field.getMaxLength(), multiline: field.isMultiline() }];
    if (field instanceof PDFCheckBox) return [{ name, kind: 'check', value: field.isChecked() }];
    if (field instanceof PDFDropdown) {
      const options = field.acroField.getOptions().map(({ value, display }) => ({
        value: value.decodeText(), label: (display ?? value).decodeText(),
      }));
      const selected = field.getSelected()[0] ?? '';
      const value = options.find(option => option.value === selected)?.value
        ?? options.find(option => option.label === selected)?.value ?? '';
      return [{ name, kind: 'dropdown', value, options }];
    }
    return [{ name, kind: 'radio', value: field.getSelected() ?? '',
      options: field.getOptions().map(value => ({ value, label: value })) }];
  });
}

export function setFillableValue(candidate: PDFField, value: FormValue, font: PDFFont) {
  const field = fillable(candidate);
  if (!field) throw new Error('This PDF field cannot be filled.');
  if (field instanceof PDFCheckBox) {
    if (typeof value !== 'boolean') throw new Error('Choose a valid checkbox value.');
    if (value) field.check(); else field.uncheck();
    field.updateAppearances();
    return;
  }

  if (typeof value !== 'string') throw new Error('Enter a valid PDF form value.');
  if (field instanceof PDFTextField) {
    if (value.length > (field.getMaxLength() ?? Infinity)) throw new Error('Keep text within the form field’s length limit.');
    try {
      for (const line of field.isMultiline() ? value.split('\n') : [value]) font.encodeText(line);
    } catch {
      throw new Error('Use form text supported by Helvetica, including most Western European characters.');
    }
    field.setText(value);
    // Setting empty text removes the local value. Override an inherited value when clearing.
    if (!value && field.getText()) field.acroField.setValue(PDFHexString.fromText(''));
    field.updateAppearances(font);
    return;
  }

  if (field instanceof PDFDropdown) {
    const option = value && field.acroField.getOptions().find(option => option.value.decodeText() === value);
    if (value && !option) throw new Error('Select a value offered by the form field.');
    if (option) {
      const label = (option.display ?? option.value).decodeText();
      try {
        font.encodeText(label);
      } catch {
        throw new Error('This dropdown option contains characters unsupported by Helvetica.');
      }
      // pdf-lib generates the appearance from the selection. Store the option’s
      // export value only after its display label has been rendered.
      field.select(label);
      field.updateAppearances(font);
      field.acroField.dict.set(PDFName.of('V'), option.value);
    } else {
      field.clear();
      if (field.getSelected().length) field.acroField.dict.set(PDFName.of('V'), PDFHexString.fromText(''));
      field.updateAppearances(font);
    }
    return;
  }

  if (value && !field.getOptions().includes(value)) throw new Error('Select a value offered by the form field.');
  if (value) field.select(value); else field.clear();
  field.updateAppearances();
}

export function verifyFillableValues(form: PDFForm, changes: FormValueChanges) {
  for (const [name, value] of changes) {
    const candidate = form.getFieldMaybe(name);
    const field = candidate && fillable(candidate);
    if (!field || fieldValue(field) !== value || field.acroField.getWidgets().some(widget => {
      const appearance = widget.getAppearances()?.normal;
      if (!(field instanceof PDFCheckBox || field instanceof PDFRadioGroup)) return !(appearance instanceof PDFStream);
      const selected = field.acroField.getValue();
      const on = widget.getOnValue();
      const expected = on === selected ? on : PDFName.of('Off');
      return !expected || widget.getAppearanceState() !== expected
        || !(appearance instanceof PDFDict) || !(appearance.lookup(expected) instanceof PDFStream);
    })) throw new Error('Form export verification found a missing field, value or appearance.');
  }
}
