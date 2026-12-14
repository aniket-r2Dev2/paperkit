import { useState } from 'react';
import type { FillableField, FormValue } from '../utils/pdfFormValues';

export const editorFormValueId = 'editor-existing-form-value';

export default function EditorFillForm({ field, value, disabled, onApply }: {
  field: FillableField;
  value: FormValue;
  disabled: boolean;
  onApply: (value: FormValue) => void;
}) {
  const [draft, setDraft] = useState(value);
  return <div className="option-row editor-fill-value">
    <label htmlFor={editorFormValueId}>{field.name}</label>
    {field.kind === 'text' && (field.multiline
      ? <textarea id={editorFormValueId} rows={3} disabled={disabled} maxLength={field.maxLength}
          value={String(draft)} onChange={event => setDraft(event.target.value)}/>
      : <input id={editorFormValueId} type="text" disabled={disabled} maxLength={field.maxLength}
          value={String(draft)} onChange={event => setDraft(event.target.value)}/>)}
    {field.kind === 'check' && <input id={editorFormValueId} type="checkbox" disabled={disabled}
      checked={Boolean(draft)} onChange={event => setDraft(event.target.checked)}/>}
    {(field.kind === 'dropdown' || field.kind === 'radio') &&
      <select id={editorFormValueId} disabled={disabled} value={String(draft)}
        onChange={event => setDraft(event.target.value)}>
        <option value="">No selection</option>
        {field.options.filter(option => option.value).map((option, index) => <option key={index} value={option.value}>{option.label}</option>)}
      </select>}
    <button type="button" disabled={disabled || draft === value} onClick={() => onApply(draft)}>Apply field value</button>
  </div>;
}
