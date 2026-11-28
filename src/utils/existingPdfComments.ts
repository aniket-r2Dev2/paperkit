import { PDFDocument, PDFDict, PDFName, PDFNumber, PDFString, PDFHexString } from 'pdf-lib';
import { RESOURCE_LIMITS, validatePageCount, validateOutputSize } from './resourceLimits';
export type ExistingComment = { id: string; page: number; index: number; text: string; author: string };
export type CommentChange = { id: string; remove?: boolean; text?: string; author?: string };
const n = PDFName.of;
function textValue(value: unknown): string {
  if (value === undefined) return '';
  if (value instanceof PDFString || value instanceof PDFHexString) return value.decodeText();
  throw new Error('Unsupported comment text.');
}
export function validateComment(text: string, author: string) {
  if (!text.trim() || text.length > 2000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text)) throw new Error('Enter a comment of 1–2000 characters without control characters.');
  if (author.length > 100 || /[\u0000-\u001f\u007f]/.test(author)) throw new Error('Author must be one line of up to 100 characters.');
}
function scan(pdf: PDFDocument, active: () => void) {
  const entries: { entry: PDFDict; page: number; index: number }[] = [];
  const related = new Set<PDFDict>();
  let scanned = 0;
  pdf.getPages().forEach((page, p) => {
    const annots = page.node.Annots();
    if (!annots) return;
    for (let index = 0; index < annots.size(); index++) {
      active();
      if (++scanned > 10000) throw new Error('This PDF has too many annotations to inspect (maximum 10,000).');
      const entry = annots.lookup(index);
      if (!(entry instanceof PDFDict)) continue;
      // Protect both sides of a reply or popup relationship, even when only the
      // child points at the parent. Resolve objects, not just indirect references.
      for (const key of ['IRT', 'Parent']) {
        const target = entry.lookup(n(key));
        if (target instanceof PDFDict) related.add(target);
      }
      entries.push({ entry, page: p + 1, index });
    }
  });
  const comments: ExistingComment[] = []; let skipped = 0;
  for (const { entry, page, index } of entries) {
    active();
    if (entry.get(n('Subtype'))?.toString() !== '/Text') continue;
    try {
      const flags = entry.lookup(n('F'));
      if (related.has(entry) || ['IRT', 'Popup', 'Parent', 'RC', 'AP', 'A', 'AA', 'State', 'StateModel'].some(key => entry.has(n(key))) || (flags instanceof PDFNumber && (flags.asNumber() & (64 | 128 | 512)))) throw new Error();
      const text = textValue(entry.lookup(n('Contents'))), author = textValue(entry.lookup(n('T')));
      // Empty source notes can be imported and filled, but oversized/unsupported
      // values must not be silently truncated in the editing controls.
      if (text.length > 2000 || author.length > 100 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(text) || /[\u0000-\u001f\u007f]/.test(author) || comments.length >= 200) throw new Error();
      comments.push({ id: `${page}:${index}`, page, index, text, author });
    } catch { skipped++; }
  }
  return { comments, skipped, pageCount: pdf.getPageCount() };
}
async function load(source: Uint8Array, active: () => void) {
  if (source.length > RESOURCE_LIMITS.maxFileBytes) throw new Error('Choose a PDF no larger than 50 MB.');
  const pdf = await PDFDocument.load(source, { updateMetadata: false }); active();
  const error = validatePageCount(pdf.getPageCount()); if (error) throw new Error(error);
  return pdf;
}
export async function readExistingComments(source: Uint8Array, active: () => void = () => {}) {
  return scan(await load(source, active), active);
}
export async function updateExistingComments(source: Uint8Array, changes: CommentChange[], active: () => void = () => {}) {
  if (!changes.length || changes.length > 200) throw new Error('Change between 1 and 200 comments.');
  const pdf = await load(source, active), original = scan(pdf, active);
  const byId = new Map(original.comments.map(comment => [comment.id, comment]));
  const seen = new Set<string>();
  const ordered = changes.map(change => {
    const comment = byId.get(change.id);
    if (!comment || seen.has(change.id)) throw new Error('Invalid or duplicate comment selection.');
    seen.add(change.id); return { change, comment };
  }).sort((a, b) => b.comment.page - a.comment.page || b.comment.index - a.comment.index);
  for (const { change, comment } of ordered) {
    active();
    const page = pdf.getPage(comment.page - 1), annots = page.node.Annots()!.clone(pdf.context);
    page.node.set(n('Annots'), annots);
    if (change.remove) { annots.remove(comment.index); continue; }
    const text = change.text ?? comment.text, author = change.author ?? comment.author;
    validateComment(text, author);
    const annotation = annots.lookup(comment.index, PDFDict).clone(pdf.context);
    annotation.set(n('Contents'), PDFHexString.fromText(text));
    annotation.set(n('T'), PDFHexString.fromText(author));
    annotation.set(n('M'), PDFString.fromDate(new Date()));
    annots.set(comment.index, pdf.context.register(annotation));
  }
  const bytes = await pdf.save(); active();
  const sizeError = validateOutputSize(bytes.length); if (sizeError) throw new Error(sizeError);
  const verified = await load(bytes, active);
  if (verified.getPageCount() !== original.pageCount) throw new Error('Output verification failed.');
  for (const { change, comment } of ordered) {
    active();
    const annots = verified.getPage(comment.page - 1).node.Annots()!;
    if (annots.size() !== pdf.getPage(comment.page - 1).node.Annots()!.size()) throw new Error('Comment verification failed.');
    if (change.remove) continue;
    const removedBefore = ordered.filter(item => item.change.remove && item.comment.page === comment.page && item.comment.index < comment.index).length;
    const annotation = annots.lookup(comment.index - removedBefore, PDFDict);
    if (textValue(annotation.lookup(n('Contents'))) !== (change.text ?? comment.text) || textValue(annotation.lookup(n('T'))) !== (change.author ?? comment.author)) throw new Error('Comment verification failed.');
  }
  return bytes;
}
