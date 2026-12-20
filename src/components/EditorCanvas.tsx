import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { getDocument, GlobalWorkerOptions, TextLayer, type RenderTask } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { editPdf, type EditorItem } from '../utils/pdfEditor';
import { replaceExistingText, type ExistingTextChanges, type ExistingTextRun } from '../utils/pdfExistingText';
import { replaceExistingImages, type ExistingImage, type ExistingImageChanges } from '../utils/pdfExistingImages';
import EditorTextMarkup, { type EditorTextLayer } from './EditorTextMarkup';
import type { TextMarkupKind, TextMarkupQuad } from '../utils/pdfTextMarkup';
import FreehandLayer from './FreehandLayer';
import type { FreehandStroke } from '../utils/editorMarkup';
import { transformEditorBox, type EditorBox } from '../utils/editorGeometry';
import type { FormValueChanges } from '../utils/pdfFormValues';
import { RESOURCE_LIMITS } from '../utils/resourceLimits';
GlobalWorkerOptions.workerSrc = workerUrl;

type Props = {
  onPlaceSignature?: (x: number, y: number) => void;
  onCancelSignature: () => void;
  formValues: FormValueChanges;
  formFields: ReadonlySet<string> | null;
  selectedFormField: string;
  onSelectFormField: (name: string) => void;
  annotateText: boolean;
  onApplyTextMarkup: (kind: TextMarkupKind, quads: TextMarkupQuad[]) => void;
  drawFreehand: boolean;
  onDrawFreehand: (stroke: FreehandStroke) => void;
  onCancelFreehand: () => void;
  imageChanges: ExistingImageChanges;
  sourceImages: ExistingImage[] | null;
  selectedImage?: string;
  onSelectImage: (id: string) => void;
  text: ExistingTextChanges; textBytes?: Uint8Array; textRuns: ExistingTextRun[] | null; selectedText?: string; onSelectText: (run: ExistingTextRun) => void; file: File; items: EditorItem[]; page: number; selected: number | null; disabled: boolean; onSelect: (id: number) => void; onChange: (id: number, box: EditorBox) => void; onDelete: (id: number) => void };
type FormWidget = { id: string; name: string; box: EditorBox };
type PlacedItem = Exclude<EditorItem, { kind: 'text-markup' }>;
type Gesture = { id: number; pointer: number; x: number; y: number; width: number; height: number; box: EditorBox; resize: boolean };

