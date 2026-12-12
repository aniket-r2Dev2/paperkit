import { maxImageChanges, type ExistingImage, type ExistingImageChanges } from '../utils/pdfExistingImages';

type Props = {
  images: ExistingImage[];
  selected?: string;
  changes: ExistingImageChanges;
  disabled: boolean;
  onSelect: (id: string) => void;
  onRemove: (id: string) => void;
  onRestore: (id: string) => void;
  onReplace: (file: File | undefined, id: string) => void;
};

export default function ExistingImageControls({ images, selected, changes, disabled, onSelect, onRemove, onRestore, onReplace }: Props) {
  const image = images.find(entry => entry.id === selected);
  const edit = image && changes[image.id];
  const canEdit = !disabled && !!image && (!!edit || Object.keys(changes).length < maxImageChanges);
  return <section aria-label="Edit existing PDF images" className="editor-existing-images">
    <p className="inline-help">Choose an outlined image or use the list. Replacements use the original placement and may stretch to fit. Use a dedicated redaction tool to remove sensitive information.</p>
    <div className="option-row">
      <label>Images on this page <select aria-label="Images on this page" value={image?.id ?? ''} disabled={disabled || !images.length}
        onChange={event => onSelect(event.target.value)}>
        <option value="" disabled>{images.length ? 'Choose an image to edit' : 'No supported images on this page'}</option>
        {images.map((entry, index) => <option key={entry.id} value={entry.id}>
          Image {index + 1} ({entry.width} × {entry.height} px)
        </option>)}
      </select></label>
      <label>Replace image with PNG or JPEG <input type="file" accept="image/png,image/jpeg" disabled={!canEdit}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (image) onReplace(file, image.id);
        }}/></label>
      <button type="button" disabled={!canEdit || edit?.kind === 'remove'} onClick={() => image && onRemove(image.id)}>Remove selected image</button>
      <button type="button" disabled={disabled || !edit} onClick={() => image && onRestore(image.id)}>Restore original image</button>
    </div>
    <p aria-live="polite">{edit?.kind === 'remove' ? 'Selected image removed.' : edit?.kind === 'replace' ? 'Selected image replaced.' : ''}</p>
    <p className="inline-help">Up to {maxImageChanges} image changes per document. The editor shows supported images drawn directly on the page.</p>
  </section>;
}
