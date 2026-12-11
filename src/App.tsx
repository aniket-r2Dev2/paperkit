import { mixPdfs } from './utils/mixPdf';
import PdfComments from './components/PdfComments';
import PdfLinks from './components/PdfLinks';
import PdfEditor from './components/PdfEditor';
import PdfSecurity from './components/PdfSecurity';
import PdfBookmarks from './components/PdfBookmarks';
import PdfMetadata from './components/PdfMetadata';
import type { OverlayOptions } from './utils/pageOverlay';
import SignPdf from './components/SignPdf';
import FillForm from './components/FillForm';
import { paperSizes } from './utils/resizeOptions';
import CropPreview from './components/CropPreview';
import { cropPages, edges, initialMargins } from './utils/cropPages';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowDownToLine, ArrowRight, ArrowUp, ArrowUpDown, Check, ChevronDown, FileImage, FileText, Files, FileUp, FileWarning, LockKeyhole, Menu, RotateCw, Scissors, ShieldCheck, Sparkles, Trash2, UploadCloud, X } from 'lucide-react';
import PdfPreview from './components/PdfPreview';
import PageReorder from './components/PageReorder';
import { validateFileSignatures, validateFilesForTool } from './utils/fileValidation';
import { parsePageRange } from './utils/pageRange';
import { MAX_SPLIT_OUTPUTS, parseSplitRanges } from './utils/splitRanges';
import { createPdfZip, createImageZip } from './utils/zip';
import { type ImageFormat, type Resolution } from './utils/imageExportOptions';
import { COMPRESSION_PRESETS, type CompressionPreset, type CompressionOutcome } from './utils/compressionOptions';
import { mergeFilesInOrder } from './utils/mergePdfFiles';
import { revokeObjectUrls } from './utils/objectUrl';
import { assertProcessingActive, createProcessingDeadline, RESOURCE_LIMITS, validateIncomingFiles, validateOutputSize, validatePageCount } from './utils/resourceLimits';

type ToolKey = 'merge' | 'rotate' | 'extract' | 'split' | 'delete' | 'reorder' | 'images' | 'pdf-images' | 'compress' | 'pdf-text' | 'crop' | 'resize' | 'forms' | 'sign' | 'overlay' | 'metadata' | 'bookmarks' | 'protect' | 'unlock' | 'editor' | 'links' | 'comments' | 'mix';
const tools = [
 {key:'mix' as const,label:'Alternate & mix PDFs',description:'Interleave two PDFs, including front and back scans.',icon:Files},
 {key:'comments' as const,label:'Edit PDF comments',description:'Edit or remove existing standalone sticky notes.',icon:FileText},
 {key:'links' as const,label:'Edit PDF links',description:'Change or remove existing web and page links.',icon:FileText},
 {key:'editor' as const,label:'Add text & images',description:'Edit supported PDF text and add images, markup, links and comments.',icon:FileText},
 {key:'protect' as const,label:'Protect PDF',description:'Add password protection to your PDF.',icon:LockKeyhole},
 {key:'unlock' as const,label:'Unlock PDF',description:'Remove encryption with the correct password.',icon:LockKeyhole},
 {key:'merge' as const,label:'Merge PDF',description:'Combine PDFs and images in the order you choose.',icon:Files,tag:'Popular'},
 {key:'rotate' as const,label:'Rotate pages',description:'Turn pages the right way up.',icon:RotateCw},
 {key:'extract' as const,label:'Extract pages',description:'Save selected pages as a new file.',icon:Scissors},
 {key:'split' as const,label:'Split PDF',description:'Split every page or choose custom ranges.',icon:Files},
 {key:'delete' as const,label:'Delete pages',description:'Remove selected pages from a PDF.',icon:Trash2},
 {key:'reorder' as const,label:'Reorder pages',description:'Drag pages into the order you want.',icon:ArrowUpDown},
 {key:'images' as const,label:'Images to PDF',description:'Turn JPG or PNG images into a PDF.',icon:FileImage},
 {key:'pdf-images' as const,label:'PDF to Images',description:'Export PDF pages as PNG or JPEG images.',icon:FileImage},
 {key:'bookmarks' as const,label:'Edit PDF bookmarks',description:'Create and edit nested navigation to important pages.',icon:FileText},
 {key:'metadata' as const,label:'Edit PDF properties',description:'View and edit title, author, subject and keywords.',icon:FileText},
 {key:'overlay' as const,label:'Watermark & page labels',description:'Add watermarks, numbering, headers and footers.',icon:FileText},
 {key:'sign' as const,label:'Sign PDF',description:'Type, draw or upload and place a signature.',icon:FileText},
 {key:'forms' as const,label:'Fill PDF Form',description:'Complete existing text, checkbox and radio fields.',icon:FileText},
 {key:'resize' as const,label:'Resize PDF',description:'Fit PDF pages to a standard or custom sheet.',icon:Files},
 {key:'crop' as const,label:'Crop PDF',description:'Trim margins on all or selected pages.',icon:Scissors},
 {key:'pdf-text' as const,label:'PDF to Text',description:'Download selectable PDF text as a UTF-8 text file.',icon:FileText},
 {key:'compress' as const,label:'Compress PDF',description:'Reduce PDF size with clear quality trade-offs.',icon:Files}
];
const toolGroups: { label: string; keys: ToolKey[] }[] = [
 { label: 'Organize pages', keys: ['merge','mix','split','extract','delete','reorder','rotate'] },
 { label: 'Edit & annotate', keys: ['editor','comments','links','bookmarks','metadata','overlay','crop','resize'] },
 { label: 'Convert & compress', keys: ['images','pdf-images','pdf-text','compress'] },
 { label: 'Sign & secure', keys: ['sign','forms','protect','unlock'] },
];
type Status = 'idle'|'processing'|'done'|'error';

