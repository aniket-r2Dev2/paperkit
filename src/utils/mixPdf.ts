import { PDFDocument, PDFName } from 'pdf-lib';
import { RESOURCE_LIMITS, validatePageCount, validateOutputSize } from './resourceLimits';

/** Interleave two PDFs, appending the longer input's remaining pages. */
export async function mixPdfs(files: File[], reverseSecond: boolean, active: () => void = () => {}) {
  if (files.length !== 2) throw new Error('Choose exactly two PDFs to alternate.');
  const sources: PDFDocument[] = [];
  let total = 0;
  for (const [index, file] of files.entries()) {
    active();
    if (file.size > RESOURCE_LIMITS.maxFileBytes) throw new Error('Each PDF must be 50 MB or smaller.');
    let source: PDFDocument;
    try { source = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false }); }
    catch { throw new Error(`PDF ${index + 1} could not be read. Choose a valid, unencrypted PDF.`); }
    active();
    const limit = validatePageCount(source.getPageCount()); if (limit) throw new Error(limit);
    total += source.getPageCount();
    if (total > RESOURCE_LIMITS.maxPages) throw new Error('The mixed PDF supports up to 500 pages in total.');
    // Page copying does not rebuild document-level form/link relationships.
    if (source.catalog.has(PDFName.of('AcroForm')) || source.getPages().some(page => (page.node.Annots()?.size() ?? 0) > 0)) throw new Error(`PDF ${index + 1} contains annotations, links or form fields. Use PDFs without these features for mixing.`);
    sources.push(source);
  }
  const output = await PDFDocument.create(); active();
  const first = sources[0].getPageIndices(), second = sources[1].getPageIndices();
  if (reverseSecond) second.reverse();
  const a = await output.copyPages(sources[0], first); active();
  const b = await output.copyPages(sources[1], second); active();
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    active();
    if (a[i]) output.addPage(a[i]);
    if (b[i]) output.addPage(b[i]);
  }
  const bytes = await output.save(); active();
  const limit = validateOutputSize(bytes.length); if (limit) throw new Error(limit);
  const verified = await PDFDocument.load(bytes, { updateMetadata: false }); active();
  if (verified.getPageCount() !== total) throw new Error('Mixed PDF verification failed.');
  return bytes;
}
