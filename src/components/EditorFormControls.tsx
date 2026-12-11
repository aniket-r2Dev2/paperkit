import { readEditorFieldChoices, type EditorFormField } from '../utils/editorFormFields';

type EditableField = Pick<EditorFormField, 'fieldName' | 'fieldValue' | 'choices' | 'required'>;

export default function EditorFormControls({ field, onChange }: {
  field: EditorFormField;
  onChange: (change: Partial<EditableField>) => void;
}) {
  const isChoice = field.fieldType === 'dropdown' || field.fieldType === 'radio';
  const choices = [...new Set(readEditorFieldChoices(field.choices ?? ''))];
  return <>
    <label>Field name<input maxLength={80} value={field.fieldName} onChange={event => onChange({ fieldName: event.target.value })}/></label>
    {isChoice && <label>Choices (one per line)<textarea rows={3} maxLength={1000} value={field.choices ?? ''}
      onChange={event => {
        const next = event.target.value;
        const fieldValue = readEditorFieldChoices(next).includes(field.fieldValue) ? field.fieldValue : '';
        onChange({ choices: next, fieldValue });
      }}/></label>}
    {isChoice ? <label>Initial selection<select value={field.fieldValue} onChange={event => onChange({ fieldValue: event.target.value })}>
      <option value="">None</option>
      {choices.map(choice => <option key={choice}>{choice}</option>)}
    </select></label> : field.fieldType === 'checkbox'
      ? <label className="editor-form-checkbox"><input type="checkbox" checked={field.fieldValue === 'Yes'}
        onChange={event => onChange({ fieldValue: event.target.checked ? 'Yes' : '' })}/>Initially checked</label>
      : <label>Initial value{field.fieldType === 'multiline'
        ? <textarea rows={3} maxLength={1000} value={field.fieldValue} onChange={event => onChange({ fieldValue: event.target.value })}/>
        : <input maxLength={1000} value={field.fieldValue} onChange={event => onChange({ fieldValue: event.target.value })}/>}
      </label>}
    <label className="editor-form-checkbox"><input type="checkbox" checked={field.required}
      onChange={event => onChange({ required: event.target.checked })}/>Required field</label>
  </>;
}
