import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { validateFileSignatures } from '../utils/fileValidation';

const width = 600;
const height = 160;
const styles = {
  Classic: 'italic 64px Georgia',
  Handwritten: '64px cursive',
  Bold: 'italic bold 64px "Times New Roman"',
};
type SignatureStyle = keyof typeof styles;
type Stroke = { pointer: number; previous: string; pixels: ImageData };

export default function SignatureCapture({ value, onChange, disabled = false, showPreview = false }: {
  value: string;
  onChange: (signature: string) => void;
  disabled?: boolean;
  showPreview?: boolean;
}) {
  const pad = useRef<HTMLCanvasElement>(null);
  const generation = useRef(0);
  const stroke = useRef<Stroke | null>(null);
  const [name, setName] = useState('');
  const [style, setStyle] = useState<SignatureStyle>('Classic');
  const [message, setMessage] = useState('');
  const [uploading, setUploading] = useState(false);

  useEffect(() => () => { generation.current++; }, []);

  function resetPending() {
    generation.current++;
    setMessage('');
    setUploading(false);
  }

  function clearPad() {
    stroke.current = null;
    pad.current?.getContext('2d')?.clearRect(0, 0, width, height);
  }

  function typeSignature(text: string, font: SignatureStyle) {
    resetPending();
    clearPad();
    setName(text);
    setStyle(font);
    if (!text.trim()) { onChange(''); return; }
    const image = document.createElement('canvas');
    image.width = width;
    image.height = height;
    const context = image.getContext('2d')!;
    context.font = styles[font];
    context.fillStyle = '#142337';
    context.fillText(text, 10, 105, 580);
    onChange(image.toDataURL('image/png'));
  }

  async function upload(file: File | undefined) {
    if (!file) return;
    resetPending();
    clearPad();
    setName('');
    onChange('');
    const id = generation.current;
    setUploading(true);
    try {
      if (file.size > 2 * 1024 * 1024 || !['image/png', 'image/jpeg'].includes(file.type)
        || await validateFileSignatures([file])) throw new Error();
      const bitmap = await createImageBitmap(file);
      try {
        if (bitmap.width * bitmap.height > 4_000_000) throw new Error();
        const image = document.createElement('canvas');
        image.width = width;
        image.height = height;
        const scale = Math.min(width / bitmap.width, height / bitmap.height);
        image.getContext('2d')!.drawImage(bitmap, 0, 0, bitmap.width * scale, bitmap.height * scale);
        if (generation.current === id) onChange(image.toDataURL('image/png'));
      } finally {
        bitmap.close();
      }
    } catch {
      if (generation.current === id) setMessage('Choose a PNG or JPEG signature up to 2 MB and 4 megapixels.');
    } finally {
      if (generation.current === id) setUploading(false);
    }
  }

  function point(event: PointerEvent<HTMLCanvasElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    return {
      x: (event.clientX - bounds.left) * width / bounds.width,
      y: (event.clientY - bounds.top) * height / bounds.height,
    };
  }

  function startDrawing(event: PointerEvent<HTMLCanvasElement>) {
    if (disabled || stroke.current || event.button !== 0) return;
    resetPending();
    const context = event.currentTarget.getContext('2d')!;
    stroke.current = { pointer: event.pointerId, previous: value, pixels: context.getImageData(0, 0, width, height) };
    event.currentTarget.setPointerCapture(event.pointerId);
    const { x, y } = point(event);
    context.fillStyle = context.strokeStyle = '#142337';
    context.lineWidth = 3;
    context.lineCap = context.lineJoin = 'round';
    context.beginPath();
    context.arc(x, y, 1.5, 0, 2 * Math.PI);
    context.fill();
    context.beginPath();
    context.moveTo(x, y);
    onChange('');
  }

  function continueDrawing(event: PointerEvent<HTMLCanvasElement>) {
    if (stroke.current?.pointer !== event.pointerId) return;
    const { x, y } = point(event);
    const context = event.currentTarget.getContext('2d')!;
    context.lineTo(x, y);
    context.stroke();
    context.beginPath();
    context.moveTo(x, y);
  }

  function finishDrawing(event: PointerEvent<HTMLCanvasElement>, cancel = false) {
    const current = stroke.current;
    if (!current || current.pointer !== event.pointerId) return;
    stroke.current = null;
    if (cancel || disabled) {
      event.currentTarget.getContext('2d')!.putImageData(current.pixels, 0, 0);
      onChange(current.previous);
    } else {
      setName('');
      onChange(event.currentTarget.toDataURL('image/png'));
    }
  }

  return <div className="signature-capture">
    <div className="option-row">
      <label htmlFor="signature-name">Type signature</label>
      <input id="signature-name" maxLength={80} disabled={disabled} value={name}
        onChange={event => typeSignature(event.target.value, style)}/>
      <label htmlFor="signature-style">Style</label>
      <select id="signature-style" value={style} disabled={disabled || !name.trim()}
        onChange={event => typeSignature(name, event.target.value as SignatureStyle)}>
        {Object.keys(styles).map(option => <option key={option}>{option}</option>)}
      </select>
    </div>
    <label>Upload signature PNG or JPEG<input type="file" accept="image/png,image/jpeg" disabled={disabled}
      onChange={event => { void upload(event.target.files?.[0]); event.target.value = ''; }}/></label>
    <p>Or draw your signature below.</p>
    <canvas ref={pad} width={width} height={height} aria-label="Draw signature"
      onPointerDown={startDrawing} onPointerMove={continueDrawing}
      onPointerUp={event => finishDrawing(event)} onPointerCancel={event => finishDrawing(event, true)}
      onLostPointerCapture={event => finishDrawing(event, true)}/>
    <button type="button" className="text-button" disabled={disabled} onClick={() => {
      resetPending(); clearPad(); setName(''); onChange('');
    }}>Clear signature</button>
    {uploading && <p role="status">Reading signature…</p>}
    {message && <p role="alert">{message}</p>}
    {showPreview && value && <img className="signature-draft-preview" src={value} alt="Signature preview"/>}
  </div>;
}
