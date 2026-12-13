import { describe, expect, it } from 'vitest';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream, degrees } from 'pdf-lib';
import { editPdf, type EditorItem } from './pdfEditor';
import type { TextMarkupKind, TextMarkupQuad } from './pdfTextMarkup';

const quad: TextMarkupQuad = [10, 10, 30, 10, 10, 15, 30, 15];
function mark(markup: TextMarkupKind, quads = [quad]): EditorItem {
  return { id: 1, page: 1, kind: 'text-markup', markup, quads };
}

describe('PDF text markup annotations', () => {
  it.each([
    [0, [50, 480, 110, 480, 50, 455, 110, 455]],
    [90, [50, 80, 50, 180, 65, 80, 65, 180]],
    [180, [290, 80, 230, 80, 290, 105, 230, 105]],
    [270, [290, 480, 290, 380, 275, 480, 275, 380]],
  ])('writes quads and an appearance for cropped rotation %i', async (angle, expected) => {
    const source = await PDFDocument.create();
    const page = source.addPage([400, 600]);
    page.setCropBox(20, 30, 300, 500);
    page.setRotation(degrees(angle));
    const edited = await PDFDocument.load(await editPdf(await source.save(), [
      mark('highlight'),
      { ...mark('underline'), id: 2 },
      { ...mark('strike'), id: 3 },
    ]));
    const saved = edited.getPage(0);
    const refs = saved.node.Annots()!;
    const types = ['Highlight', 'Underline', 'StrikeOut'];
    expect(refs.size()).toBe(3);
    for (const [i, subtype] of types.entries()) {
      const annot = edited.context.lookup(refs.get(i), PDFDict);
      expect(annot.get(PDFName.of('Subtype'))).toBe(PDFName.of(subtype));
      const coordinates = annot.lookup(PDFName.of('QuadPoints'), PDFArray).asArray().map(point => Number(point.toString()));
      coordinates.forEach((value, index) => expect(value).toBeCloseTo(expected[index]));
      expect(annot.lookup(PDFName.of('AP'), PDFDict).lookup(PDFName.of('N'), PDFStream)).toBeTruthy();
      expect(annot.get(PDFName.of('P'))).toBe(saved.ref);
    }
  });

  it('leaves an existing shared annotation array unchanged on the other page', async () => {
    const source = await PDFDocument.create();
    const first = source.addPage();
    const second = source.addPage();
    const prior = source.context.register(source.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [20, 20, 40, 40] }));
    const annotations = source.context.register(source.context.obj([prior]));
    first.node.set(PDFName.of('Annots'), annotations);
    second.node.set(PDFName.of('Annots'), annotations);

    const edited = await PDFDocument.load(await editPdf(await source.save(), [mark('highlight')]));
    expect(edited.getPage(0).node.Annots()?.size()).toBe(2);
    expect(edited.getPage(1).node.Annots()?.asArray()).toEqual([prior]);
  });

  it('rejects out-of-bounds or degenerate selections', async () => {
    const source = await PDFDocument.create();
    source.addPage();
    const bytes = await source.save();
    await expect(editPdf(bytes, [mark('underline', [])])).rejects.toThrow(/Select supported text/);
    await expect(editPdf(bytes, [mark('underline', [[-1, 2, 10, 2, 0, 3, 10, 3]])])).rejects.toThrow(/Select supported text/);
    await expect(editPdf(bytes, [mark('underline', [[1, 2, 1, 2, 1, 3, 1, 3]])])).rejects.toThrow(/visible text/);
  });
});
