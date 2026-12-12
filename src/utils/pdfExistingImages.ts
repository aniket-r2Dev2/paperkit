import { PDFBool, PDFDict, PDFDocument, PDFName, PDFNumber, PDFObjectParser, PDFRawStream, type PDFPage } from 'pdf-lib';
import type { EditorBox } from './editorGeometry';
import {
  contentStreams, maxIndexedBytes, maxStreamBytes, readStream, rewritePageContent, walkPdfOperators, type ContentPatch,
} from './pdfContentStreams';
import { validateOutputSize, validatePageCount } from './resourceLimits';

const name = PDFName.of;
const encoder = new TextEncoder();
const maxImagesPerPage = 100;
const maxImages = 1000;
export const maxImageChanges = 20;
type Active = () => void;
type Matrix = [number, number, number, number, number, number];
type ImageDraw = {
  id: string;
  stream: number;
  start: number;
  operandEnd: number;
  end: number;
  key: PDFName;
  transform: Matrix;
  width: number;
  height: number;
};
export type ExistingImage = { id: string; page: number; width: number; height: number; box: EditorBox };
export type EditorImageFile = { bytes: Uint8Array; format: 'png' | 'jpg' };
type ImageChange = { kind: 'remove' } | ({ kind: 'replace' } & EditorImageFile);
export type ExistingImageChanges = Readonly<Record<string, ImageChange>>;

function multiply([a, b, c, d, e, f]: Matrix, [g, h, i, j, k, l]: Matrix): Matrix {
  return [a * g + c * h, b * g + d * h, a * i + c * j, b * i + d * j, a * k + c * l + e, b * k + d * l + f];
}

function imageBox(page: PDFPage, [a, b, c, d, e, f]: Matrix): EditorBox | undefined {
  const crop = page.getCropBox(), media = page.getMediaBox();
  const left = Math.max(crop.x, media.x), bottom = Math.max(crop.y, media.y);
  const width = Math.min(crop.x + crop.width, media.x + media.width) - left;
  const height = Math.min(crop.y + crop.height, media.y + media.height) - bottom;
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  if (!(width > 0 && height > 0) || ![0, 90, 180, 270].includes(rotation) || !Number.isFinite(a * d - b * c) || a * d === b * c) return;

  const points = [[e, f], [e + a, f + b], [e + c, f + d], [e + a + c, f + b + d]].map(([x, y]) => {
    const u = (x - left) / width, v = (y - bottom) / height;
    switch (rotation) {
      case 90: return [v, u];
      case 180: return [1 - u, v];
      case 270: return [1 - v, 1 - u];
      default: return [u, 1 - v];
    }
  });
  const x = Math.max(0, Math.min(...points.map(point => point[0])));
  const y = Math.max(0, Math.min(...points.map(point => point[1])));
  const right = Math.min(1, Math.max(...points.map(point => point[0])));
  const lower = Math.min(1, Math.max(...points.map(point => point[1])));
  if (right > x && lower > y) return { x: x * 100, y: y * 100, width: (right - x) * 100, height: (lower - y) * 100 };
}

function scanPage(page: PDFPage, pageNumber: number, budget: { bytes: number }, active: Active) {
  const resources = page.node.Resources();
  const table = resources?.lookupMaybe(name('XObject'), PDFDict);
  const streams = contentStreams(page);
  if (!resources || !table || !streams.length) return;

  const images: ImageDraw[] = [];
  let transform: Matrix = [1, 0, 0, 1, 0, 0];
  const stack: Matrix[] = [];
  let textBlock = false;
  for (const [streamIndex, stream] of streams.entries()) {
    active();
    if (budget.bytes <= 0) return;
    const raw = readStream(stream);
    budget.bytes -= raw.length;
    if (raw.length > maxStreamBytes || budget.bytes < 0) return;
    const bytes = new Uint8Array(raw);
    let sequence = 0;
    const valid = walkPdfOperators(bytes, active, (operator, operands, end) => {
      if (operator === 'q') {
        if (stack.length >= 100) return false;
        stack.push(transform);
      } else if (operator === 'Q') {
        const restored = stack.pop();
        if (!restored) return false;
        transform = restored;
      } else if (operator === 'cm') {
        if (operands.length !== 6 || operands.some(({ value }) => !/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(value))) return false;
        transform = multiply(transform, operands.map(({ value }) => Number(value)) as Matrix);
        if (transform.some(value => !Number.isFinite(value))) return false;
      } else if (operator === 'BT' || operator === 'ET') {
        if (textBlock === (operator === 'BT')) return false;
        textBlock = operator === 'BT';
      } else if (operator === 'Do') {
        sequence++;
        const operand = operands[0];
        if (textBlock || operands.length !== 1 || !operand.value.startsWith('/') || operand.value.length > 512) return false;
        const key = PDFObjectParser.forBytes(bytes.subarray(operand.start, operand.end), page.doc.context).parseObject();
        if (!(key instanceof PDFName)) return false;
        const object = table.lookup(key);
        if (!(object instanceof PDFRawStream) || object.dict.lookupMaybe(name('Subtype'), PDFName) !== name('Image')
          || object.dict.lookupMaybe(name('ImageMask'), PDFBool) === PDFBool.True || object.dict.has(name('OC'))) return;
        const width = object.dict.lookupMaybe(name('Width'), PDFNumber)?.asNumber();
        const height = object.dict.lookupMaybe(name('Height'), PDFNumber)?.asNumber();
        if (!width || !height || width <= 0 || height <= 0) return false;
        if (images.length >= maxImagesPerPage) return false;
        images.push({
          id: `${pageNumber}:${streamIndex}:${sequence}`, stream: streamIndex,
          start: operand.start, operandEnd: operand.end, end, key, width, height, transform,
        });
      }
    });
    if (!valid) return;
  }
  if (!stack.length && !textBlock) return { streams, resources, table, images };
}

