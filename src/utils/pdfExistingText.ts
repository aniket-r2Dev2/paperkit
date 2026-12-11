import {
  decodePDFRawStream, PDFArray, PDFDict, PDFDocument, PDFHexString, PDFName, PDFObjectParser,
  PDFRawStream, PDFString, StandardFonts, StandardFontEmbedder, type PDFPage,
} from 'pdf-lib';
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy, type PDFPageProxy } from 'pdfjs-dist';
import type { TextItem } from 'pdfjs-dist/types/src/display/api';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { EditorBox } from './editorGeometry';
import { validateOutputSize, validatePageCount } from './resourceLimits';

const name = PDFName.of;
const fonts = Object.values(StandardFonts).filter(font => font !== StandardFonts.Symbol && font !== StandardFonts.ZapfDingbats);
const encoders = new Map<string, StandardFontEmbedder>();
const decoder = new TextDecoder('windows-1252');
const encoder = new TextEncoder();
const maxStreamBytes = 4 * 1024 * 1024;
const maxIndexedBytes = 64 * 1024 * 1024;
const maxRuns = 4000;
const maxTextItemsPerPage = 12000;
const maxTextItems = 60000;
export const maxTextChanges = 200;
export const maxReplacementLength = 200;
type CheckActive = () => void;
export type ExistingTextRun = { id: string; page: number; text: string; box: EditorBox };
export type ExistingTextChanges = Readonly<Record<string, string>>;
type Operand = { start: number; end: number; value: string };
type Candidate = { id: string; page: number; stream: number; operand: Operand; text: string; font: StandardFontEmbedder; array: boolean };
type VerifiedRun = ExistingTextRun & { candidate: Candidate; item: TextItem };
type IndexedPage = { page: PDFPage; streams: PDFRawStream[]; entries: TextItem[]; runs: VerifiedRun[] };

function getFont(page: PDFPage, operand: Operand) {
  const resources = page.node.Resources();
  const table = resources?.lookupMaybe(name('Font'), PDFDict);
  const key = PDFObjectParser.forBytes(encoder.encode(operand.value), page.doc.context).parseObject();
  if (!(key instanceof PDFName)) return;
  const font = table?.lookupMaybe(key, PDFDict);
  if (!font || font.get(name('Subtype')) !== name('Type1') || font.get(name('Encoding')) !== name('WinAnsiEncoding')) return;
  if (['ToUnicode', 'Widths', 'FontDescriptor'].some(entry => font.has(name(entry)))) return;
  const base = font.get(name('BaseFont'));
  if (!(base instanceof PDFName)) return;
  const family = fonts.find(font => font === base.decodeText());
  if (!family) return;
  // pdf-lib and its standard-fonts library declare separate enums with the same values.
  const fontName = family as string as Parameters<typeof StandardFontEmbedder.for>[0];
  if (!encoders.has(family)) encoders.set(family, StandardFontEmbedder.for(fontName));
  return encoders.get(family);
}

function contentStreams(page: PDFPage) {
  const contents = page.node.Contents();
  if (contents instanceof PDFRawStream) return [contents];
  if (!(contents instanceof PDFArray)) return [];
  const streams = contents.asArray().map(entry => page.doc.context.lookup(entry));
  return streams.every(entry => entry instanceof PDFRawStream) ? streams : [];
}

function readStream(stream: PDFRawStream) {
  return decodePDFRawStream(stream).getBytes(maxStreamBytes + 1);
}

