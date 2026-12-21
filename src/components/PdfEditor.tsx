import { useEffect, useMemo, useRef, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import PdfPreview from './PdfPreview';
import EditorCanvas from './EditorCanvas';
import SignatureCapture from './SignatureCapture';
import EditorFormControls from './EditorFormControls';
import EditorFillForm, { editorFormValueId } from './EditorFillForm';
import { readFillableFields, type FillableField, type FormValue, type FormValueChanges } from '../utils/pdfFormValues';
import { editorFormFieldLabels, type EditorFormFieldType } from '../utils/editorFormFields';
import ExistingImageControls from './ExistingImageControls';
import { readExistingImages, replaceExistingImages, type ExistingImage, type ExistingImageChanges } from '../utils/pdfExistingImages';
import ExistingTextControls from './ExistingTextControls';
import { readExistingText, replaceExistingText, type ExistingTextChanges, type ExistingTextRun } from '../utils/pdfExistingText';
import { textMarkupKinds, type TextMarkupKind, type TextMarkupQuad } from '../utils/pdfTextMarkup';
import { editPdf, type EditorItem } from '../utils/pdfEditor';
import { markupLabels, strokeDirections, type FreehandStroke, type MarkupKind, type StrokeDirection } from '../utils/editorMarkup';
import { validateFileSignatures } from '../utils/fileValidation';
import { RESOURCE_LIMITS, validatePageCount } from '../utils/resourceLimits';

type EditSession = { items: EditorItem[]; text: ExistingTextChanges; images: ExistingImageChanges; formValues: FormValueChanges };
const emptySession: EditSession = { items: [], text: {}, images: {}, formValues: new Map() };

export default function PdfEditor({file}: {file: File}) {
  const [session,setSession]=useState<EditSession>(emptySession);
  const { items, text, images, formValues } = session;
  const [history,setHistory]=useState<EditSession[]>([]);
  const [future,setFuture]=useState<EditSession[]>([]);
  const [runs, setRuns] = useState<ExistingTextRun[] | null>(null);
  const [mode, setMode] = useState<'objects' | 'text' | 'images' | 'freehand' | 'annotate' | 'forms' | 'signature'>('objects');
  const [sourceImages, setSourceImages] = useState<ExistingImage[] | null>(null);
  const [selectedImage, setSelectedImage] = useState<string>();
  const [selectedText, setSelectedText] = useState<string>();
  const [textMessage, setTextMessage] = useState('');
  const verifiedText = useRef<{ file: File; changes: ExistingTextChanges; bytes: Uint8Array }>();
  const [fillableFields, setFillableFields] = useState<FillableField[] | null>(null);
  const [selectedField, setSelectedField] = useState('');
  const fillableNames = useMemo(() => fillableFields && new Set(fillableFields.map(field => field.name)), [fillableFields]);
  const [showSignature, setShowSignature] = useState(false);
  const [signature, setSignature] = useState('');
  const signatureBytes = useMemo(() => signature
    ? Uint8Array.from(atob(signature.split(',')[1]), character => character.charCodeAt(0))
    : null, [signature]);
  const [newFieldType, setNewFieldType] = useState<EditorFormFieldType>('text');
  const [currentPage,setCurrentPage]=useState(1);
  const [selected,setSelected]=useState<number|null>(null);
  const [count,setCount]=useState(0);
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(false);
  const [output,setOutput]=useState('');
  const [preview,setPreview]=useState<File|null>(null);
  const generation=useRef(0),sequence=useRef(0);
  useEffect(()=>()=>{if(output)URL.revokeObjectURL(output);},[output]);
  useEffect(()=>{
    const id=++generation.current;
    setSession(emptySession);setRuns(null);setMode('objects');setSourceImages(null);setSelectedImage(undefined);setSelectedText(undefined);setTextMessage('');verifiedText.current=undefined;setHistory([]);setFuture([]);setCurrentPage(1);setSelected(null);setCount(0);setError('');setOutput('');setPreview(null);
    setFillableFields(null);setSelectedField('');setShowSignature(false);setSignature('');
    async function read(){try{
      if(file.size>RESOURCE_LIMITS.maxFileBytes||!file.name.toLowerCase().endsWith('.pdf')||await validateFileSignatures([file]))throw new Error();
      const pdf=await PDFDocument.load(await file.arrayBuffer());
      if(validatePageCount(pdf.getPageCount()))throw new Error();
      if(generation.current===id)setCount(pdf.getPageCount());
    }catch{if(generation.current===id)setError('Choose a valid, unencrypted PDF with up to 500 pages and no more than 50 MB.');}}
    void read();return()=>{generation.current++;};
  },[file]);
  function invalidate(){generation.current++;setOutput('');setPreview(null);setError('');setTextMessage('');setBusy(false);}
  function change(next:EditorItem[], changes=text, imageChanges=images, filled=formValues){invalidate();setHistory(old=>[...old,session].slice(-20));setFuture([]);setSession({items:next,text:changes,images:imageChanges,formValues:filled});}
  function checkPending(id: number) {
    const deadline = Date.now() + RESOURCE_LIMITS.processingTimeoutMs;
    return () => {
      if (generation.current !== id || Date.now() > deadline) throw new Error('Processing cancelled or timed out.');
    };
  }
  function selectText(run: ExistingTextRun) {
    setSelectedText(run.id);
    setCurrentPage(run.page);
    setSelected(null);
  }
  async function toggleTextMode() {
    if (mode === 'text') { setMode('objects'); return; }
    if (runs) { setMode('text'); return; }
    const id = ++generation.current;
    const active = checkPending(id);
    setError('');
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const indexed = await readExistingText(bytes, active);
      active();
      setRuns(indexed);
      setMode('text');
    } catch (error) {
      if (id === generation.current) setError(error instanceof Error ? error.message : 'Could not identify editable PDF text.');
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }
  async function toggleImageMode() {
    if (mode === 'images') { setMode('objects'); return; }
    if (sourceImages) { setMode('images'); return; }
    const id = ++generation.current;
    const active = checkPending(id);
    setError('');
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const indexed = await readExistingImages(bytes, active);
      active();
      setSourceImages(indexed);
      setMode('images');
    } catch (error) {
      if (id === generation.current) setError(error instanceof Error ? error.message : 'Could not identify editable PDF images.');
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }
  async function toggleFormsMode() {
    if (mode === 'forms') { setMode('objects'); return; }
    if (fillableFields) { setMode('forms'); return; }
    const id = ++generation.current;
    const active = checkPending(id);
    setError('');
    setBusy(true);
    try {
      const pdf = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
      active();
      const fields = readFillableFields(pdf);
      setFillableFields(fields);
      setSelectedField(fields[0]?.name ?? '');
      setMode('forms');
    } catch (error) {
      if (id === generation.current) setError(error instanceof Error ? error.message : 'Could not read existing form fields.');
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }
  function applyFormValue(field: FillableField, value: FormValue) {
    const next = new Map(formValues);
    if (value === field.value) next.delete(field.name);
    else next.set(field.name, value);
    change(items, text, images, next);
    selectFormWidget(field.name);
  }
  function selectFormWidget(name: string) {
    setSelectedField(name);
    requestAnimationFrame(() => document.getElementById(editorFormValueId)?.focus());
  }
  function updateImage(id: string, edit?: ExistingImageChanges[string]) {
    const next = { ...images };
    if (edit) next[id] = edit;
    else delete next[id];
    change(items, text, next);
  }
  async function applyText(changes: ExistingTextChanges, message: string) {
    const id = ++generation.current;
    const active = checkPending(id);
    setError('');
    setTextMessage('');
    setBusy(true);
    try {
      const bytes = await replaceExistingText(new Uint8Array(await file.arrayBuffer()), changes, active);
      active();
      verifiedText.current = { file, changes, bytes };
      change(items, changes);
      setTextMessage(message);
    } catch (error) {
      if (id === generation.current) setError(error instanceof Error ? error.message : 'Could not change existing PDF text.');
    } finally {
      if (id === generation.current) setBusy(false);
    }
  }
  const textBytes = verifiedText.current?.file === file && verifiedText.current.changes === text
    ? verifiedText.current.bytes : undefined;
  function update(id:number, values:Partial<EditorItem>){change(items.map(item=>item.id===id?{...item,...values} as EditorItem:item));}
  function base(){return {id:++sequence.current,page:currentPage,x:10,y:10,width:40,height:10};}
  function addMarkup(kind: Exclude<MarkupKind, 'freehand'>) {
    const position = base();
    if (kind === 'whiteout') {
      change([...items, { ...position, kind }]);
    } else {
      const height = ['strike', 'underline', 'line', 'arrow'].includes(kind) ? 5 : 20;
      change([...items, { ...position, kind, height, color: kind === 'highlight' ? '#ffff00' : '#e02020', opacity: kind === 'highlight' ? 0.35 : 1, thickness: 2 }]);
    }
    setMode('objects');
    setSelected(position.id);
  }
  function addTextMarkup(markup: TextMarkupKind, quads: TextMarkupQuad[]) {
    if (items.length >= 50) return;
    const id = ++sequence.current;
    change([...items, { id, page: currentPage, kind: 'text-markup', markup, quads }]);
    setSelected(id);
  }
  function addFreehand(stroke: FreehandStroke) {
    const position = base();
    change([...items, { ...position, ...stroke, kind: 'freehand', color: '#1956b5', opacity: 1, thickness: 2 }]);
    setMode('objects');
    setSelected(position.id);
  }
  function addSignature(x: number, y: number) {
    if (!signatureBytes || items.length >= 50 || busy || !count) return;
    const position = {
      ...base(), width: 40, height: 15,
      x: Math.round(Math.max(0, Math.min(x, 60)) * 10) / 10,
      y: Math.round(Math.max(0, Math.min(y, 85)) * 10) / 10,
    };
    change([...items, { ...position, kind: 'signature', bytes: signatureBytes }]);
    setMode('objects');
    setSelected(position.id);
  }
  function addFormField() {
    const position = base();
    const fieldType = newFieldType;
    const initialSize = {
      text: { width: 40, height: 7 }, multiline: { width: 50, height: 18 },
      checkbox: { width: 6, height: 4 }, dropdown: { width: 40, height: 7 },
      radio: { width: 50, height: 18 },
    }[fieldType];
    change([...items, {
      ...position, ...initialSize, kind: 'form-field', fieldType,
      fieldName: `Field ${position.id}`, fieldValue: '', required: false,
      choices: fieldType === 'radio' || fieldType === 'dropdown' ? 'Option 1\nOption 2' : undefined,
    }]);
    setMode('objects');
    setSelected(position.id);
  }
  function duplicateSelected() {
    if (!selectedItem || selectedItem.kind === 'text-markup') return;
    const id = ++sequence.current;
    const copy = selectedItem.kind === 'form-field'
      ? { ...selectedItem, id, fieldName: `Field ${id}` }
      : { ...selectedItem, id };
    change([...items, copy]);
    setSelected(id);
  }
  async function upload(image:File|undefined, target?: string){
    if(!image)return;
    invalidate();const id=generation.current;setBusy(true);
    try{
      if((!target&&items.length>=50)||image.size>2*1024*1024||!['image/png','image/jpeg'].includes(image.type)||await validateFileSignatures([image]))throw new Error();
      const bitmap=await createImageBitmap(image);
      try{if(bitmap.width*bitmap.height>4_000_000)throw new Error();}finally{bitmap.close();}
      const bytes=new Uint8Array(await image.arrayBuffer());
      if(generation.current!==id)return;
      const format = image.type === 'image/png' ? 'png' : 'jpg';
      if (target) updateImage(target, { kind: 'replace', format, bytes });
      else change([...items,{...base(),height:30,kind:'image',format,bytes}]);
    }catch{if(generation.current===id)setError('Choose a genuine PNG or JPEG up to 2 MB and 4 megapixels.');}
    finally{if(generation.current===id)setBusy(false);}
  }
  async function save(){
    invalidate();const id=generation.current;setBusy(true);
    const active=checkPending(id);
    try{
      const baseBytes = textBytes ?? await replaceExistingText(new Uint8Array(await file.arrayBuffer()),text,active);
      active();
      const withImages = await replaceExistingImages(baseBytes, images, active);
      active();
      const bytes = items.length || formValues.size ? await editPdf(withImages, items, active, formValues) : withImages;active();
      const result=new File([bytes as BlobPart],'paperkit-edited.pdf',{type:'application/pdf'});
      setPreview(result);setOutput(URL.createObjectURL(result));
    }catch(e){if(id===generation.current)setError(e instanceof Error?e.message:'Could not edit this PDF.');}
    finally{if(id===generation.current)setBusy(false);}
  }
  function undo(){if(!history.length)return;invalidate();setFuture(old=>[...old,session].slice(-20));setSession(history[history.length-1]);setHistory(history.slice(0,-1));setSelected(null);}
  function redo(){if(!future.length)return;invalidate();setHistory(old=>[...old,session].slice(-20));setSession(future[future.length-1]);setFuture(future.slice(0,-1));setSelected(null);}
  const selectedItem=items.find(item=>item.id===selected);
  const formField = fillableFields?.find(field => field.name === selectedField);
  const formValue = formField && (formValues.get(formField.name) ?? formField.value);
  return <section aria-label="Text and image editor" className="visual-editor">
    <p>Edit supported text and images already in the PDF, or add text, images, shapes, highlights, strike-through, links, comments, fillable form fields and signatures. Markup is drawn into the page. Text editing is for document revisions. Use a dedicated redaction tool for sensitive information. Editing invalidates digital signatures.</p>
    <p className="inline-help">Up to 50 editor objects. Text supports standard Helvetica, Times and Courier fonts, one line up to 200 characters. Use automatic fitting or choose 6–144 pt. Western European characters only. New image overlays retain their proportions inside the box. Coordinates are percentages from the visible page’s top-left. Preview shows the actual exported result.</p>
    {error&&<p role="alert">{error}</p>}
    {textMessage&&<p role="status">{textMessage}</p>}
    <div className="option-row">
      <button type="button" disabled={!count || busy} aria-pressed={mode === 'text'} onClick={() => void toggleTextMode()}>Edit existing text</button>
      <button type="button" disabled={!count || busy} aria-pressed={mode === 'images'} onClick={() => void toggleImageMode()}>Edit existing images</button>
    </div>
    <div className="option-row"><button type="button" disabled={!count||busy||items.length>=50} onClick={()=>change([...items,{...base(),kind:'text',text:'New text'}])}>Add text</button><label>Add image PNG or JPEG<input type="file" accept="image/png,image/jpeg" disabled={!count||busy||items.length>=50} onChange={e=>{void upload(e.target.files?.[0]);e.target.value='';}}/></label><button type="button" disabled={busy||!history.length} onClick={undo}>Undo last change</button><button type="button" disabled={busy||!future.length} onClick={redo}>Redo last change</button></div>
    <div className="option-row">
      {(['rectangle', 'ellipse', 'highlight', 'strike', 'underline', 'line', 'arrow', 'whiteout'] as const).map(kind =>
        <button key={kind} type="button" disabled={!count || busy || items.length >= 50} onClick={() => addMarkup(kind)}>Add {markupLabels[kind].toLowerCase()}</button>)}
      <button type="button" disabled={!count || busy || items.length >= 50} aria-pressed={mode === 'annotate'}
        onClick={() => setMode(mode === 'annotate' ? 'objects' : 'annotate')}>Mark up selected text</button>
      <button type="button" disabled={!count || busy || items.length >= 50} aria-pressed={mode === 'freehand'}
        onClick={() => setMode(mode === 'freehand' ? 'objects' : 'freehand')}>Draw freehand</button>
    </div>
    <div className="option-row"><button type="button" disabled={!count||busy||items.length>=50} onClick={()=>change([...items,{...base(),kind:'web-link',url:''}])}>Add web link</button><button type="button" disabled={!count||busy||items.length>=50} onClick={()=>change([...items,{...base(),kind:'page-link',destination:1}])}>Add page link</button></div>
    <div className="option-row"><button type="button" disabled={!count||busy||items.length>=50} onClick={()=>change([...items,{...base(),kind:'comment',text:'',author:''}])}>Add comment</button></div>
    <div className="option-row">
      <button type="button" disabled={!count || busy} aria-pressed={mode === 'forms'}
        onClick={() => void toggleFormsMode()}>Fill existing form fields</button>
      <label>Form field type <select value={newFieldType} disabled={!count || busy || items.length >= 50}
        onChange={event => setNewFieldType(event.target.value as EditorFormFieldType)}>
        {Object.entries(editorFormFieldLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
      </select></label>
      <button type="button" disabled={!count || busy || items.length >= 50} onClick={addFormField}>Add form field</button>
    </div>
    <div className="option-row">
      <button type="button" disabled={!count || busy} aria-expanded={showSignature} onClick={() => {
        if (showSignature) {
          setSignature('');
          if (mode === 'signature') setMode('objects');
        }
        setShowSignature(!showSignature);
      }}>Add signature</button>
    </div>
    {showSignature && <section className="editor-signature" aria-label="Create signature">
      <SignatureCapture value={signature} onChange={next => {
        setSignature(next);
        if (!next && mode === 'signature') setMode('objects');
      }} disabled={busy} showPreview/>
      <p className="inline-help">Place the signature on the current page, then drag or resize it. Add it again to sign another page. The exported signature is a visual image without certificate verification.</p>
      <button type="button" className="primary-button" disabled={busy || !count || !signatureBytes || items.length >= 50}
        aria-pressed={mode === 'signature'} onClick={() => setMode(mode === 'signature' ? 'objects' : 'signature')}>Place signature on page</button>
    </section>}
    {items.some(item => item.kind === 'form-field') &&
      <p className="inline-help">Name and position the new fields. Enter initial values or choices below. You can fill the exported fields in a PDF viewer.</p>}
    <p className="inline-help">Comments are editable sticky notes in supporting PDF viewers. Enter up to 2000 characters and an optional author. The 22 pt note icon must fit inside the page. The canvas preview does not display comment icons or text; open the download in a PDF viewer to review them. Existing comments are preserved; use Edit PDF comments to change supported standalone notes.</p>
    <p className="inline-help">Links use a blue outlined area in the exported PDF. Use HTTP/HTTPS URLs or a destination page. Preview shows placement; open the download in a PDF viewer to follow links. Existing links are preserved; use Edit PDF links to change their supported destinations. These controls change only links added in this session.</p>
    <p className="inline-help">Highlights use translucent color; strike-through runs through the center of its box. Underlines run along the bottom of their box. Position and size markup on the page or use the fields below.</p>
    {count>0&&<>
      <div className="editor-document-bar"><strong title={file.name}>{file.name}</strong><div className="option-row"><button type="button" disabled={currentPage<=1} onClick={()=>setCurrentPage(p=>p-1)}>Previous editing page</button><label>Editing page<select aria-label="Editing page" value={currentPage} onChange={e=>{setCurrentPage(Number(e.target.value));setSelected(null);}}>{Array.from({length:count},(_,i)=><option key={i+1} value={i+1}>{i+1} of {count}</option>)}</select></label><button type="button" disabled={currentPage>=count} onClick={()=>setCurrentPage(p=>p+1)}>Next editing page</button></div></div>
      <EditorCanvas onPlaceSignature={mode === 'signature' && signatureBytes ? addSignature : undefined}
        onCancelSignature={() => setMode('objects')} annotateText={mode === 'annotate' && items.length < 50} onApplyTextMarkup={addTextMarkup}
        drawFreehand={mode === 'freehand'} onDrawFreehand={addFreehand} onCancelFreehand={() => setMode('objects')} file={file} items={items} page={currentPage} selected={selected} disabled={busy} onSelect={setSelected} onChange={update}
        text={text} textBytes={textBytes} textRuns={mode === 'text' ? runs : null} selectedText={selectedText} onSelectText={selectText}
        imageChanges={images} sourceImages={mode === 'images' ? sourceImages : null} selectedImage={selectedImage} onSelectImage={setSelectedImage}
        formValues={formValues} formFields={mode === 'forms' ? fillableNames : null}
        selectedFormField={selectedField} onSelectFormField={selectFormWidget}
        onDelete={id=>{change(items.filter(item=>item.id!==id));setSelected(null);}}/>
      {mode === 'forms' && <section aria-label="Fill existing fields">
        {fillableFields?.length ? <>
          <div className="option-row">
            <label htmlFor="existing-form-field">Existing form field</label>
            <select id="existing-form-field" value={selectedField} disabled={busy}
              onChange={event => setSelectedField(event.target.value)}>
              {fillableFields.map(field => <option key={field.name} value={field.name}>{field.name}</option>)}
            </select>
          </div>
          {formField && formValue !== undefined && <EditorFillForm key={JSON.stringify([formField.name, formValue])}
            field={formField} value={formValue} disabled={busy} onApply={value => applyFormValue(formField, value)}/>}
        </> : <p role="status">No editable text, checkbox, dropdown or radio fields were found.</p>}
      </section>}
      {mode === 'images' && sourceImages && <ExistingImageControls images={sourceImages.filter(image => image.page === currentPage)}
        changes={images} disabled={busy} selected={selectedImage} onSelect={setSelectedImage}
        onRemove={id => updateImage(id, { kind: 'remove' })} onRestore={id => updateImage(id)} onReplace={(file, id) => void upload(file, id)}/>}
      {mode === 'text' && runs && <ExistingTextControls runs={runs} page={currentPage} changes={text} busy={busy}
        selected={runs.find(run=>run.id===selectedText && run.page===currentPage)} onSelect={selectText} onApply={(changes,message)=>void applyText(changes,message)}/>}
      <div className="option-row"><span>{items.length} of 50 objects</span><button type="button" disabled={busy||!selectedItem||selectedItem.kind==='text-markup'||items.length>=50} onClick={duplicateSelected}>Duplicate selected object</button><button type="button" disabled={busy||!selectedItem} onClick={()=>{change(items.filter(item=>item.id!==selected));setSelected(null);}}>Delete selected object</button></div>
    </>}
    {items.map((item,index)=>item.kind === 'text-markup' ? <fieldset key={item.id} disabled={busy} className="editor-item">
      <legend>{textMarkupKinds[item.markup].label} annotation {index + 1}</legend>
      <button type="button" onClick={() => { setCurrentPage(item.page); setMode('annotate'); setSelected(item.id); }}>View annotation on page {item.page}</button>
      <button type="button" onClick={() => change(items.filter(entry => entry.id !== item.id))}>Remove annotation {index + 1}</button>
    </fieldset> : <fieldset key={item.id} disabled={busy} className={selected===item.id?"editor-item is-selected":"editor-item"}><legend>{item.kind === 'form-field' ? `${editorFormFieldLabels[item.fieldType]} field ${index + 1}`
        : `${({text:'Text',image:'Image',signature:'Signature',...markupLabels,'web-link':'Web link','page-link':'Page link',comment:'Comment'})[item.kind]} overlay ${index + 1}`}</legend>
      <button type="button" aria-pressed={selected===item.id} onClick={()=>{setSelected(item.id);if(item.page>=1&&item.page<=count)setCurrentPage(item.page);}}>Select object {index+1} on page</button>
      {item.kind === 'form-field' && <EditorFormControls field={item} onChange={values => update(item.id, values)}/>}
      {item.kind==='comment'&&<><label>Comment<textarea aria-label={`Overlay ${index+1} comment`} maxLength={2000} rows={4} value={item.text} onChange={e=>update(item.id,{text:e.target.value})}/></label><label>Author (optional)<input aria-label={`Overlay ${index+1} author`} maxLength={100} value={item.author} onChange={e=>update(item.id,{author:e.target.value})}/></label></>}
      {item.kind==='text'&&<label>Text<input aria-label={`Overlay ${index+1} text`} maxLength={200} value={item.text} onChange={e=>update(item.id,{text:e.target.value})}/></label>}
      {item.kind==='text'&&<><label>Font family<select aria-label={`Overlay ${index+1} font family`} value={item.fontFamily??'Helvetica'} onChange={e=>update(item.id,{fontFamily:e.target.value as 'Helvetica'|'Times'|'Courier'})}>{['Helvetica','Times','Courier'].map(f=><option key={f}>{f}</option>)}</select></label><label><input type="checkbox" aria-label={`Overlay ${index+1} bold`} checked={item.bold??false} onChange={e=>update(item.id,{bold:e.target.checked})}/>Bold</label><label><input type="checkbox" aria-label={`Overlay ${index+1} italic`} checked={item.italic??false} onChange={e=>update(item.id,{italic:e.target.checked})}/>Italic</label><label>Font size (pt, blank to fit)<input type="number" aria-label={`Overlay ${index+1} font size`} min={6} max={144} value={item.fontSize??''} onChange={e=>update(item.id,{fontSize:e.target.value===''?undefined:Number(e.target.value)})}/></label><label>Text color<input type="color" aria-label={`Overlay ${index+1} text color`} value={item.textColor??'#000000'} onChange={e=>update(item.id,{textColor:e.target.value})}/></label></>}
      {item.kind==='web-link'&&<label>Destination URL<input aria-label={`Overlay ${index+1} URL`} type="url" maxLength={2048} placeholder="https://example.com" value={item.url} onChange={e=>update(item.id,{url:e.target.value})}/></label>}
      {item.kind==='page-link'&&<label>Destination page<input aria-label={`Overlay ${index+1} destination`} type="number" min={1} max={count} value={item.destination} onChange={e=>update(item.id,{destination:Number(e.target.value)})}/></label>}
      {'color' in item&&<><label>Color<input aria-label={`Overlay ${index+1} color`} type="color" value={item.color} onChange={e=>update(item.id,{color:e.target.value})}/></label><label>Opacity<input aria-label={`Overlay ${index+1} opacity`} type="number" min={0.05} max={1} step={0.05} value={item.opacity} onChange={e=>update(item.id,{opacity:Number(e.target.value)})}/></label>{item.kind!=='highlight'&&<label>Line thickness (pt)<input aria-label={`Overlay ${index+1} thickness`} type="number" min={0.5} max={12} step={0.5} value={item.thickness} onChange={e=>update(item.id,{thickness:Number(e.target.value)})}/></label>}</>}
      {item.kind === 'whiteout' && <p className="inline-help">Whiteout covers content visually. The underlying content can still be recovered. Use a dedicated redaction tool for sensitive information.</p>}
      {(item.kind === 'line' || item.kind === 'arrow') && <label>Direction<select aria-label={`Overlay ${index + 1} direction`}
        value={item.direction ?? 'right'} onChange={event => update(item.id, { direction: event.target.value as StrokeDirection })}>
        {Object.entries(strokeDirections).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      {(item.kind === 'rectangle' || item.kind === 'ellipse') && <>
        <label><input type="checkbox" aria-label={`Overlay ${index + 1} fill shape`} checked={item.fillColor !== undefined}
          onChange={event => update(item.id, { fillColor: event.target.checked ? item.color : undefined })}/>Fill shape</label>
        {item.fillColor !== undefined && <label>Fill color<input type="color" aria-label={`Overlay ${index + 1} fill color`} value={item.fillColor}
          onChange={event => update(item.id, { fillColor: event.target.value })}/></label>}
      </>}
      {(['page','x','y','width','height'] as const).filter(key=>item.kind!=='comment'||(key!=='width'&&key!=='height')).map(key=><label key={key}>{({page:'Page',x:'Left (%)',y:'Top (%)',width:'Width (%)',height:'Height (%)'})[key]}<input aria-label={`${item.kind === 'form-field' ? 'Field' : item.kind === 'signature' ? 'Signature' : 'Overlay'} ${index+1} ${key}`} type="number" min={key==='page'?1:key==='width'||key==='height'?0.1:0} max={key==='page'?count:100} step={key==='page'?1:0.1} value={item[key]} onChange={e=>update(item.id,{[key]:Number(e.target.value)})}/></label>)}
      <button type="button" onClick={()=>change(items.filter(entry=>entry.id!==item.id))}>{item.kind === 'form-field' ? 'Remove field' : item.kind === 'signature' ? 'Remove signature' : 'Remove overlay'} {index+1}</button>
    </fieldset>)}
    <p className="inline-help">Processing stays on this device. Undo and redo retain the last 20 changes until you clear files or switch tools. Later overlays are drawn on top of earlier ones.</p>
    <button className="primary-button" disabled={busy||!count||(!items.length&&!Object.keys(text).length&&!Object.keys(images).length&&!formValues.size)} onClick={save}>{busy?'Preparing preview…':'Preview edited PDF'}</button>
    {busy&&<button className="text-button" onClick={()=>{invalidate();setError('Processing cancelled.');}}>Cancel editing</button>}
    {preview&&<PdfPreview file={preview}/>}
    {output&&<><p role="status">Edited PDF verified. Review the preview before downloading.</p><a className="primary-button" href={output} download="paperkit-edited.pdf">Download edited PDF</a></>}
  </section>;
}
