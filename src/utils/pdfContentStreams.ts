import { decodePDFRawStream, PDFArray, PDFName, PDFRawStream, type PDFPage } from 'pdf-lib';

export type ContentOperand = { start: number; end: number; value: string };
export type ContentPatch = { start: number; end: number; bytes: Uint8Array };
export const maxStreamBytes = 4 * 1024 * 1024;
export const maxIndexedBytes = 64 * 1024 * 1024;
const decoder = new TextDecoder('windows-1252');

export function contentStreams(page: PDFPage) {
  const contents = page.node.Contents();
  if (contents instanceof PDFRawStream) return [contents];
  if (!(contents instanceof PDFArray)) return [];
  const streams = contents.asArray().map(entry => page.doc.context.lookup(entry));
  return streams.every(entry => entry instanceof PDFRawStream) ? streams : [];
}

export function readStream(stream: PDFRawStream) {
  return decodePDFRawStream(stream).getBytes(maxStreamBytes + 1);
}

// Identify operator and operand boundaries without changing the underlying bytes.
// Inline images contain binary data, so stop rather than interpreting it as operators.
export function walkPdfOperators(
  bytes: Uint8Array,
  active: () => void,
  visit: (word: string, operands: readonly ContentOperand[], end: number) => boolean | void,
) {
  const source = decoder.decode(bytes);
  const tokens = /%[^\r\n]*|[\x00\t\n\f\r ]+|<<|>>|\/(?:[^\x00\t\n\f\r ()<>\[\]{}/%])*|[^\x00\t\n\f\r ()<>\[\]{}/%]+|./gsy;
  const operands: ContentOperand[] = [];
  const nesting: string[] = [];
  let operandStart = 0;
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
        if (!end || !/^[\da-f\x00\t\n\f\r ]*$/i.test(source.slice(start + 1, end - 1))) return false;
      } else {
        let depth = 1;
        while (end < source.length && depth) {
          const character = source[end++];
          if (character === '\\') end++;
          else if (character === '(') depth++;
          else if (character === ')') depth--;
        }
        if (depth || end > source.length) return false;
      }
      tokens.lastIndex = end;
    }
    if (word === '[' || word === '<<') {
      if (!nesting.length) operandStart = start;
      nesting.push(word === '[' ? ']' : '>>');
      if (nesting.length > 16) return false;
      continue;
    }
    if (word === ']' || word === '>>') {
      if (nesting.pop() !== word) return false;
      if (nesting.length) continue;
    } else if (nesting.length) {
      continue;
    }
    const end = tokens.lastIndex;
    if (/^[(/<]/.test(word) || word === ']' || word === '>>' || /^[+-.]?\d|^[+-]?\.\d/.test(word) || /^(true|false|null)$/.test(word)) {
      const offset = word === ']' || word === '>>' ? operandStart : start;
      if (operands.length >= 32) return false;
      operands.push({ start: offset, end, value: source.slice(offset, end) });
      continue;
    }
    if (word === 'BI') return false;
    if (visit(word, operands, end) === false) return false;
    operands.length = 0;
  }
  return !nesting.length && !operands.length;
}

export function rewritePageContent(page: PDFPage, streams: PDFRawStream[], streamPatches: Map<number, ContentPatch[]>) {
  const contents = page.node.Contents();
  const contentsKey = PDFName.of('Contents');
  const original = contents instanceof PDFArray ? contents.asArray() : [page.node.get(contentsKey)!];
  const entries = original.slice();
  const { context } = page.doc;
  for (const [index, patches] of streamPatches) {
    const source = readStream(streams[index]);
    const ordered = patches.slice().sort((first, second) => first.start - second.start);
    const delta = ordered.reduce((sum, patch) => sum + patch.bytes.length - (patch.end - patch.start), 0);
    const rewritten = new Uint8Array(source.length + delta);
    let readAt = 0, writeAt = 0;
    for (const patch of ordered) {
      rewritten.set(source.subarray(readAt, patch.start), writeAt);
      writeAt += patch.start - readAt;
      rewritten.set(patch.bytes, writeAt);
      writeAt += patch.bytes.length;
      readAt = patch.end;
    }
    rewritten.set(source.subarray(readAt), writeAt);
    // Page contents are copy-on-write because other pages may reference the same streams.
    entries[index] = context.register(context.flateStream(rewritten));
  }
  page.node.set(contentsKey, context.obj(entries));
}