// This lexer only identifies operand boundaries. Untouched bytes are copied directly.
// Inline image data has different tokenization rules, so those streams are skipped.
function candidatesInStream(page: PDFPage, stream: number, bytes: Uint8Array, active: CheckActive, limit: number) {
  const source = decoder.decode(bytes);
  const tokens = /%[^\r\n]*|[\x00\t\n\f\r ]+|<<|>>|\/(?:[^\x00\t\n\f\r ()<>\[\]{}/%])*|[^\x00\t\n\f\r ()<>\[\]{}/%]+|./gsy;
  const results: Candidate[] = [];
  const operands: Operand[] = [];
  const nesting: string[] = [];
  let operandStart = 0;
  let block: Candidate[] | undefined;
  let font: StandardFontEmbedder | undefined;
  let positioned = false;
  let pending: Candidate | undefined;
  let textShow = false;
  let safe = true;
  let tokenCount = 0;
  while (tokens.lastIndex < source.length) {
    if (++tokenCount % 1024 === 0) active();
    const token = tokens.exec(source)!;
    const word = token[0];
    const start = token.index;
    if (/^[%\x00\t\n\f\r ]/.test(word)) continue;
    if (word === '(' || word === '<') {
      let end = tokens.lastIndex;
      if (word === '<') {
        end = source.indexOf('>', end) + 1;
        if (!end || !/^[\da-f\x00\t\n\f\r ]*$/i.test(source.slice(start + 1, end - 1))) return [];
      } else {
        let depth = 1;
        while (end < source.length && depth) {
          const character = source[end++];
          if (character === '\\') end++;
          else if (character === '(') depth++;
          else if (character === ')') depth--;
        }
        if (depth || end > source.length) return [];
      }
      tokens.lastIndex = end;
    }
    if (word === '[' || word === '<<') {
      if (!nesting.length) operandStart = start;
      nesting.push(word === '[' ? ']' : '>>');
      if (nesting.length > 16) return [];
      continue;
    }
    if (word === ']' || word === '>>') {
      if (nesting.pop() !== word) return [];
      if (nesting.length) continue;
    } else if (nesting.length) {
      continue;
    }
    const end = tokens.lastIndex;
    if (/^[(/<]/.test(word) || word === ']' || word === '>>' || /^[+-.]?\d|^[+-]?\.\d/.test(word) || /^(true|false|null)$/.test(word)) {
      const offset = word === ']' || word === '>>' ? operandStart : start;
      if (operands.length >= 32) return [];
      operands.push({ start: offset, end, value: source.slice(offset, end) });
      continue;
    }
    if (word === 'BI') return [];
    if (word === 'BT') {
      if (block) return [];
      block = [];
      font = pending = undefined;
      safe = true;
      positioned = textShow = false;
    } else if (block) {
      if (word === 'ET' || ['Tm', 'Td', 'TD', 'T*'].includes(word)) {
        if (pending && block.length < limit - results.length) block.push(pending);
        pending = undefined;
        textShow = false;
        positioned = true;
        if (word === 'ET') {
          if (safe) results.push(...block.slice(0, limit - results.length));
          block = undefined;
        }
      } else if (word === 'Tf') {
        font = operands[0] && getFont(page, operands[0]);
      } else if (word === 'Tj' || word === 'TJ') {
        pending = !textShow && positioned && font && operands.length === 1
          ? makeCandidate(page, stream, bytes, operands[0], font, word === 'TJ')
          : undefined;
        textShow = true;
      } else if (!['TL', 'g', 'rg', 'k', 'G', 'RG', 'K'].includes(word)) {
        safe = false;
      }
    }
    operands.length = 0;
  }
  return block || nesting.length ? [] : results;
}

function makeCandidate(page: PDFPage, stream: number, bytes: Uint8Array, operand: Operand, font: StandardFontEmbedder, array: boolean): Candidate | undefined {
  if (operand.end - operand.start > 2048 || !/^[[(<]/.test(operand.value)) return;
  const value = PDFObjectParser.forBytes(bytes.subarray(operand.start, operand.end), page.doc.context).parseObject();
  const string = array && value instanceof PDFArray && value.size() === 1 ? value.get(0) : value;
  if (!(string instanceof PDFHexString || string instanceof PDFString) || (array && !(value instanceof PDFArray))) return;
  const raw = string.asBytes();
  const text = decoder.decode(raw);
  if (!text || text.trim() !== text || text.length > maxReplacementLength || /[\u0000-\u001f\u007f-\u009f\u00a0]/.test(text)) return;
  const encoded = font.encodeText(text).asBytes();
  if (encoded.length === raw.length && encoded.every((byte, index) => byte === raw[index])) {
    return { id: `${stream}:${operand.start}`, page: 0, stream, operand, text, font, array };
  }
}

async function withTextDocument<T>(source: Uint8Array, active: CheckActive, read: (pdf: PDFDocumentProxy) => Promise<T>) {
  GlobalWorkerOptions.workerSrc = workerUrl;
  active();
  const task = getDocument({ data: source.slice(), isEvalSupported: false, stopAtErrors: true });
  try { return await read(await task.promise); }
  finally { await task.destroy(); }
}

async function readTextItems(page: PDFPageProxy, active: CheckActive, limit: number) {
  const reader = page.streamTextContent({ disableNormalization: true }).getReader();
  const entries: TextItem[] = [];
  try {
    for (;;) {
      active();
      const { done, value } = await reader.read();
      if (done) return entries;
      for (const item of value.items) {
        if (!('str' in item) || !item.str) continue;
        entries.push(item);
        if (entries.length > limit) return undefined;
      }
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}

function groupByText<T>(entries: T[], getText: (entry: T) => string) {
  const groups = new Map<string, T[]>();
  for (const entry of entries) {
    const key = getText(entry);
    const group = groups.get(key);
    if (group) group.push(entry);
    else groups.set(key, [entry]);
  }
  return groups;
}

async function indexPages(
  pdf: PDFDocument, source: Uint8Array, active: CheckActive,
): Promise<IndexedPage[]> {
  const limit = validatePageCount(pdf.getPageCount());
  if (limit) throw new Error(limit);

  return withTextDocument(source, active, async document => {
    let remaining = maxRuns;
    let remainingBytes = maxIndexedBytes;
    let remainingItems = maxTextItems;
    const indexed: IndexedPage[] = [];
    for (const [index, page] of pdf.getPages().entries()) {
      const pageNumber = index + 1;
      active();
      if (remaining <= 0 || remainingBytes <= 0 || remainingItems <= 0) break;
      const streams = contentStreams(page);
      const candidates: Candidate[] = [];
      for (const [stream, content] of streams.entries()) {
        if (remaining <= 0 || remainingBytes <= 0) break;
        let bytes: Uint8Array | Uint8ClampedArray;
        try { bytes = readStream(content); } catch { continue; }
        remainingBytes -= bytes.length;
        if (bytes.length > maxStreamBytes || remainingBytes < 0) continue;
        let found: Candidate[];
        try { found = candidatesInStream(page, stream, new Uint8Array(bytes), active, remaining); }
        catch { active(); continue; }
        for (const candidate of found) {
          candidates.push({ ...candidate, page: pageNumber, id: `${pageNumber}:${candidate.id}` });
        }
        remaining -= found.length;
      }
      if (!candidates.length) continue;
      const view = await document.getPage(pageNumber);
      const viewport = view.getViewport({ scale: 1 });
      const pageItemLimit = Math.min(maxTextItemsPerPage, remainingItems);
      const entries = await readTextItems(view, active, pageItemLimit);
      view.cleanup();
      remainingItems -= entries?.length ?? pageItemLimit;
      if (!entries) continue;
      const matches = groupByText(entries, entry => entry.str);
      const runs: VerifiedRun[] = [];
      for (const [text, group] of groupByText(candidates, candidate => candidate.text)) {
        // Only pair duplicate strings when every visible occurrence has a matching operand.
        const visible = matches.get(text);
        if (visible?.length !== group.length) continue;
        for (const [i, candidate] of group.entries()) {
          const item = visible[i];
          const [a, b, c, d, tx, ty] = item.transform;
          if (Math.abs(b) > 0.001 || Math.abs(c) > 0.001 || a <= 0 || d <= 0 || item.width <= 0) continue;
          const first = viewport.convertToViewportPoint(tx, ty - item.height * 0.2);
          const second = viewport.convertToViewportPoint(tx + item.width, ty + item.height * 0.8);
          const x = Math.max(0, Math.min(first[0], second[0]) / viewport.width * 100);
          const y = Math.max(0, Math.min(first[1], second[1]) / viewport.height * 100);
          const width = Math.min(100 - x, Math.abs(first[0] - second[0]) / viewport.width * 100);
          const height = Math.min(100 - y, Math.abs(first[1] - second[1]) / viewport.height * 100);
          if (width > 0 && height > 0) runs.push({ id: candidate.id, page: pageNumber, text, box: { x, y, width, height }, candidate, item });
        }
      }
      runs.sort((a, b) => a.candidate.stream - b.candidate.stream || a.candidate.operand.start - b.candidate.operand.start);
      indexed.push({ page, streams, entries, runs });
    }
    active();
    return indexed;
  });
}

export async function readExistingText(source: Uint8Array, active: CheckActive): Promise<ExistingTextRun[]> {
  const pdf = await PDFDocument.load(source, { updateMetadata: false });
  const indexed = await indexPages(pdf, source, active);
  return indexed.flatMap(page => page.runs.map(({ id, page, text, box }) => ({ id, page, text, box })));
}

function glyphWidth(font: StandardFontEmbedder, text: string) {
  return Array.from(text).reduce((width, char) => width + font.widthOfTextAtSize(char, 1), 0);
}

function replacementOperand(run: VerifiedRun, value: string) {
  if (!value || value.trim() !== value || value.length > maxReplacementLength || /[\u0000-\u001f\u007f-\u009f\u00a0]/.test(value)) {
    throw new Error(`Page ${run.page}: enter a single line of 1–200 characters without leading or trailing spaces.`);
  }
  const { font, array } = run.candidate;
  let encoded: PDFHexString;
  try { encoded = font.encodeText(value); }
  catch { throw new Error(`Page ${run.page}: the original font cannot encode some replacement characters.`); }
  if (glyphWidth(font, value) > glyphWidth(font, run.text) + 0.0001) {
    throw new Error(`Page ${run.page}: the replacement is wider than the original text. Shorten it to preserve the layout.`);
  }
  return encoder.encode(array ? `[${encoded}]` : encoded.toString());
}

export async function replaceExistingText(source: Uint8Array, changes: ExistingTextChanges, active: CheckActive) {
  const keys = Object.keys(changes);
  if (!keys.length) return source;
  if (keys.length > maxTextChanges) throw new Error(`Change up to ${maxTextChanges} text runs per document.`);
  const pdf = await PDFDocument.load(source, { updateMetadata: false });
  const indexed = await indexPages(pdf, source, active);
  const expected: { page: number; entries: { text: string; transform: number[]; width: number }[] }[] = [];
  const applied = new Set<string>();
  for (const { page, runs, streams, entries } of indexed) {
    active();
    const edits = runs.filter(run => Object.hasOwn(changes, run.id));
    if (!edits.length) continue;
    const replacements = new Map(edits.map(run => [run.item, changes[run.id]]));
    expected.push({ page: edits[0].page, entries: entries.map(item => ({ text: replacements.get(item) ?? item.str, transform: item.transform, width: item.width })) });
    const contents = page.node.Contents();
    const originalEntries = contents instanceof PDFArray ? contents.asArray() : [page.node.get(name('Contents'))!];
    const newContents = originalEntries.slice();
    for (const [index, stream] of streams.entries()) {
      const streamEdits = edits.filter(run => run.candidate.stream === index);
      if (!streamEdits.length) continue;
      const original = new Uint8Array(readStream(stream));
      const patches = streamEdits.map(run => ({ ...run.candidate.operand, bytes: replacementOperand(run, changes[run.id]) }));
      const rewritten = new Uint8Array(original.length + patches.reduce((delta, patch) => delta + patch.bytes.length - (patch.end - patch.start), 0));
      let readAt = 0, writeAt = 0;
      for (const patch of patches) {
        rewritten.set(original.subarray(readAt, patch.start), writeAt);
        writeAt += patch.start - readAt;
        rewritten.set(patch.bytes, writeAt);
        writeAt += patch.bytes.length;
        readAt = patch.end;
      }
      rewritten.set(original.subarray(readAt), writeAt);
      // Replace only this page's stream reference. Other pages may share the original.
      newContents[index] = pdf.context.register(pdf.context.flateStream(rewritten));
    }
    page.node.set(name('Contents'), pdf.context.obj(newContents));
    for (const run of edits) applied.add(run.id);
  }
  if (applied.size !== keys.length) throw new Error('Some selected text could not be safely matched in the original PDF.');
  const result = await pdf.save();
  active();
  const sizeError = validateOutputSize(result.byteLength);
  if (sizeError) throw new Error(sizeError);
  await withTextDocument(result, active, async document => {
    if (document.numPages !== pdf.getPageCount()) throw new Error('Text export verification found a changed page count.');
    for (const { page, entries } of expected) {
      active();
      const view = await document.getPage(page);
      const actual = await readTextItems(view, active, entries.length);
      view.cleanup();
      if (!actual || actual.length !== entries.length || actual.some((item, i) =>
        item.str !== entries[i].text || item.width > entries[i].width + 0.01 || item.transform.some((value, j) => Math.abs(value - entries[i].transform[j]) > 0.01))) {
        throw new Error(`Page ${page}: text export verification failed. Try a shorter replacement or leave this text unchanged.`);
      }
    }
    active();
  });
  return result;
}
