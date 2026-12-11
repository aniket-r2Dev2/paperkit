import {
  PDFCheckBox, PDFDropdown, PDFHexString, PDFName, PDFRadioGroup, PDFTextField, rgb,
  type PDFFont, type PDFForm, type PDFPage, type Rotation,
} from 'pdf-lib';

export const editorFormFieldLabels = {
  text: 'Text',
  multiline: 'Multiline text',
  checkbox: 'Checkbox',
  dropdown: 'Dropdown',
  radio: 'Radio group',
};
export type EditorFormFieldType = keyof typeof editorFormFieldLabels;
export type EditorFormField = {
  kind: 'form-field';
  fieldType: EditorFormFieldType;
  fieldName: string;
  required: boolean;
  fieldValue: string;
  choices?: string;
};
type FieldPlacement = { x: number; y: number; width: number; height: number; rotate: Rotation };
type WidgetRect = { x: number; y: number; width: number; height: number };

const maxNameLength = 80;
const maxValueLength = 1000;
const maxOptions = 12;
const borderWidth = 1;

export function readEditorFieldChoices(value: string) {
  return value.split(/\r?\n/).map(option => option.trim()).filter(Boolean);
}

function offset(box: FieldPlacement, left: number, bottom: number) {
  const angle = box.rotate.angle * Math.PI / 180;
  return {
    x: box.x + left * Math.cos(angle) - bottom * Math.sin(angle),
    y: box.y + left * Math.sin(angle) + bottom * Math.cos(angle),
  };
}

function widgetOptions(box: FieldPlacement) {
  return {
    ...offset(box, borderWidth / 2, borderWidth / 2),
    width: box.width - borderWidth,
    height: box.height - borderWidth,
    rotate: box.rotate,
    borderWidth,
    borderColor: rgb(0.07, 0.34, 0.67),
    backgroundColor: undefined,
  };
}

function widgetRect(box: FieldPlacement): WidgetRect {
  const opposite = offset(box, box.width, box.height);
  return {
    x: Math.min(box.x, opposite.x), y: Math.min(box.y, opposite.y),
    width: Math.abs(opposite.x - box.x), height: Math.abs(opposite.y - box.y),
  };
}

const rectMatches = (actual: WidgetRect, expected: WidgetRect) =>
  (['x', 'y', 'width', 'height'] as const).every(key => Math.abs(actual[key] - expected[key]) < 0.01);