async function loadPdf(source: Uint8Array, active: Active) {
  const pdf = await PDFDocument.load(source, { updateMetadata: false });
  active();
  const limit = validatePageCount(pdf.getPageCount());
  if (limit) throw new Error(limit);
  return pdf;
}

export async function readExistingImages(source: Uint8Array, active: Active): Promise<ExistingImage[]> {
  const pdf = await loadPdf(source, active);
  const indexed: ExistingImage[] = [];
  const budget = { bytes: maxIndexedBytes };
  for (const [index, page] of pdf.getPages().entries()) {
    active();
    if (indexed.length >= maxImages || budget.bytes <= 0) break;
    const pageNumber = index + 1;
    let result: ReturnType<typeof scanPage>;
    try { result = scanPage(page, pageNumber, budget, active); }
    catch { active(); continue; }
    for (const image of result?.images ?? []) {
      const box = imageBox(page, image.transform);
      if (box) indexed.push({ id: image.id, page: pageNumber, box, width: image.width, height: image.height });
      if (indexed.length >= maxImages) break;
    }
  }
  return indexed;
}

export async function replaceExistingImages(source: Uint8Array, changes: ExistingImageChanges, active: Active) {
  const ids = Object.keys(changes);
  if (!ids.length) return source;
  if (ids.length > maxImageChanges) throw new Error(`Change up to ${maxImageChanges} existing images per document.`);
  const pdf = await loadPdf(source, active);
  const pages = new Set(ids.map(id => Number(id.split(':', 1)[0])));
  const expected = new Map<number, ImageDraw[]>();
  const budget = { bytes: maxIndexedBytes };
  let applied = 0;

  for (const pageNumber of pages) {
    active();
    if (!Number.isInteger(pageNumber) || pageNumber <= 0 || pageNumber > pdf.getPageCount()) break;
    const page = pdf.getPage(pageNumber - 1);
    const original = scanPage(page, pageNumber, budget, active);
    if (!original) continue;
    const patches = new Map<number, ContentPatch[]>();
    const draws: ImageDraw[] = [];
    let updatedTable: PDFDict | undefined;
    for (const image of original.images) {
      const change = changes[image.id];
      if (!change) {
        draws.push(image);
        continue;
      }
      if (!imageBox(page, image.transform)) continue;
      let patch: ContentPatch;
      if (change.kind === 'remove') {
        patch = { start: image.start, end: image.end, bytes: encoder.encode(' ') };
      } else {
        if (!change.bytes.length || change.bytes.length > 2 * 1024 * 1024) throw new Error('Choose a PNG or JPEG up to 2 MB.');
        const replacement = change.format === 'png' ? await pdf.embedPng(change.bytes) : await pdf.embedJpg(change.bytes);
        active();
        if (replacement.width * replacement.height > 4_000_000) throw new Error('Replacement images must be 4 megapixels or smaller.');
        updatedTable ??= original.table.clone();
        const key = updatedTable.uniqueKey('PaperKitImage');
        updatedTable.set(key, replacement.ref);
        patch = { start: image.start, end: image.operandEnd, bytes: encoder.encode(key.toString()) };
        draws.push({ ...image, key, width: replacement.width, height: replacement.height });
      }
      const streamPatches = patches.get(image.stream);
      if (streamPatches) streamPatches.push(patch);
      else patches.set(image.stream, [patch]);
      applied++;
    }
    if (updatedTable) {
      // A resource dictionary may be inherited or shared by several pages.
      const resources = original.resources.clone();
      resources.set(name('XObject'), updatedTable);
      page.node.set(name('Resources'), resources);
    }
    if (patches.size) {
      rewritePageContent(page, original.streams, patches);
      expected.set(pageNumber, draws);
    }
  }
  if (applied !== ids.length) throw new Error('Some selected images could not be safely matched in the original PDF.');

  const bytes = await pdf.save({ updateFieldAppearances: false });
  const sizeError = validateOutputSize(bytes.byteLength);
  if (sizeError) throw new Error(sizeError);
  const verified = await loadPdf(bytes, active);
  if (verified.getPageCount() !== pdf.getPageCount()) throw new Error('Image edit changed the page count.');
  const verificationBudget = { bytes: maxIndexedBytes };
  for (const [pageNumber, draws] of expected) {
    const actual = scanPage(verified.getPage(pageNumber - 1), pageNumber, verificationBudget, active)?.images;
    if (!actual || actual.length !== draws.length || actual.some((image, i) =>
      image.key !== draws[i].key || image.width !== draws[i].width || image.height !== draws[i].height
      || image.transform.some((value, j) => Math.abs(value - draws[i].transform[j]) > 0.001))) {
      throw new Error(`Page ${pageNumber}: image export verification failed.`);
    }
  }
  active();
  return bytes;
}
