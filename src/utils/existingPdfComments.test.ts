import { describe, it, expect } from 'vitest';
import { PDFDocument, PDFDict, PDFName, PDFHexString, PDFString, PDFRef, degrees } from 'pdf-lib';
import { readExistingComments, updateExistingComments } from './existingPdfComments';
const n = PDFName.of;
async function fixture(angle = 0) {
  const pdf = await PDFDocument.create(); const p = pdf.addPage([400, 600]); p.setCropBox(20, 30, 300, 500); p.setRotation(degrees(angle)); pdf.addPage();
  p.drawText('Keep original text', { x: 50, y: 200, size: 12 });
  for (const text of ['First note', 'Second note', 'Third note']) p.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Text', Contents: PDFHexString.fromText(text), T: PDFString.of('Author'), Rect: [50, 400, 72, 422], Name: 'Note', C: [1, 1, 0], F: 4 })));
  p.node.addAnnot(pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Link', Rect: [50, 300, 150, 320], A: { S: 'URI', URI: PDFString.of('https://example.com') } })));
  return pdf;
}
describe('existing PDF comments', () => {
  it.each([0, 90, 180, 270])('edits Unicode and authors while preserving geometry and other annotations at %s', async angle => {
    const pdf = await fixture(angle); const source = await pdf.save(); expect((await readExistingComments(source)).comments).toHaveLength(3);
    const result = await PDFDocument.load(await updateExistingComments(source, [{ id: '1:0', text: 'Review\nनमस्ते 👋', author: '新作者' }]));
    const before = pdf.getPage(0).node.Annots()!, after = result.getPage(0).node.Annots()!;
    const edited = after.lookup(0, PDFDict); expect(edited.lookup(n('Contents'), PDFHexString).decodeText()).toBe('Review\nनमस्ते 👋'); expect(edited.lookup(n('T'), PDFHexString).decodeText()).toBe('新作者'); expect(edited.has(n('M'))).toBe(true);
    for (const key of ['Rect', 'Name', 'C', 'F']) expect(edited.get(n(key))?.toString()).toBe(before.lookup(0, PDFDict).get(n(key))?.toString());
    for (const i of [1, 2, 3]) expect(after.lookup(i, PDFDict).toString()).toBe(before.lookup(i, PDFDict).toString());
    expect(result.getPage(0).getRotation().angle).toBe(angle); expect(result.getPage(0).getCropBox()).toEqual(pdf.getPage(0).getCropBox());
  });
  it('removes multiple notes without shifting later edits', async () => {
    const bytes = await updateExistingComments(await (await fixture()).save(), [{ id: '1:0', remove: true }, { id: '1:1', remove: true }, { id: '1:2', text: 'Remaining', author: '' }]);
    expect((await readExistingComments(bytes)).comments).toEqual([{ id: '1:0', page: 1, index: 0, text: 'Remaining', author: '' }]);
    expect((await PDFDocument.load(bytes)).getPage(0).node.Annots()!.size()).toBe(2);
  });
  it('isolates shared arrays and dictionaries across pages', async () => {
    const pdf = await fixture(); pdf.getPage(1).node.set(n('Annots'), pdf.getPage(0).node.Annots()!);
    const out = await PDFDocument.load(await updateExistingComments(await pdf.save(), [{ id: '1:0', text: 'Changed' }, { id: '1:1', remove: true }]));
    expect(out.getPage(1).node.Annots()!.size()).toBe(4); expect(out.getPage(1).node.Annots()!.lookup(0, PDFDict).lookup(n('Contents'), PDFHexString).decodeText()).toBe('First note');
  });
  it('protects both sides of replies/popups and preserves rich-text and locked notes', async () => {
    const pdf = await fixture(); const p = pdf.getPage(0), annots = p.node.Annots()!;
    annots.lookup(1, PDFDict).set(n('IRT'), annots.get(0)); annots.lookup(2, PDFDict).set(n('F'), pdf.context.obj(128));
    expect((await readExistingComments(await pdf.save())).comments).toHaveLength(0);
    annots.lookup(1, PDFDict).delete(n('IRT')); annots.lookup(1, PDFDict).set(n('RC'), PDFString.of('<p>Rich text</p>'));
    const popup = pdf.context.register(pdf.context.obj({ Type: 'Annot', Subtype: 'Popup', Parent: annots.get(0), Rect: [0, 0, 100, 100] })); p.node.addAnnot(popup);
    const source = await pdf.save(); const read = await readExistingComments(source); expect(read.comments).toHaveLength(0); expect(read.skipped).toBe(3);
    await expect(updateExistingComments(source, [{ id: '1:0', remove: true }])).rejects.toThrow('selection');
  });
  it('rejects invalid values, duplicate selections, and cancellation', async () => {
    const source = await (await fixture()).save();
    for (const changes of [[], [{ id: '1:0', text: '' }], [{ id: '1:0', text: 'a'.repeat(2001) }], [{ id: '1:0', author: 'a'.repeat(101) }], [{ id: '1:0', author: 'two\nlines' }], [{ id: '1:0', text: 'bad\0text' }], [{ id: '1:3', remove: true }], [{ id: '1:0' }, { id: '1:0' }]]) await expect(updateExistingComments(source, changes)).rejects.toThrow();
    await expect(readExistingComments(source, () => { throw new Error('cancelled'); })).rejects.toThrow('cancelled');
  });
  it('caps imported notes, skips oversized content and rejects excessive annotation counts', async () => {
    const pdf = await fixture(), p = pdf.getPage(0); const first = p.node.Annots()!.lookup(0, PDFDict);
    for (let i = 0; i < 200; i++) p.node.addAnnot(pdf.context.register(first.clone(pdf.context)));
    first.set(n('Contents'), PDFString.of('a'.repeat(2001)));
    const read = await readExistingComments(await pdf.save()); expect(read.comments).toHaveLength(200); expect(read.skipped).toBe(3);
    const ref = p.node.Annots()!.get(0) as PDFRef; for (let i = 0; i < 10000; i++) p.node.addAnnot(ref);
    await expect(readExistingComments(await pdf.save())).rejects.toThrow('10,000');
  });
});
