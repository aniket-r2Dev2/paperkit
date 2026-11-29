import { it, expect } from 'vitest';
import { PDFDocument, PDFName, degrees } from 'pdf-lib';
import { mixPdfs } from './mixPdf';
async function file(widths: number[]) {
  const pdf = await PDFDocument.create();
  for (const width of widths) { const p = pdf.addPage([width, 600]); p.setCropBox(10, 20, width - 20, 550); p.setRotation(degrees(90)); }
  const bytes = await pdf.save(); return new File([bytes as BlobPart], 'source.pdf', { type: 'application/pdf' });
}
it.each([
  [[100, 110], [200, 210], false, [100, 200, 110, 210]],
  [[100, 110, 120], [200], false, [100, 200, 110, 120]],
  [[100], [200, 210, 220], true, [100, 220, 210, 200]],
  [[100, 110], [200, 210], true, [100, 210, 110, 200]],
] as const)('interleaves %j and %j with reverse=%s', async (a, b, reverse, expected) => {
  const out = await PDFDocument.load(await mixPdfs([await file([...a]), await file([...b])], reverse));
  expect(out.getPages().map(p => p.getWidth())).toEqual(expected);
  for (const p of out.getPages()) { expect(p.getRotation().angle).toBe(90); expect(p.getCropBox()).toEqual({ x: 10, y: 20, width: p.getWidth() - 20, height: 550 }); }
});
it('requires two readable inputs and supports cancellation', async () => {
  const valid = await file([100]);
  for (const files of [[], [valid], [valid, valid, valid], [valid, new File(['bad'], 'bad.pdf')]]) await expect(mixPdfs(files, false)).rejects.toThrow();
  await expect(mixPdfs([valid, valid], false, () => { throw new Error('cancelled'); })).rejects.toThrow('cancelled');
});
it('rejects annotation and form relationships instead of breaking them', async () => {
  const pdf = await PDFDocument.create(); const p = pdf.addPage(); p.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Rect: [0, 0, 22, 22] })));
  const toFile = async () => new File([await pdf.save() as BlobPart], 'notes.pdf');
  await expect(mixPdfs([await toFile(), await file([100])], false)).rejects.toThrow('annotations');
  p.node.delete(PDFName.of('Annots')); pdf.catalog.set(PDFName.of('AcroForm'), pdf.context.obj({ Fields: [] }));
  await expect(mixPdfs([await toFile(), await file([100])], false)).rejects.toThrow('form fields');
});
it('enforces the combined 500-page cap', async () => {
  await expect(mixPdfs([await file(Array(250).fill(100)), await file(Array(251).fill(200))], false)).rejects.toThrow('500 pages in total');
});
