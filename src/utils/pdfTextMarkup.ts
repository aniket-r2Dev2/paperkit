import {
  AnnotationFlags, PDFArray, PDFDict, PDFName, PDFNumber, PDFStream, closePath, fill, lineTo, moveTo,
  popGraphicsState, pushGraphicsState, rgb, setFillingColor, setGraphicsState, setLineWidth, setStrokingColor, stroke,
  type PDFOperator, type PDFPage, type Rotation,
} from 'pdf-lib';
import type { EditorBox } from './editorGeometry';

export const textMarkupKinds = {
  highlight: { label: 'Highlight', subtype: 'Highlight', color: '#ffff00', opacity: 0.4 },
  underline: { label: 'Underline', subtype: 'Underline', color: '#1554b4', opacity: 1 },
  strike: { label: 'Strike-through', subtype: 'StrikeOut', color: '#c51e31', opacity: 1 },
};
export const maxTextMarkupQuads = 200;
export type TextMarkupKind = keyof typeof textMarkupKinds;
// Points follow the reading direction: top-left, top-right, bottom-left, bottom-right.
export type TextMarkupQuad = [number, number, number, number, number, number, number, number];
export type TextMarkup = { kind: 'text-markup'; markup: TextMarkupKind; quads: TextMarkupQuad[] };
type PositionedPage = EditorBox & { rotate: Rotation };
type Point = { x: number; y: number };
const name = PDFName.of;

export function addPdfTextMarkup(page: PDFPage, box: PositionedPage, item: TextMarkup) {
  const style = textMarkupKinds[item.markup];
  if (!Object.hasOwn(textMarkupKinds, item.markup) || !item.quads.length || item.quads.length > maxTextMarkupQuads
    || item.quads.some(quad => quad.length !== 8 || quad.some(n => !Number.isFinite(n) || n < 0 || n > 100))) {
    throw new Error('Select supported text on a single page to create a markup annotation.');
  }

  const radians = box.rotate.angle * Math.PI / 180;
  const sin = Math.sin(radians), cos = Math.cos(radians);
  const quads = item.quads.map(quad => [0, 2, 4, 6].map(index => {
    const x = quad[index] * box.width / 100;
    const y = (1 - quad[index + 1] / 100) * box.height;
    return { x: box.x + x * cos - y * sin, y: box.y + x * sin + y * cos };
  }));

  const points = quads.flat();
  const left = Math.min(...points.map(point => point.x)), right = Math.max(...points.map(point => point.x));
  const bottom = Math.min(...points.map(point => point.y)), top = Math.max(...points.map(point => point.y));
  if (!(right > left && top > bottom)) throw new Error('Select a visible text range.');

  const { context } = page.doc;
  const [r, g, b] = [1, 3, 5].map(index => Number.parseInt(style.color.slice(index, index + 2), 16) / 255);
  const color = rgb(r, g, b);
  const highlight = item.markup === 'highlight';
  const state = context.register(context.obj({
    Type: 'ExtGState', BM: highlight ? 'Multiply' : 'Normal', ca: style.opacity, CA: style.opacity,
  }));
  const strokePoint = (a: Point, b: Point, amount: number) => ({
    x: a.x + (b.x - a.x) * amount - left, y: a.y + (b.y - a.y) * amount - bottom,
  });
  const operators: PDFOperator[] = [
    pushGraphicsState(), setGraphicsState(name('PaperKitMarkup')),
    highlight ? setFillingColor(color) : setStrokingColor(color),
  ];
  for (const [tl, tr, bl, br] of quads) {
    const length = Math.hypot(tr.x - tl.x, tr.y - tl.y);
    const height = Math.hypot(bl.x - tl.x, bl.y - tl.y);
    if (!(length > 0 && height > 0)) throw new Error('Select a visible text range.');
    if (highlight) {
      operators.push(moveTo(tl.x - left, tl.y - bottom), lineTo(tr.x - left, tr.y - bottom),
        lineTo(br.x - left, br.y - bottom), lineTo(bl.x - left, bl.y - bottom), closePath());
    } else {
      const thickness = Math.min(1.75, height * 0.12);
      const offset = item.markup === 'underline' ? 1 - thickness / (2 * height) : 0.55;
      const from = strokePoint(tl, bl, offset), to = strokePoint(tr, br, offset);
      operators.push(setLineWidth(thickness), moveTo(from.x, from.y), lineTo(to.x, to.y), stroke());
    }
  }
  if (highlight) operators.push(fill());
  operators.push(popGraphicsState());
  const appearance = context.register(context.formXObject(operators, {
    BBox: [0, 0, right - left, top - bottom], Resources: { ExtGState: { PaperKitMarkup: state } },
  }));
  const coordinates = points.flatMap(({ x, y }) => [x, y]);
  const annotation = context.register(context.obj({
    Type: 'Annot', Subtype: style.subtype, Rect: [left, bottom, right, top], QuadPoints: coordinates,
    C: [r, g, b], CA: style.opacity, F: AnnotationFlags.Print, P: page.ref, AP: { N: appearance },
  }));
  // An annotation array can be shared by multiple pages. Change only this page.
  page.node.set(name('Annots'), page.node.Annots()?.clone() ?? context.obj([]));
  page.node.addAnnot(annotation);

  return (exportedPage: PDFPage) => {
    const exported = exportedPage.doc.context.lookupMaybe(annotation, PDFDict);
    const actual = exported?.lookupMaybe(name('QuadPoints'), PDFArray)?.asArray();
    const normal = exported?.lookupMaybe(name('AP'), PDFDict)?.lookupMaybe(name('N'), PDFStream);
    if (!exportedPage.node.Annots()?.asArray().includes(annotation) || exported?.get(name('Subtype')) !== name(style.subtype)
      || exported.get(name('P')) !== exportedPage.ref || !normal || actual?.length !== coordinates.length
      || actual.some((value, i) => !(value instanceof PDFNumber) || Math.abs(value.asNumber() - coordinates[i]) > 0.001)) {
      throw new Error('Text markup export could not verify the annotation’s page or placement.');
    }
  };
}