export function addEditorFormField(form: PDFForm, page: PDFPage, box: FieldPlacement, item: EditorFormField, font: PDFFont, names: Set<string>) {
  const fieldName = item.fieldName.trim();
  const value = item.fieldValue;
  const options = readEditorFieldChoices(item.choices ?? '');
  const kind = item.fieldType;
  const choice = kind === 'radio' || kind === 'dropdown';

  if (!Object.hasOwn(editorFormFieldLabels, kind)) throw new Error('Choose a supported form field type.');
  if (!fieldName || fieldName.length > maxNameLength || /[.\u0000-\u001f\u007f]/.test(fieldName)) {
    throw new Error('Use a form field name of 1–80 characters without periods or control characters.');
  }
  if (names.has(fieldName)) throw new Error(`A form field named “${fieldName}” already exists. Choose a unique name.`);
  if (choice && (options.length < (kind === 'radio' ? 2 : 1) || options.length > maxOptions
    || options.some(option => option.length > 80 || /[\u0000-\u001f\u007f]/.test(option)) || new Set(options).size !== options.length)) {
    throw new Error(kind === 'radio'
      ? 'Enter 2–12 different radio choices, one per line, up to 80 characters each.'
      : 'Enter 1–12 different dropdown choices, one per line, up to 80 characters each.');
  }
  if (choice && value && !options.includes(value)) throw new Error('Choose an initial value from the field options.');
  if (kind === 'checkbox' && value !== '' && value !== 'Yes') throw new Error('Choose a valid checkbox state.');
  if (value.length > maxValueLength || /[\u0000-\u0009\u000b-\u001f\u007f]/.test(value) || (kind !== 'multiline' && value.includes('\n'))) {
    throw new Error('Enter a form value of up to 1,000 characters. Use a multiline field for line breaks.');
  }
  if (box.width < 12 || box.height < 12) throw new Error('Enlarge the form field to at least 12 pt wide and tall.');
  try {
    for (const line of value.split('\n')) font.encodeText(line);
    if (choice) for (const option of options) font.encodeText(option);
  } catch {
    throw new Error('Use form values and choices supported by Helvetica, including most Western European letters.');
  }

  const expectedRects: WidgetRect[] = [];
  let field: PDFTextField | PDFCheckBox | PDFDropdown | PDFRadioGroup;
  switch (kind) {
    case 'text':
    case 'multiline': {
      field = form.createTextField(fieldName);
      if (kind === 'multiline') field.enableMultiline();
      if (value) field.setText(value);
      field.addToPage(page, { ...widgetOptions(box), font });
      break;
    }
    case 'checkbox':
      field = form.createCheckBox(fieldName);
      field.addToPage(page, widgetOptions(box));
      if (value) field.check();
      break;
    case 'dropdown':
      field = form.createDropdown(fieldName);
      field.setOptions(options);
      if (value) field.select(value);
      field.addToPage(page, { ...widgetOptions(box), font });
      break;
    case 'radio': {
      const rowHeight = box.height / options.length;
      const circle = Math.min(14, rowHeight - 2);
      const labelSize = Math.min(10, rowHeight - 4);
      if (circle < 8 || labelSize < 7 || options.some(option => font.widthOfTextAtSize(option, labelSize) > box.width - circle - 5)) {
        throw new Error('Enlarge the radio group or shorten its choices so every label fits.');
      }
      field = form.createRadioGroup(fieldName);
      for (const [index, option] of options.entries()) {
        const bottom = box.height - (index + 1) * rowHeight + (rowHeight - circle) / 2;
        const widget = { ...box, ...offset(box, 0, bottom), width: circle, height: circle };
        field.addOptionToPage(option, page, widgetOptions(widget));
        page.drawText(option, {
          ...offset(box, circle + 5, bottom + (circle - labelSize) / 2 + 1),
          rotate: box.rotate, size: labelSize, font,
        });
        expectedRects.push(widgetRect(widget));
      }
      if (value) field.select(value);
      break;
    }
  }
  if (item.required) field.enableRequired();
  field.acroField.dict.set(PDFName.of('TU'), PDFHexString.fromText(fieldName));
  if (kind !== 'radio') expectedRects.push(widgetRect(box));
  names.add(fieldName);

  return (exportedForm: PDFForm, exportedPage: PDFPage) => {
    const exported = exportedForm.getFieldMaybe(fieldName);
    const widgets = exported?.acroField.getWidgets() ?? [];
    const widgetRefs = exported?.acroField.Kids()?.asArray() ?? [];
    const annotations = exportedPage.node.Annots()?.asArray() ?? [];
    if (!exported || exported.isReadOnly() || exported.isRequired() !== item.required
      || widgets.length !== expectedRects.length || widgetRefs.length !== widgets.length
      || widgets.some((widget, index) => !rectMatches(widget.getRectangle(), expectedRects[index])
        || widget.P() !== exportedPage.ref || !widget.getAppearances()?.normal || !annotations.includes(widgetRefs[index]))) {
      throw new Error('Form export verification failed. Check the field placement and try again.');
    }

    const choicesMatch = (actual: string[]) => options.length === actual.length && options.every((option, i) => option === actual[i]);
    const valid = exported instanceof PDFTextField && (kind === 'text' || kind === 'multiline')
      ? exported.isMultiline() === (kind === 'multiline') && (exported.getText() ?? '') === value
      : exported instanceof PDFCheckBox && kind === 'checkbox'
        ? exported.isChecked() === (value === 'Yes')
        : exported instanceof PDFDropdown && kind === 'dropdown'
          ? choicesMatch(exported.getOptions()) && (exported.getSelected()[0] ?? '') === value
          : exported instanceof PDFRadioGroup && kind === 'radio'
            && choicesMatch(exported.getOptions()) && (exported.getSelected() ?? '') === value;
    if (!valid) throw new Error('Form export verification found an incorrect field type, value or option.');
  };
}