export default function EditorCanvas({ file, items, page, selected, disabled, onSelect, onChange, onDelete, text, textBytes, textRuns, selectedText, onSelectText, imageChanges, sourceImages, selectedImage, onSelectImage, drawFreehand, onDrawFreehand, onCancelFreehand, annotateText, onApplyTextMarkup, formValues, formFields, selectedFormField, onSelectFormField, onPlaceSignature, onCancelSignature }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const signatureTarget = useRef<HTMLButtonElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [draft, setDraft] = useState<{ id: number; box: EditorBox } | null>(null);
  const [formWidgets, setFormWidgets] = useState<{ file: File; page: number; widgets: FormWidget[] }>();
  const [ready, setReady] = useState(false);
  const [textLayer, setTextLayer] = useState<EditorTextLayer | null>(null);
  const textLayerSource = useRef<{ file: File; page: number; text: ExistingTextChanges; overlays: string }>();
  const textOverlays = JSON.stringify(items.filter(item => item.kind === 'text'));
  const [message, setMessage] = useState('Preparing page…');
  const [noteSize, setNoteSize] = useState({ width: 4, height: 4 });
  useEffect(() => { gesture.current = null; setDraft(null); }, [file, page, items, disabled]);
  useEffect(() => { setReady(false); }, [file, page]);
  const placingSignature = Boolean(onPlaceSignature);
  useEffect(() => {
    if (ready && placingSignature && !disabled) signatureTarget.current?.focus();
  }, [ready, placingSignature, disabled]);
  useEffect(() => {
    let stopped = false;
    let task: ReturnType<typeof getDocument> | undefined;
    let render: RenderTask | undefined;
    let selectionLayer: TextLayer | undefined;
    const cachedLayer = textLayerSource.current;
    const needsTextLayer = annotateText && (!cachedLayer || cachedLayer.file !== file || cachedLayer.page !== page
      || cachedLayer.text !== text || cachedLayer.overlays !== textOverlays);
    if (needsTextLayer || !annotateText) {
      textLayerSource.current = undefined;
      setTextLayer(null);
    }
    setMessage('Preparing page…');
    const timer = window.setTimeout(() => { void draw(); }, 200);
    async function draw() {
      try {
        const deadline = Date.now() + RESOURCE_LIMITS.processingTimeoutMs;
        const active = () => { if (stopped || Date.now() > deadline) throw new Error('Preview cancelled or timed out.'); };
        const base = textBytes ?? await replaceExistingText(new Uint8Array(await file.arrayBuffer()), text, active);
        active();
        let data = new Uint8Array(await replaceExistingImages(base, imageChanges, active));
        active();
        let warning = '';
        if (items.length || formValues.size) {
          try { data = new Uint8Array(await editPdf(data, items, active, formValues)); }
          catch (error) { active(); warning = error instanceof Error ? error.message : 'Complete the object properties to preview edits.'; }
        }
        active();
        task = getDocument({ data, isEvalSupported: false });
        const pdf = await task.promise; active();
        const pdfPage = await pdf.getPage(page); active();
        const natural = pdfPage.getViewport({ scale: 1 });
        if (![natural.width, natural.height].every(n => Number.isFinite(n) && n > 0)) throw new Error();
        const viewport = pdfPage.getViewport({ scale: 1100 / Math.max(natural.width, natural.height) });
        const buffer = document.createElement('canvas');
        buffer.width = Math.ceil(viewport.width); buffer.height = Math.ceil(viewport.height);
        render = pdfPage.render({ canvasContext: buffer.getContext('2d')!, viewport });
        await render.promise; active();
        if (!canvas.current) return;
        canvas.current.width = buffer.width; canvas.current.height = buffer.height;
        canvas.current.getContext('2d')!.drawImage(buffer, 0, 0);
        setNoteSize({ width: 2200 / natural.width, height: 2200 / natural.height });
        setReady(true);
        if (needsTextLayer) {
          const element = document.createElement('div');
          element.className = 'editor-pdf-text-layer';
          const unrotated = pdfPage.getViewport({ scale: 1, rotation: 0 });
          selectionLayer = new TextLayer({ container: element, viewport: unrotated, textContentSource: pdfPage.streamTextContent() });
          await selectionLayer.render();
          active();
          const [left, bottom, right, top] = unrotated.viewBox;
          textLayerSource.current = { file, page, text, overlays: textOverlays };
          setTextLayer({ element, spans: selectionLayer.textDivs, width: right - left, height: top - bottom, rotation: natural.rotation, page });
        }
        if (formFields) {
          const annotations = await pdfPage.getAnnotations({ intent: 'display' });
          active();
          const widgets: FormWidget[] = [];
          for (const annotation of annotations) {
            if (annotation.subtype !== 'Widget' || annotation.hidden || !formFields.has(annotation.fieldName) || !annotation.rect) continue;
            const [x1, y1, x2, y2] = natural.convertToViewportRectangle(annotation.rect);
            if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
            const left = Math.max(0, Math.min(x1, x2)), top = Math.max(0, Math.min(y1, y2));
            const right = Math.min(natural.width, Math.max(x1, x2)), bottom = Math.min(natural.height, Math.max(y1, y2));
            if (right <= left || bottom <= top) continue;
            widgets.push({ id: annotation.id, name: annotation.fieldName,
              box: { x: left / natural.width * 100, y: top / natural.height * 100,
                width: (right - left) / natural.width * 100, height: (bottom - top) / natural.height * 100 } });
          }
          setFormWidgets({ file, page, widgets });
        }
        setMessage(warning ? `Showing the page without pending editor changes. ${warning}` : 'Preview includes current edits. Selection outlines are not exported.');
      } catch { if (!stopped) setMessage('Page preview unavailable. Check the document and object properties.'); }
      finally { await task?.destroy().catch(() => {}); }
    }
    return () => { stopped = true; clearTimeout(timer); render?.cancel(); selectionLayer?.cancel(); void task?.destroy().catch(() => {}); };
  }, [file, items, page, text, textBytes, imageChanges, annotateText, textOverlays, formValues, formFields]);
  function boxFor(item: PlacedItem): EditorBox { return item.kind === 'comment' ? { ...item, ...noteSize } : item; }
  function start(event: PointerEvent<HTMLButtonElement>, item: PlacedItem, resize = false) {
    if (disabled || !ready || event.button !== 0 || !sheet.current) return;
    event.preventDefault(); event.stopPropagation(); onSelect(item.id); event.currentTarget.focus();
    const bounds = sheet.current.getBoundingClientRect();
    gesture.current = { id: item.id, pointer: event.pointerId, x: event.clientX, y: event.clientY, width: bounds.width, height: bounds.height, box: boxFor(item), resize };
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    setDraft({ id: g.id, box: transformEditorBox(g.box, (event.clientX - g.x) / g.width * 100, (event.clientY - g.y) / g.height * 100, g.resize) });
  }
  function finish(event: PointerEvent<HTMLButtonElement>, cancel = false) {
    const g = gesture.current;
    if (!g || g.pointer !== event.pointerId) return;
    gesture.current = null; setDraft(null);
    if (!cancel) {
      const box = transformEditorBox(g.box, (event.clientX - g.x) / g.width * 100, (event.clientY - g.y) / g.height * 100, g.resize);
      if (['x', 'y', 'width', 'height'].some(key => box[key as keyof EditorBox] !== g.box[key as keyof EditorBox])) onChange(g.id, box);
    }
  }
  return <section className="editor-canvas" aria-label="Visual page editor">
    <p aria-live="polite">{message}</p>
    <div className="editor-sheet" ref={sheet} hidden={!ready}>
      <canvas ref={canvas} role="img" aria-label={`Editing page ${page}`}/>
      {ready && onPlaceSignature && <button type="button" ref={signatureTarget} className="editor-signature-target"
        disabled={disabled} aria-label="Choose signature position on page"
        onClick={event => {
          const bounds = event.currentTarget.getBoundingClientRect();
          onPlaceSignature(event.detail === 0 ? 10 : (event.clientX - bounds.left) / bounds.width * 100,
            event.detail === 0 ? 70 : (event.clientY - bounds.top) / bounds.height * 100);
        }}
        onKeyDown={event => { if (event.key === 'Escape') onCancelSignature(); }}/>}
      {ready && drawFreehand && !disabled && <FreehandLayer key={page} onFinish={onDrawFreehand} onCancel={onCancelFreehand}/>}
      {ready && textRuns?.filter(run => run.page === page).map(run => <button type="button" key={run.id}
        className="editor-text-hit" aria-label={`Edit text: ${text[run.id] ?? run.text}`} disabled={disabled}
        aria-pressed={selectedText === run.id} onClick={() => {
          onSelectText(run);
          document.getElementById('existing-text-draft')?.focus();
        }} style={{ left: `${run.box.x}%`, top: `${run.box.y}%`, width: `${run.box.width}%`, height: `${run.box.height}%` }}/>)}
      {ready && sourceImages?.filter(image => image.page === page).map((image, index) => <button type="button" key={image.id}
        className="editor-image-hit" aria-label={`Select existing image ${index + 1}`} disabled={disabled}
        aria-pressed={selectedImage === image.id} onClick={() => onSelectImage(image.id)}
        style={{ left: `${image.box.x}%`, top: `${image.box.y}%`, width: `${image.box.width}%`, height: `${image.box.height}%` }}>
        <span>{index + 1}</span>
      </button>)}
      {ready && formFields && formWidgets?.file === file && formWidgets.page === page && formWidgets.widgets.map(({ id, name, box }) =>
        <button key={id} type="button" className="editor-form-hit" disabled={disabled} aria-label={`Fill field: ${name}`}
          aria-pressed={selectedFormField === name} onClick={() => onSelectFormField(name)}
          style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.width}%`, height: `${box.height}%` }}/>)}
      {ready && !textRuns && !sourceImages && !formFields && !drawFreehand && !annotateText && !placingSignature && items.map((item, index) => {
        if (item.kind === 'text-markup' || item.page !== page) return null;
        const number = index + 1;
        const label = item.kind === 'form-field' ? `form field ${number}` : item.kind === 'signature' ? `signature ${number}` : `overlay ${number}`;
        const box = draft?.id === item.id ? draft.box : boxFor(item);
        return <div key={item.id} className={selected === item.id ? 'editor-object is-selected' : 'editor-object'} style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.width}%`, height: `${box.height}%` }}>
          <button type="button" disabled={disabled} className="editor-object-hit" aria-label={`Select ${label}`} aria-pressed={selected === item.id}
            onClick={() => onSelect(item.id)} onPointerDown={e => start(e, item)} onPointerMove={move} onPointerUp={e => finish(e)} onPointerCancel={e => finish(e, true)}
            onLostPointerCapture={() => { gesture.current = null; setDraft(null); }}
            onKeyDown={e => {
              if (e.key === 'Escape') { gesture.current = null; setDraft(null); return; }
              if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); onDelete(item.id); return; }
              const delta: Record<string, number[]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
              if (delta[e.key]) { e.preventDefault(); const [x, y] = delta[e.key]; onChange(item.id, transformEditorBox(boxFor(item), x * (e.shiftKey ? 5 : 1), y * (e.shiftKey ? 5 : 1))); }
            }}><span>{number}</span></button>
          {selected === item.id && item.kind !== 'comment' && <button type="button" disabled={disabled} className="editor-resize" aria-label={`Resize ${label}`} onPointerDown={e => start(e, item, true)} onPointerMove={move} onPointerUp={e => finish(e)} onPointerCancel={e => finish(e, true)} onLostPointerCapture={() => { gesture.current = null; setDraft(null); }} onKeyDown={e => {
            if (e.key === 'Escape') { gesture.current = null; setDraft(null); }
            const delta: Record<string, number[]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
            if (delta[e.key]) { e.preventDefault(); const [x, y] = delta[e.key]; onChange(item.id, transformEditorBox(item, x * (e.shiftKey ? 5 : 1), y * (e.shiftKey ? 5 : 1), true)); }
          }}>↘</button>}
        </div>;
      })}
    </div>
    {annotateText && !disabled && textLayer?.page === page && sheet.current &&
      <EditorTextMarkup sheet={sheet.current} layer={textLayer} onApply={onApplyTextMarkup}/>}
    {!annotateText && <p className="inline-help">{textRuns ? 'Select an outlined text run to edit it.' : sourceImages ? 'Select an outlined image to edit it.' : formFields ? 'Choose an outlined form field or select one from the list below.' : drawFreehand ? 'Drag on the page to draw a stroke. Press Escape to exit freehand drawing.' : placingSignature ? 'Click where the signature should go. Press Enter to use the default position or Escape to cancel.' : 'Select an added object to move it. Drag its corner to resize, or use arrow keys (Shift for larger steps). Delete removes the selected object; Escape cancels a drag. Numeric properties below provide exact placement.'}</p>}
  </section>;
}
