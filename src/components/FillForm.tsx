import { useEffect, useRef, useState } from 'react';
import { PDFDocument, PDFTextField, PDFCheckBox, PDFDropdown, PDFName, PDFRadioGroup, StandardFonts } from 'pdf-lib';
import { validateFileSignatures } from '../utils/fileValidation';
import { RESOURCE_LIMITS, validatePageCount, validateOutputSize } from '../utils/resourceLimits';

type Field = { name: string; kind: 'text' | 'check' | 'radio' | 'dropdown'; value: string | boolean; options?: string[]; maxLength?: number; multiline?: boolean };
export default function FillForm({ file }: { file: File }) {
  const [fields, setFields] = useState<Field[]>([]);
  const [message, setMessage] = useState('Reading form fields…');
  const [busy, setBusy] = useState(true);
  const [output, setOutput] = useState('');
  const [flatten, setFlatten] = useState(false);
  const job = useRef(0);
  useEffect(() => () => { if (output) URL.revokeObjectURL(output); }, [output]);
  useEffect(() => {
    const id = ++job.current;
    async function load() {
      try {
        if (!/\.pdf$/i.test(file.name) || file.size > RESOURCE_LIMITS.maxFileBytes) throw new Error();
        if (await validateFileSignatures([file])) throw new Error();
        const pdf = await PDFDocument.load(await file.arrayBuffer());
        const limit = validatePageCount(pdf.getPageCount());
        if (limit) throw new Error(limit);
        if (pdf.catalog.getAcroForm()?.dict.has(PDFName.of('XFA'))) {
          throw new Error('XFA forms are unsupported. Choose a standard PDF form.');
        }
        const form = pdf.getForm();
        const all = form.getFields();
        if (all.length > 200) throw new Error('This tool supports up to 200 form fields.');
        const supported: Field[] = [];
        for (const field of all) {
          if (field.isReadOnly()) continue;
          if (field instanceof PDFTextField && !field.isRichFormatted() && !field.isFileSelector()) supported.push({
            name: field.getName(), kind: 'text', value: field.getText() || '', maxLength: field.getMaxLength(), multiline: field.isMultiline(),
          });
          if (field instanceof PDFCheckBox) supported.push({name: field.getName(), kind: 'check', value: field.isChecked()});
          if (field instanceof PDFDropdown && !field.isMultiselect() && !field.isEditable()) {
            supported.push({name: field.getName(), kind: 'dropdown', value: field.getSelected()[0] || '', options: field.getOptions()});
          }
          if (field instanceof PDFRadioGroup) supported.push({name: field.getName(), kind: 'radio', value: field.getSelected() || '', options: field.getOptions()});
        }
        if (job.current !== id) return;
        setFields(supported);
        setMessage(supported.length ? 'Edit the supported fields below. Other fields retain their values.' : 'No editable text, checkbox, dropdown or radio fields were found.');
      } catch {
        if (job.current === id) setMessage('Cannot read this form. Choose an unencrypted standard PDF with at most 500 pages and 200 fields.');
      } finally {
        if (job.current === id) setBusy(false);
      }
    }
    void load();
    return () => { job.current++; };
  }, [file]);

  async function save() {
    const id = ++job.current;
    const deadline = Date.now() + RESOURCE_LIMITS.processingTimeoutMs;
    setOutput('');
    setBusy(true);
    const active = () => { if (job.current !== id || Date.now() > deadline) throw new Error(); };
    try {
      const pdf = await PDFDocument.load(await file.arrayBuffer());
      active();
      const form = pdf.getForm();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      for (const field of fields) {
        active();
        if (field.kind === 'text') {
          // Validate encoding without exposing the user's value in an error.
          const value = String(field.value);
          for (const line of field.multiline ? value.split('\n') : [value]) font.encodeText(line);
          form.getTextField(field.name).setText(value);
        } else if (field.kind === 'check') {
          const target = form.getCheckBox(field.name);
          if (field.value) target.check(); else target.uncheck();
        } else {
          const target = field.kind === 'radio' ? form.getRadioGroup(field.name) : form.getDropdown(field.name);
          if (field.value) target.select(String(field.value)); else target.clear();
        }
      }
      form.updateFieldAppearances(font);
      if (flatten) form.flatten();
      const bytes = await pdf.save();
      active();
      if (validateOutputSize(bytes.byteLength)) throw new Error();
      setOutput(URL.createObjectURL(new Blob([bytes as BlobPart], {type:'application/pdf'})));
      setMessage('Your completed form is ready to download.');
    } catch {
      if (job.current === id) setMessage('Could not save this form. Text must use characters supported by Helvetica (most Western European text). Check field lengths or try a simpler PDF.');
    } finally {
      if (job.current === id) setBusy(false);
    }
  }
  function update(index: number, value: string | boolean) {
    setOutput('');
    setFields(current => current.map((field, i) => i === index ? {...field, value} : field));
  }
  return <section aria-label="Fill form">
    <p role="status">{message}</p>
    {fields.map((field, index) => <div className="option-row" key={field.name}>
      <label htmlFor={'form-field-'+index}>{field.name}</label>
      {field.kind === 'text' && <textarea id={'form-field-'+index} disabled={busy} maxLength={field.maxLength} value={String(field.value)} onChange={event=>update(index,event.target.value)}/>}
      {field.kind === 'check' && <input id={'form-field-'+index} disabled={busy} type="checkbox" checked={Boolean(field.value)} onChange={event=>update(index,event.target.checked)}/>}
      {(field.kind === 'radio' || field.kind === 'dropdown') && <select id={'form-field-'+index} disabled={busy} value={String(field.value)} onChange={event=>update(index,event.target.value)}>
        <option value="">No selection</option>{field.options?.map(option=><option key={option}>{option}</option>)}
      </select>}
    </div>)}
    {fields.length > 0 && <>
      <label><input type="checkbox" disabled={busy} checked={flatten} onChange={event=>{setOutput('');setFlatten(event.target.checked);}}/> Flatten all form fields in the downloaded PDF</label>
      <p className="inline-help">Leave this off to keep fields editable. Flattening makes their current values permanent page content. Processing stays on this device. Clear all to discard the form and entered values.</p>
      <button className="primary-button" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save filled PDF'}</button>
      {output && <a className="primary-button" href={output} download="paperkit-filled.pdf">Download filled PDF</a>}
    </>}
  </section>;
}