export default function App() {
 const inputRef=useRef<HTMLInputElement>(null);
 const processingControllerRef=useRef<AbortController|null>(null);
 const [files,setFiles]=useState<File[]>([]);
 const [toolQuery,setToolQuery]=useState('');
 const [toolCategory,setToolCategory]=useState('All categories');
 const searchRef=useRef<HTMLInputElement>(null);
 const [activeTool,setActiveTool]=useState<ToolKey>('merge');
 const [status,setStatus]=useState<Status>('idle');
 const [error,setError]=useState('');
 const [dragging,setDragging]=useState(false);
 const [pageRange,setPageRange]=useState('1');
 const [splitMode,setSplitMode]=useState<'every'|'ranges'>('every');
 const [splitRangeInput,setSplitRangeInput]=useState('1-3, 5');
 const [size,setSize]=useState<keyof typeof paperSizes|'custom'>('A4');
 const [customWidth,setCustomWidth]=useState('210');
 const [customHeight,setCustomHeight]=useState('297');
 const [resizeRange,setResizeRange]=useState('');
 const [overlay,setOverlay]=useState<OverlayOptions>({kind:'watermark',text:'DRAFT',range:'',size:36,opacity:0.25,angle:0,start:1,x:50,y:50});
 const [cropRange,setCropRange]=useState('');
 const [margins,setMargins]=useState(initialMargins);
 const [textRange,setTextRange]=useState('');
 const [imageFormat,setImageFormat]=useState<ImageFormat>('png');
 const [imageDpi,setImageDpi]=useState<Resolution>(150);
 const [imageSelection,setImageSelection]=useState<'all'|'selected'>('all');
 const [imageRange,setImageRange]=useState('1-3');
 const [compressionPreset,setCompressionPreset]=useState<CompressionPreset>('lossless');
 const [compressionSummary,setCompressionSummary]=useState<Omit<CompressionOutcome,'bytes'>|null>(null);
 const [pageOrder,setPageOrder]=useState<number[]>([]);
 const [reverseSecond,setReverseSecond]=useState(false);
 const [rotation,setRotation]=useState('90');
 const [rotationRange,setRotationRange]=useState('');
 const [rotationScope,setRotationScope]=useState<'all'|'selected'>('all');
 useEffect(()=>{setPageOrder([]);setPageRange('');setRotationRange('');setRotationScope('all');},[files]);
 const [outputUrl,setOutputUrl]=useState('');
 const [zipUrl,setZipUrl]=useState('');
 const [zipName,setZipName]=useState('paperkit-split.zip');
 const [splitOutputs,setSplitOutputs]=useState<{url:string;name:string}[]>([]);
 const [outputName,setOutputName]=useState('paperkit-output.pdf');
 const [mobileMenuOpen,setMobileMenuOpen]=useState(false);
 useEffect(() => () => { processingControllerRef.current?.abort(); }, []);
 useEffect(() => () => { revokeObjectUrls([outputUrl, zipUrl, ...splitOutputs.map(output=>output.url)].filter(Boolean)); }, [outputUrl,zipUrl,splitOutputs]);
 const resetOutput=useCallback(()=>{processingControllerRef.current?.abort();processingControllerRef.current=null;setOutputUrl('');setZipUrl('');setSplitOutputs([]);setCompressionSummary(null);setStatus('idle');setError('');},[]);
 const onPageOrderChange=useCallback((order:number[])=>{resetOutput();setPageOrder(order);},[resetOutput]);
 const addFiles=(incoming:FileList|File[])=>{
  resetOutput();
  const accepted=Array.from(incoming);
  if(!accepted.length){setError('Choose a PDF, PNG, or JPG/JPEG file.');setStatus('error');return;}
  const invalidFile=accepted.some(file=>{
   const typeOk=file.type==='application/pdf'||file.type==='image/png'||file.type==='image/jpeg';
   const extOk=/\.(pdf|png|jpe?g)$/i.test(file.name);
   return !typeOk||!extOk||file.size<=0;
  });
  if(invalidFile){setError('Only non-empty PDF, PNG, and JPG/JPEG files are supported. Remove unsupported files and try again.');setStatus('error');return;}
  const limitError=validateIncomingFiles(files,accepted);
  if(limitError){setError(limitError);setStatus('error');return;}
  setFiles(current=>[...current,...accepted]);setStatus('idle');setError('');
 };
 const removeFile=(index:number)=>{resetOutput();setFiles(current=>current.filter((_,i)=>i!==index));};
 const moveFile=(index:number,direction:-1|1)=>{
  const target=index+direction;
  if(target<0||target>=files.length)return;
  resetOutput();
  setFiles(current=>{
   const next=[...current];
   [next[index],next[target]]=[next[target],next[index]];
   return next;
  });
 };
 const processFiles=async()=>{
  if(!files.length){setError('Add at least one file to get started.');setStatus('error');return;}
  resetOutput();setStatus('processing');setError('');
  const createdObjectUrls: string[] = [];
  const controller=new AbortController();processingControllerRef.current=controller;
  const deadline=createProcessingDeadline();
  const checkActive=()=>assertProcessingActive(controller.signal,deadline);
  try{
   checkActive();
   const validationError=validateFilesForTool(activeTool,files);
   if(validationError)throw new Error(validationError);
   const signatureError = await validateFileSignatures(files);
   checkActive();
   if (signatureError) throw new Error(signatureError);
   if(activeTool==='pdf-text'){
    if(files.length!==1)throw new Error('PDF to Text accepts one PDF at a time.');
    const { extractPdfText } = await import('./utils/pdfToText');
    const result=await extractPdfText(files[0],textRange.trim()||null,controller.signal,checkActive);
    checkActive();
    const url=URL.createObjectURL(result);
    createdObjectUrls.push(url);
    setOutputUrl(url);setOutputName('paperkit-text.txt');setStatus('done');return;
   }
   if(activeTool==='compress'){
    if(files.length!==1)throw new Error('Compress one PDF at a time. Remove extra files.');
    const { compressPdf } = await import('./utils/compressPdf');
    checkActive();
    const result=await compressPdf(files[0],compressionPreset,controller.signal,checkActive);
    checkActive();
    const url=URL.createObjectURL(new Blob([result.bytes as BlobPart],{type:'application/pdf'}));
    createdObjectUrls.push(url);
    checkActive();
    setOutputUrl(url);
    setOutputName(result.usedOriginal?'paperkit-original.pdf':'paperkit-compressed.pdf');
    setCompressionSummary({
     originalBytes:result.originalBytes,outputBytes:result.outputBytes,
     savedBytes:result.savedBytes,savingsPercent:result.savingsPercent,
     usedOriginal:result.usedOriginal,
    });
    setStatus('done');return;
   }
   if(activeTool==='pdf-images'){
    if(files.length!==1)throw new Error('PDF to Images accepts one PDF at a time. Remove extra files.');
    const { renderPdfAsImages } = await import('./utils/pdfToImages');
    checkActive();
    const results=await renderPdfAsImages(files[0],{
     format:imageFormat,dpi:imageDpi,pages:imageSelection,range:imageRange
    },controller.signal,checkActive);
    checkActive();
    const mime=imageFormat==='png'?'image/png':'image/jpeg';
    if(results.length===1){
     const file=results[0];
     const url=URL.createObjectURL(new Blob([file.bytes as BlobPart],{type:mime}));
     createdObjectUrls.push(url);
     checkActive();
     setOutputUrl(url);setOutputName(file.name);setStatus('done');
     return;
    }
    const archive=createImageZip(results);
    checkActive();
    const zip=URL.createObjectURL(new Blob([archive as BlobPart],{type:'application/zip'}));
    createdObjectUrls.push(zip);
    const outputLinks:{url:string;name:string}[]=[];
    for(const result of results){
     checkActive();
     const url=URL.createObjectURL(new Blob([result.bytes as BlobPart],{type:mime}));
     createdObjectUrls.push(url);
     outputLinks.push({url,name:result.name});
    }
    checkActive();
    setZipUrl(zip);
    setZipName(files[0].name.replace(/\.pdf$/i,'').replace(/[^a-z0-9-_]+/gi,'-')+'-images.zip');
    setSplitOutputs(outputLinks);setStatus('done');return;
   }
   const { PDFDocument, degrees } = await import('pdf-lib');
   let outputBytes:Uint8Array;let name='paperkit-output.pdf';
   if(activeTool==='overlay'){
    if(files.length!==1)throw new Error('Choose one PDF to label.');
    const { addPageOverlay }=await import('./utils/pageOverlay');
    const pdf=await PDFDocument.load(await files[0].arrayBuffer());
    await addPageOverlay(pdf,overlay,checkActive);
    outputBytes=await pdf.save();name='paperkit-labelled.pdf';
   }else if(activeTool==='resize'){
    if(files.length!==1)throw new Error('Choose one PDF to resize.');
    const { resizePages }=await import('./utils/resizePages');
    const pdf=await PDFDocument.load(await files[0].arrayBuffer());
    const [width,height]=size==='custom'?[Number(customWidth),Number(customHeight)]:paperSizes[size];
    resizePages(pdf,width,height,resizeRange,checkActive);
    outputBytes=await pdf.save();name='paperkit-resized.pdf';
   }else if(activeTool==='crop'){
    if(files.length!==1)throw new Error('Choose one PDF to crop.');
    const pdf=await PDFDocument.load(await files[0].arrayBuffer());
    cropPages(pdf,margins,cropRange,checkActive);
    outputBytes=await pdf.save();name='paperkit-cropped.pdf';
   }else if(activeTool==='split'){
    const pdfFiles=files.filter(file=>file.type==='application/pdf'||/\.pdf$/i.test(file.name));
    if(pdfFiles.length!==1)throw new Error('Split one PDF at a time.');
    const source=await PDFDocument.load(await pdfFiles[0].arrayBuffer());checkActive();
    const pageLimitError=validatePageCount(source.getPageCount());if(pageLimitError)throw new Error(pageLimitError);
    const count=source.getPageCount();
    if(splitMode==='every'&&count<2)throw new Error('This PDF needs at least two pages to split every page.');
    if(splitMode==='every'&&count>MAX_SPLIT_OUTPUTS){
     throw new Error('Splitting every page supports up to '+MAX_SPLIT_OUTPUTS+' outputs. Choose custom ranges for a larger PDF.');
    }
    const groups=splitMode==='every'
     ?Array.from({length:count},(_,index)=>({start:index+1,end:index+1,indices:[index]}))
     :parseSplitRanges(splitRangeInput,count);
    const baseName=pdfFiles[0].name.replace(/\.pdf$/i,'').replace(/[^a-z0-9-_]+/gi,'-')||'paperkit';
    const generated:{name:string;bytes:Uint8Array}[]=[];
    let totalOutputBytes=0;
    for(const group of groups){
     checkActive();
     const part=await PDFDocument.create();
     const pages=await part.copyPages(source,group.indices);checkActive();
     pages.forEach(page=>part.addPage(page));
     const bytes=await part.save();checkActive();
     totalOutputBytes+=bytes.byteLength;
     const outputLimitError=validateOutputSize(totalOutputBytes);
     if(outputLimitError)throw new Error(outputLimitError);
     const suffix=splitMode==='every'
      ?'page-'+group.start
      :'pages-'+group.start+(group.start===group.end?'':'-'+group.end);
     generated.push({name:baseName+'-'+suffix+'.pdf',bytes});
    }
    checkActive();
    const zipBytes=createPdfZip(generated);checkActive();
    const archiveName=baseName+'-split.zip';
    const archiveUrl=URL.createObjectURL(new Blob([zipBytes as BlobPart],{type:'application/zip'}));
    createdObjectUrls.push(archiveUrl);
    const outputs:{url:string;name:string}[]=[];
    for(const result of generated){
     checkActive();
     const url=URL.createObjectURL(new Blob([result.bytes as BlobPart],{type:'application/pdf'}));
     createdObjectUrls.push(url);
     outputs.push({url,name:result.name});
    }
    checkActive();
    setZipUrl(archiveUrl);setZipName(archiveName);
    setSplitOutputs(outputs);setOutputUrl('');setStatus('done');return;
   }else if(activeTool==='images'){
    if(files.length>RESOURCE_LIMITS.maxPages)throw new Error('Images to PDF supports up to 500 images per session.');
    const pdf=await PDFDocument.create();
    for(const file of files){
     checkActive();
     const bytes=await file.arrayBuffer();checkActive();
     if(!/\.(png|jpe?g)$/i.test(file.name))throw new Error('Images to PDF currently supports PNG and JPG/JPEG only.');
     const image=file.type==='image/png'||/\.png$/i.test(file.name)?await pdf.embedPng(bytes):await pdf.embedJpg(bytes);
     const page=pdf.addPage([image.width,image.height]);page.drawImage(image,{x:0,y:0,width:image.width,height:image.height});
    }
    outputBytes=await pdf.save();checkActive();name='paperkit-images.pdf';
   }else{
    const pdfFiles=files.filter(file=>file.type==='application/pdf'||/\.pdf$/i.test(file.name));
    if(!pdfFiles.length&&activeTool!=='merge')throw new Error('This tool needs at least one PDF file.');
    if(activeTool==='merge'){
     outputBytes=await mergeFilesInOrder(files,PDFDocument,checkActive);
     name='paperkit-merged.pdf';
    }else if(activeTool==='mix'){
     outputBytes=await mixPdfs(files,reverseSecond,checkActive);name='paperkit-mixed.pdf';
    }else if(activeTool==='rotate'){
     if(pdfFiles.length!==1)throw new Error('Rotate one PDF at a time for now.');
     const pdf=await PDFDocument.load(await pdfFiles[0].arrayBuffer());checkActive();const pageLimitError=validatePageCount(pdf.getPageCount());if(pageLimitError)throw new Error(pageLimitError);const turn=Number(rotation);
     const selected=rotationScope==='all'?pdf.getPageIndices():parsePageRange(rotationRange,pdf.getPageCount());
     if(!selected.length)throw new Error('Select at least one page to rotate.');
     selected.forEach(index=>{const page=pdf.getPage(index);page.setRotation(degrees((page.getRotation().angle+turn)%360));});
     outputBytes=await pdf.save();checkActive();name='paperkit-rotated.pdf';
    }else if(activeTool==='reorder'){
     if(pdfFiles.length!==1)throw new Error('Reorder pages in one PDF at a time for now.');
     const source=await PDFDocument.load(await pdfFiles[0].arrayBuffer());checkActive();
     const pageLimitError=validatePageCount(source.getPageCount());if(pageLimitError)throw new Error(pageLimitError);
     const count=source.getPageCount();
     const indices=pageOrder.length===count&&new Set(pageOrder).size===count&&pageOrder.every(index=>Number.isInteger(index)&&index>=0&&index<count)?pageOrder:Array.from({length:count},(_,index)=>index);
     const reordered=await PDFDocument.create();
     const pages=await reordered.copyPages(source,indices);pages.forEach(page=>reordered.addPage(page));
     outputBytes=await reordered.save();checkActive();name='paperkit-reordered.pdf';
    }else{
     if(pdfFiles.length!==1)throw new Error(activeTool==='delete'?'Delete pages from one PDF at a time for now.':'Extract pages from one PDF at a time for now.');
     const source=await PDFDocument.load(await pdfFiles[0].arrayBuffer());checkActive();const pageLimitError=validatePageCount(source.getPageCount());if(pageLimitError)throw new Error(pageLimitError);const indices=parsePageRange(pageRange,source.getPageCount());
     if(!indices.length)throw new Error('Enter valid page numbers or ranges, e.g. 1-3, 5.');
     if(activeTool==='delete'){
      if(indices.length>=source.getPageCount())throw new Error('Keep at least one page in the PDF. Choose fewer pages to delete.');
      [...indices].sort((a,b)=>b-a).forEach(index=>source.removePage(index));
      outputBytes=await source.save();checkActive();name='paperkit-pages-removed.pdf';
     }else{
      const extracted=await PDFDocument.create();const pages=await extracted.copyPages(source,indices);pages.forEach(page=>extracted.addPage(page));
      outputBytes=await extracted.save();checkActive();name='paperkit-pages.pdf';
     }
    }
   }
   checkActive();const outputLimitError=validateOutputSize(outputBytes.byteLength);if(outputLimitError)throw new Error(outputLimitError);
   const outputObjectUrl=URL.createObjectURL(new Blob([outputBytes as BlobPart],{type:'application/pdf'}));createdObjectUrls.push(outputObjectUrl);setOutputUrl(outputObjectUrl);setOutputName(name);setStatus('done');
  }catch(e){revokeObjectUrls(createdObjectUrls);if(processingControllerRef.current!==controller)return;setError(e instanceof DOMException&&e.name==='AbortError'?'Processing was cancelled.':e instanceof Error?e.message:'We could not process that file. Try another PDF.');setStatus('error');
  }finally{if(processingControllerRef.current===controller)processingControllerRef.current=null;}
 };
 const cancelProcessing=()=>{processingControllerRef.current?.abort();};
 const clearSession=()=>{processingControllerRef.current?.abort();processingControllerRef.current=null;setFiles([]);setReverseSecond(false);setOutputUrl('');setZipUrl('');setSplitOutputs([]);setCompressionSummary(null);setOutputName('paperkit-output.pdf');setError('');setStatus('idle');setPageRange('1');setTextRange('');setOverlay({kind:'watermark',text:'DRAFT',range:'',size:36,opacity:0.25,angle:0,start:1,x:50,y:50});setCropRange('');setResizeRange('');setSize('A4');setCustomWidth('210');setCustomHeight('297');setMargins(initialMargins);if(inputRef.current)inputRef.current.value='';};
 const terms=toolQuery.trim().toLowerCase().split(/\s+/).filter(Boolean);
 const visibleTools=tools.filter(tool=>(toolCategory==='All categories'||toolGroups.find(group=>group.label===toolCategory)?.keys.includes(tool.key))&&terms.every(term=>(tool.label+' '+tool.description).toLowerCase().includes(term)));
 const activeToolInfo=tools.find(tool=>tool.key===activeTool)!;const ActiveIcon=activeToolInfo.icon;
 return <div className="app-shell">
  <a className="skip-link" href="#tools">Skip to tools</a>
  <header className="topbar">
   <a className="brand" href="#" aria-label="PaperKit home" onClick={event=>{event.preventDefault();clearSession();}}><img className="brand-logo" src={import.meta.env.BASE_URL+'paperkit-mark.svg'} width="36" height="36" alt=""/><span>paperkit</span></a>
   <nav id="main-navigation" onKeyDown={event=>{if(event.key==='Escape'){setMobileMenuOpen(false);document.getElementById('navigation-toggle')?.focus();}}} className={mobileMenuOpen?'main-nav is-open':'main-nav'} aria-label="Main navigation"><a href="#tools" onClick={()=>setMobileMenuOpen(false)}>All tools <ChevronDown size={14}/></a><a href="#how-it-works" onClick={()=>setMobileMenuOpen(false)}>How it works</a><a href="https://github.com/aniket-r2Dev2/paperkit" target="_blank" rel="noreferrer">Open source <ArrowRight size={14}/></a></nav>
   <div className="topbar-right"><span className="privacy-chip"><LockKeyhole size={13}/> No account needed</span><button className="icon-button menu-toggle" id="navigation-toggle" aria-label="Toggle navigation" aria-expanded={mobileMenuOpen} aria-controls="main-navigation" onClick={()=>setMobileMenuOpen(open=>!open)}><Menu size={19}/></button></div>
  </header>
  <main>
   <section className="hero"><div className="hero-eyebrow"><span className="eyebrow-dot"/> A simpler way to work with PDFs</div><h1>Your PDF tasks,<br/><span>without the clutter.</span></h1><p>Useful tools for your documents. No account, no file library.<br className="desktop-break"/> Just upload, get it done, and download.</p><button className="primary-button hero-cta" onClick={()=>inputRef.current?.click()}><UploadCloud size={18}/> Choose a PDF <ArrowRight size={16}/></button><div className="hero-note"><ShieldCheck size={15}/> Your files stay in your browser. No sign-up or uploads to our servers.</div></section>
   <section className="workspace" aria-label="PDF workspace">
    <div className="workspace-header"><div><p className="section-kicker">YOUR WORKSPACE</p><h2>What would you like to do?</h2><p className="workspace-subtitle">Choose a tool, add your files, and download the result.</p></div><div className="privacy-note"><LockKeyhole size={16}/><span>Private by default</span></div></div>
    <section id="tools" tabIndex={-1} aria-label="Tool catalogue" className="tool-catalogue">
     <div className="catalogue-filters">
      <label htmlFor="tool-search">Search tools<input ref={searchRef} id="tool-search" type="search" value={toolQuery} placeholder="Try watermark, password or images" onChange={e=>setToolQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Escape')setToolQuery('');}}/></label>
      <label htmlFor="tool-category"><span id="tool-category-label">Category</span><span className="category-select"><select aria-labelledby="tool-category-label" id="tool-category" value={toolCategory} onChange={e=>setToolCategory(e.target.value)}><option>All categories</option>{toolGroups.map(group=><option key={group.label}>{group.label}</option>)}</select><ChevronDown size={18} aria-hidden="true" focusable="false"/></span></label>
      {(toolQuery||toolCategory!=='All categories')&&<button className="text-button" onClick={()=>{setToolQuery('');setToolCategory('All categories');searchRef.current?.focus();}}>Reset filters</button>}
     </div>
     <p className="catalogue-summary" aria-live="polite" aria-atomic="true">{visibleTools.length} of {tools.length} tools shown</p>
     {visibleTools.length===0&&<p>No tools match your search. Try a different term or reset filters.</p>}
     {toolGroups.map(group=>{const groupTools=visibleTools.filter(tool=>group.keys.includes(tool.key));return groupTools.length>0&&<section key={group.label} aria-label={group.label}><h3 className="catalogue-heading">{group.label}</h3><div className="tool-grid">{groupTools.map(tool=>{const Icon=tool.icon;return <button aria-pressed={activeTool===tool.key} key={tool.key} className={activeTool===tool.key?'tool-card selected':'tool-card'} onClick={()=>{setActiveTool(tool.key);resetOutput();setError('');document.getElementById('upload-panel')?.focus();}}><span className="tool-icon"><Icon size={18}/></span><span className="tool-copy"><span className="tool-title">{tool.label}{tool.tag&&<span className="tool-tag">{tool.tag}</span>}</span><span className="tool-description">{tool.description}</span></span><ArrowRight className="tool-arrow" size={16}/></button>;})}</div></section>;})}
    </section>
    <div className="work-panel" id="upload-panel" tabIndex={-1} aria-label="PDF workspace">
     <div className="work-panel-heading"><div className="active-tool-icon"><ActiveIcon size={19}/></div><div><h3>{activeToolInfo.label}</h3><p>{activeToolInfo.description}</p></div><a className="text-button workspace-link" href="#tools">Change tool</a></div>
     <div className="processing-notice" aria-label="Processing and file limits">
      <p><strong>{activeToolInfo.label}: processed in your browser.</strong> No account or document upload required. <a href="#privacy">Privacy and cleanup</a></p>
      <p>Up to {RESOURCE_LIMITS.maxPages} pages per PDF{(activeTool==='merge'||activeTool==='mix')?' and '+RESOURCE_LIMITS.maxPages+' combined pages':''}. Output limit: {RESOURCE_LIMITS.maxOutputBytes/1024/1024} MB. Some tools have lower limits shown in their settings.</p>
     </div>
     <div className={dragging?'dropzone is-dragging':'dropzone'} role="button" tabIndex={0} onClick={()=>inputRef.current?.click()} onKeyDown={event=>{if(event.key==='Enter'||event.key===' '){event.preventDefault();inputRef.current?.click();}}} onDragOver={event=>{event.preventDefault();setDragging(true);}} onDragLeave={()=>setDragging(false)} onDrop={event=>{event.preventDefault();setDragging(false);addFiles(event.dataTransfer.files);}}>
      <div className="upload-icon"><FileUp size={24}/></div><p className="drop-title">Drop your files here, or <span>browse</span></p><p className="drop-subtitle">PDF, PNG or JPG/JPEG · {RESOURCE_LIMITS.maxFileBytes/1024/1024} MB per file · {RESOURCE_LIMITS.maxTotalInputBytes/1024/1024} MB total · {RESOURCE_LIMITS.maxFiles} files max</p><input ref={inputRef} hidden type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg" multiple onChange={event=>{if(event.target.files)addFiles(event.target.files);event.target.value='';}}/>
     </div>
     {files.length > 0 && (
      <div className="file-list">
       <div className="file-list-heading"><span>{files.length} file{files.length === 1 ? '' : 's'} added</span><button className="text-button" onClick={clearSession}>Clear all</button></div>
       {activeTool==='merge'&&<p className="inline-help">Files merge from top to bottom. Use the arrows to change their order; each image becomes one PDF page.</p>}
       {files.map((file, index) => (
        <div className="file-row" key={file.name + file.size + index}>
         <div className="file-type-icon">{/\.(png|jpe?g)$/i.test(file.name)?<FileImage size={18}/>:<FileText size={18}/>}</div>
         <div className="file-meta"><strong>{file.name}</strong><span>{formatBytes(file.size)}</span></div>
         {(activeTool==='merge'||activeTool==='mix')&&<><button className="icon-button" aria-label={'Move file '+(index+1)+' up: '+file.name} disabled={index===0} onClick={()=>moveFile(index,-1)}><ArrowUp size={17}/></button><button className="icon-button" aria-label={'Move file '+(index+1)+' down: '+file.name} disabled={index===files.length-1} onClick={()=>moveFile(index,1)}><ArrowDown size={17}/></button></>}
         <button className="icon-button remove-file" aria-label={'Remove ' + file.name} onClick={() => removeFile(index)}><X size={17}/></button>
        </div>
       ))}
      </div>
     )}
     {activeTool !== 'mix' && activeTool !== 'comments' && activeTool !== 'links' && activeTool !== 'editor' && activeTool !== 'protect' && activeTool !== 'unlock' && activeTool !== 'resize' && activeTool !== 'crop' && activeTool !== 'images' && files.some(file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) && (
      activeTool==='reorder' ? <PageReorder file={files.find(file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name))!} order={pageOrder} onOrderChange={onPageOrderChange}/> : <PdfPreview file={files.find(file => file.type === 'application/pdf' || /\.pdf$/i.test(file.name))!} range={activeTool==='rotate'?rotationRange:pageRange} onSelectionChange={['rotate','delete','extract'].includes(activeTool)?(range)=>{resetOutput();if(activeTool==='rotate'){setRotationScope('selected');setRotationRange(range);}else setPageRange(range);}:undefined} />
     )}
     {activeTool==='mix'&&<section aria-label="Alternate PDF settings"><p>Choose exactly two PDFs. Pages alternate in file order: A1, B1, A2, B2. Remaining pages from the longer PDF are appended. Use the file arrows to choose which PDF comes first.</p><label><input type="checkbox" checked={reverseSecond} onChange={e=>{resetOutput();setReverseSecond(e.target.checked);}}/> Reverse second PDF</label><p className="inline-help">For back pages scanned in reverse order, this uses A1, B-last, A2, B-last-minus-1. Up to 500 combined pages, 50 MB per file. Page sizes, crops, rotations and selectable text are preserved. PDFs with annotations, links or form fields are unsupported. Document bookmarks, metadata, accessibility tags and digital signatures are not retained. Processing stays on this device.</p>{outputUrl&&<><p>First page of the mixed result:</p><CropPreview file={outputUrl} range=""/></>}</section>}
     {activeTool==='split'&&<div className="option-row"><label htmlFor="split-mode">Split mode</label><select id="split-mode" value={splitMode} onChange={event=>{setSplitMode(event.target.value as 'every'|'ranges');resetOutput();}}><option value="every">Every page into its own PDF</option><option value="ranges">Custom page ranges</option></select><span className="field-help">Up to {MAX_SPLIT_OUTPUTS} output PDFs per operation.</span></div>}
     {activeTool==='split'&&splitMode==='ranges'&&<div className="option-row"><label htmlFor="split-ranges">Page ranges</label><input id="split-ranges" value={splitRangeInput} onChange={event=>{setSplitRangeInput(event.target.value);resetOutput();}} placeholder="e.g. 1-3, 5, 8-10"/><span className="field-help">Each comma-separated range creates its own PDF. Ranges must not overlap.</span></div>}
     {activeTool==='compress'&&<div className="option-row"><label htmlFor="compression-preset">Compression preset</label><select id="compression-preset" value={compressionPreset} onChange={event=>{resetOutput();setCompressionPreset(event.target.value as CompressionPreset);}}><option value="lossless">Preserve quality — structural rewrite</option><option value="balanced">Balanced — 144 DPI, JPEG 76%</option><option value="small">Small file — 96 DPI, JPEG 55%</option></select><span className="field-help">{COMPRESSION_PRESETS[compressionPreset].explanation}</span></div>}
     {activeTool==='compress'&&compressionPreset!=='lossless'&&<p className="inline-help" role="note"><FileWarning size={15}/> This preset flattens pages into images. Searchable/selectable text, links, forms, accessibility metadata and digital signatures will not survive if a smaller rasterized copy is produced. Use Preserve quality for important editable documents.</p>}
     {activeTool==='pdf-images'&&<div className="option-row"><label htmlFor="image-format">Image format</label><select id="image-format" value={imageFormat} onChange={event=>{resetOutput();setImageFormat(event.target.value as ImageFormat);}}><option value="png">PNG — lossless</option><option value="jpeg">JPEG — smaller files</option></select></div>}
     {activeTool==='pdf-images'&&<div className="option-row"><label htmlFor="image-dpi">Resolution</label><select id="image-dpi" value={imageDpi} onChange={event=>{resetOutput();setImageDpi(Number(event.target.value) as Resolution);}}><option value="72">72 DPI — small</option><option value="150">150 DPI — standard</option><option value="200">200 DPI — sharp</option><option value="300">300 DPI — high resolution</option></select></div>}
     {activeTool==='pdf-images'&&<div className="option-row"><label htmlFor="image-pages">Pages to export</label><select id="image-pages" value={imageSelection} onChange={event=>{resetOutput();setImageSelection(event.target.value as 'all'|'selected');}}><option value="all">All pages (up to 100)</option><option value="selected">Selected pages</option></select></div>}
     {activeTool==='pdf-images'&&imageSelection==='selected'&&<div className="option-row"><label htmlFor="image-page-range">Page numbers or ranges</label><input id="image-page-range" value={imageRange} onChange={event=>{resetOutput();setImageRange(event.target.value);}} placeholder="e.g. 1-3, 5, 8"/><span className="field-help">Up to 100 pages, without duplicate outputs.</span></div>}
     {activeTool==='pdf-images'&&<p className="inline-help">Export up to 100 pages as individual images or a ZIP. Each page is limited to 16 megapixels; lower the DPI for large pages. Files stay on this device.</p>}
     {activeTool==='overlay'&&<section aria-label="Page labels">
      <div className="option-row"><label htmlFor="overlay-kind">Label type</label><select id="overlay-kind" value={overlay.kind} onChange={event=>{
       resetOutput();const kind=event.target.value as OverlayOptions['kind'];
       setOverlay(current=>({...current,kind,text:kind==='numbers'?'Page {number}':kind==='watermark'?'DRAFT':'{page} / {pages}',size:kind==='watermark'?36:12,opacity:kind==='watermark'?0.25:1,angle:0,x:50,y:kind==='header'?5:kind==='watermark'?50:95}));
      }}><option value="watermark">Text watermark</option><option value="numbers">Page numbers</option><option value="header">Header</option><option value="footer">Footer</option></select></div>
      <div className="option-row"><label htmlFor="overlay-text">Label text</label><input id="overlay-text" maxLength={200} value={overlay.text} onChange={e=>{resetOutput();setOverlay(current=>({...current,text:e.target.value}));}}/></div>
      <p className="inline-help">Use {'{page}'} for the source page, {'{pages}'} for total pages, {'{number}'} for sequential numbering of selected pages, or {'{date}'} for today’s UTC date. Text supports Western European characters.</p>
      <div className="option-row"><label htmlFor="overlay-range">Pages to label</label><input id="overlay-range" placeholder="All pages" value={overlay.range} onChange={e=>{resetOutput();setOverlay(current=>({...current,range:e.target.value}));}}/></div>
      {([['size','Font size',6,144,1],['opacity','Opacity',0.05,1,0.05],['angle','Rotation (degrees)',-180,180,1],['start','Starting number',0,100000,1],['x','Horizontal position (%)',0,100,1],['y','Vertical position (%)',0,100,1]] as const).map(([key,label,min,max,step])=><div className="option-row" key={key}><label htmlFor={'overlay-'+key}>{label}</label><input id={'overlay-'+key} type="number" min={min} max={max} step={step} value={overlay[key]} onChange={e=>{resetOutput();setOverlay(current=>({...current,[key]:Number(e.target.value)}));}}/></div>)}
      {outputUrl&&<CropPreview file={outputUrl} range={overlay.range}/>}
     </section>}
     {activeTool==='resize'&&<section aria-label="Resize settings">
      <div className="option-row"><label htmlFor="sheet-size">Sheet size</label><select id="sheet-size" value={size} onChange={e=>{resetOutput();setSize(e.target.value as typeof size);}}>
       {Object.entries(paperSizes).map(([name,[w,h]])=><option key={name} value={name}>{name} ({w} × {h} mm)</option>)}<option value="custom">Custom dimensions</option>
      </select></div>
      {size==='custom'&&<div className="option-row"><label htmlFor="sheet-width">Width (mm)</label><input id="sheet-width" type="number" min="1" max="5080" step="any" value={customWidth} onChange={e=>{resetOutput();setCustomWidth(e.target.value);}}/><label htmlFor="sheet-height">Height (mm)</label><input id="sheet-height" type="number" min="1" max="5080" step="any" value={customHeight} onChange={e=>{resetOutput();setCustomHeight(e.target.value);}}/></div>}
      <div className="option-row"><label htmlFor="resize-pages">Pages to resize</label><input id="resize-pages" value={resizeRange} placeholder="All pages" onChange={e=>{resetOutput();setResizeRange(e.target.value);}}/></div>
      <p className="inline-help">Leave the range blank for all pages, or enter a range such as 2-4. Visible content is centered and scaled proportionally. Selected pages with links, forms or annotations are unsupported.</p>
      {outputUrl&&<CropPreview file={outputUrl} range={resizeRange}/>}
     </section>}
     {activeTool==='crop'&&<section aria-label="Crop settings">
      <div className="option-row"><label htmlFor="crop-range">Pages to crop</label><input id="crop-range" placeholder="All pages" value={cropRange} onChange={event=>{resetOutput();setCropRange(event.target.value);}}/><span className="field-help">Leave blank for all pages or enter a range such as 2-4, 7.</span></div>
      {edges.map(edge=>{
       const update=(value:string)=>{resetOutput();setMargins(current=>({...current,[edge]:Number(value)}));};
       return <div className="option-row" key={edge}><label htmlFor={'crop-'+edge}>{edge} margin (%)</label><input id={'crop-'+edge} type="number" min="0" max="99" step="any" value={margins[edge]} onChange={event=>update(event.target.value)}/><input aria-label={'Adjust '+edge+' margin'} type="range" min="0" max="99" value={margins[edge]} onChange={event=>update(event.target.value)}/></div>;
      })}
      <p className="inline-help">Cropping hides content outside the visible area. Use a redaction tool to permanently remove sensitive information.</p>
      {files.length===1&&<CropPreview file={files[0]} range={cropRange} margins={margins}/>}
     </section>}
     {activeTool==='pdf-text'&&<div className="option-row"><label htmlFor="text-pages">Pages to export</label><input id="text-pages" value={textRange} placeholder="All pages" onChange={event=>{resetOutput();setTextRange(event.target.value);}}/><span className="field-help">Leave blank for all pages or enter a range such as 2-3, 5. Image-only scans require OCR.</span></div>}
     {activeTool==='rotate'&&<div className="option-row"><label htmlFor="rotation-scope">Pages to rotate</label><select id="rotation-scope" value={rotationScope} onChange={event=>{resetOutput();setRotationScope(event.target.value as 'all'|'selected');}}><option value="all">All pages</option><option value="selected">Selected pages</option></select>{rotationScope==='selected'&&<><label htmlFor="rotation-range">Rotation page range</label><input id="rotation-range" value={rotationRange} onChange={event=>{resetOutput();setRotationRange(event.target.value);}} placeholder="e.g. 1-3, 8"/></>}<label htmlFor="rotation">Rotate pages by</label><select id="rotation" value={rotation} onChange={event=>{resetOutput();setRotation(event.target.value);}}><option value="90">90° clockwise</option><option value="180">180°</option><option value="270">270° clockwise</option></select></div>}
     {(activeTool==='extract'||activeTool==='delete')&&<div className="option-row"><label htmlFor="page-range">{activeTool==='delete'?'Pages to delete':'Pages to extract'}</label><input id="page-range" value={pageRange} onChange={event=>{resetOutput();setPageRange(event.target.value);}} placeholder="e.g. 1-3, 5, 8"/><span className="field-help">Page numbers start at 1.</span></div>}
     {activeTool==='images'&&<p className="inline-help"><FileImage size={15}/> Each image becomes one page; currently PNG and JPG/JPEG.</p>}
     {error&&<div className="alert alert-error" role="alert"><FileWarning size={17}/><span>{error}</span></div>}
     {status==='done'&&(outputUrl||splitOutputs.length>0)&&<div className="alert alert-success" role="status"><Check size={18}/><span>{activeTool==='pdf-images'?`${splitOutputs.length||1} image${(splitOutputs.length||1)===1?' is':'s are'} ready to download.`:splitOutputs.length>0?`Split complete: ${splitOutputs.length} PDFs are ready to download.`:activeTool==='pdf-text'?'Your text file is ready to download.':'Your PDF is ready to download.'}</span></div>}
     {activeTool==='compress'&&compressionSummary&&status==='done'&&<p className="inline-help" data-testid="compression-summary">Original: {formatBytes(compressionSummary.originalBytes)} · Result: {formatBytes(compressionSummary.outputBytes)} · Reduced by {compressionSummary.savingsPercent.toFixed(1)}% ({formatBytes(compressionSummary.savedBytes)} saved). {compressionSummary.usedOriginal?'This PDF could not be reduced with the selected preset; the original file was retained.':compressionPreset==='lossless'?'PDF structure was rewritten without rasterizing pages.':'Compressed pages have been flattened to JPEG images; text and form interactivity are not preserved.'}</p>}
     {activeTool==='sign'&&(files.length===1?<SignPdf key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF to sign.</p>)}
     {(activeTool==='protect'||activeTool==='unlock')&&(files.length===1?<PdfSecurity key={activeTool+files[0].name+files[0].size+files[0].lastModified} file={files[0]} mode={activeTool}/>:<p>Choose one PDF to {activeTool}.</p>)}
     {activeTool==='comments'&&(files.length===1?<PdfComments key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF to edit its comments.</p>)}
     {activeTool==='links'&&(files.length===1?<PdfLinks key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF to edit its links.</p>)}
     {activeTool==='editor'&&(files.length===1?<PdfEditor key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF to edit text or add overlays.</p>)}
     {activeTool==='bookmarks'&&(files.length===1?<PdfBookmarks key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF to add bookmarks.</p>)}
     {activeTool==='metadata'&&(files.length===1?<PdfMetadata key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF to edit its properties.</p>)}
     {activeTool==='forms'&&(files.length===1?<FillForm key={files[0].name+files[0].size+files[0].lastModified} file={files[0]}/>:<p>Choose one PDF with existing form fields.</p>)}
     {activeTool!=='comments'&&activeTool!=='links'&&activeTool!=='editor'&&activeTool!=='protect'&&activeTool!=='unlock'&&activeTool!=='forms'&&activeTool!=='sign'&&activeTool!=='metadata'&&activeTool!=='bookmarks'&&<div className="work-actions"><p className="local-badge"><ShieldCheck size={15}/> Processing stays on this device</p>{status==='done'&&(outputUrl||splitOutputs.length>0)?(splitOutputs.length>0?<div className="split-downloads">{zipUrl&&<a className="primary-button process-button" href={zipUrl} download={zipName}><ArrowDownToLine size={18}/> Download all as ZIP</a>}{splitOutputs.map(output=><a key={output.name} className="primary-button process-button" href={output.url} download={output.name}><ArrowDownToLine size={18}/> {output.name}</a>)}</div>:<a className="primary-button process-button" href={outputUrl} download={outputName}><ArrowDownToLine size={18}/> {activeTool==='pdf-images'?'Download image':activeTool==='pdf-text'?'Download text':'Download PDF'}</a>):<button className="primary-button process-button" onClick={processFiles} disabled={status==='processing'||files.length===0}>{status==='processing'?<span className="spinner"/>:<Sparkles size={17}/>} {status==='processing'?'Working…':'Process PDF'} <ArrowRight size={16}/></button>}{status==='processing'&&<button className="text-button" onClick={cancelProcessing}>Cancel processing</button>}</div>}
     {status==='done'&&<button className="start-over" onClick={clearSession}>Done? Clear this session <Trash2 size={14}/></button>}
    </div>
   </section>
   <section className="how-section" id="how-it-works"><div className="how-heading"><p className="section-kicker">STRAIGHTFORWARD BY DESIGN</p><h2>Three steps. That’s it.</h2><p>No account, no saved files, no noise.</p></div><div className="steps-grid"><div className="step"><span className="step-number">01</span><div className="step-icon"><UploadCloud size={20}/></div><h3>Upload</h3><p>Choose a PDF or drop it into the workspace. Supported tools process files in this browser.</p></div><div className="step"><span className="step-number">02</span><div className="step-icon"><Sparkles size={20}/></div><h3>Get it done</h3><p>Pick a tool and set the options. We keep the workflow focused on the task.</p></div><div className="step"><span className="step-number">03</span><div className="step-icon"><ArrowDownToLine size={20}/></div><h3>Download</h3><p>Save your result, then clear the session. PaperKit has no document library.</p></div></div></section>
   <section className="privacy-section" id="privacy" tabIndex={-1} aria-labelledby="privacy-heading">
    <p className="section-kicker">YOUR DOCUMENTS</p><h2 id="privacy-heading">Privacy and cleanup</h2>
    <p>All current tools process documents in this browser. PaperKit does not send document contents, filenames, extracted text or passwords to a document server, and has no accounts or document history.</p>
    <details><summary>What stays on this device?</summary><p>Selected files, previews and results are held for the current page session. PaperKit does not save them in browser storage. Downloaded files remain wherever you save them; clearing the session does not delete your originals or downloads.</p></details>
    <details><summary>How do I clear my session?</summary><p>Use Clear all in the file list, or close this tab. Clearing removes the selected files and results from the workspace and releases generated download links. Replacing a result also releases its old link. Browser memory reclamation is managed by your browser; this is not a secure memory erasure guarantee.</p></details>
    <details><summary>What network requests and limits apply?</summary><p>Your browser still downloads the website and its processing engines. The hosting provider may receive ordinary request metadata such as your IP address. PaperKit has no document-content analytics. Processing has a {RESOURCE_LIMITS.processingTimeoutMs/1000}-second deadline; most cancellation checks happen between processing steps, so a busy operation may take time to stop. Large or complex files can still exceed your device’s memory.</p></details>
    <a href="https://github.com/aniket-r2Dev2/paperkit/blob/main/docs/SECURITY_AND_PRIVACY.md" target="_blank" rel="noreferrer">Security and retention details <ArrowRight size={15}/></a>
   </section>
   <section className="promise-strip"><div className="promise-icon"><ShieldCheck size={21}/></div><div><h3>Your files are yours.</h3><p>This prototype processes files locally in your browser. It does not upload documents to a PaperKit server or save them to an account.</p></div><a href="https://github.com/aniket-r2Dev2/paperkit" target="_blank" rel="noreferrer">Review the code <ArrowRight size={15}/></a></section>
  </main>
  <footer className="footer"><a className="brand footer-brand" href="#"><img className="brand-logo" src={import.meta.env.BASE_URL+'paperkit-mark.svg'} width="28" height="28" alt=""/><span>paperkit</span></a><p>Made for simple, private PDF work.</p><div><a href="https://github.com/aniket-r2Dev2/paperkit" target="_blank" rel="noreferrer">GitHub</a><span className="footer-dot">·</span><a href="#privacy">Privacy</a></div></footer>
 </div>;
}
function formatBytes(bytes:number):string{return bytes<1024*1024?(bytes/1024).toFixed(0)+' KB':(bytes/(1024*1024)).toFixed(1)+' MB';}