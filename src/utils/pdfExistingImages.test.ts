import { describe, expect, it } from 'vitest';
import { PDFBool, PDFDocument, PDFName, PDFStream, degrees } from 'pdf-lib';
import { readExistingImages, replaceExistingImages } from './pdfExistingImages';

const png = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAGCAIAAABxZ0isAAAAFElEQVR4nGOUq/jAgA0wYRWlkwQA5MABkrnK06oAAAAASUVORK5CYII='), char => char.charCodeAt(0));
const jpg = Uint8Array.from(atob('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDABALDA4MChAODQ4SERATGCgaGBYWGDEjJR0oOjM9PDkzODdASFxOQERXRTc4UG1RV19iZ2hnPk1xeXBkeFxlZ2P/2wBDARESEhgVGC8aGi9jQjhCY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2P/wAARCAAEAAYDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAP/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAABQb/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCYApVv/9k='), char => char.charCodeAt(0));
const active = () => {};

async function fixture(rotation = 0) {
  const document = await PDFDocument.create();
  const page = document.addPage([400, 600]);
  page.setCropBox(20, 30, 300, 500);
  page.setRotation(degrees(rotation));
  const image = await document.embedPng(png);
  page.drawImage(image, { x: 50, y: 80, width: 60, height: 100 });
  page.drawImage(image, { x: 170, y: 230, width: 80, height: 100 });
  page.drawText('Preserved PDF content');
  const sharedPage = document.addPage([400, 600]);
  for (const key of [PDFName.of('Contents'), PDFName.of('Resources')]) sharedPage.node.set(key, page.node.get(key)!);
  return document.save();
}

describe('editing original PDF images', () => {
  it.each([
    [0, { x: 10, y: 70, width: 20, height: 20 }],
    [90, { x: 10, y: 10, width: 20, height: 20 }],
    [180, { x: 70, y: 10, width: 20, height: 20 }],
    [270, { x: 70, y: 70, width: 20, height: 20 }],
  ])('maps image positions on a cropped page rotated %i degrees', async (rotation, expected) => {
    const [first] = await readExistingImages(await fixture(rotation), active);
    for (const key of ['x', 'y', 'width', 'height'] as const) expect(first.box[key]).toBeCloseTo(expected[key]);
  });

  it('replaces one placement and removes another while preserving a page with shared contents and resources', async () => {
    const source = await fixture();
    const [first, second, ...shared] = await readExistingImages(source, active);
    const changed = await replaceExistingImages(source, {
      [first.id]: { kind: 'replace', format: 'jpg', bytes: jpg },
      [second.id]: { kind: 'remove' },
    }, active);
    const [replacement, ...untouched] = await readExistingImages(changed, active);
    expect(replacement).toMatchObject({ page: 1, width: 6, height: 4, box: first.box });
    expect(untouched).toEqual(shared);
    expect((await PDFDocument.load(changed)).getPageCount()).toBe(2);
  });

  it('removes every draw from an affected page and refuses an invalid placement id', async () => {
    const source = await fixture();
    const images = await readExistingImages(source, active);
    const changes = Object.fromEntries(images.filter(image => image.page === 1).map(image => [image.id, { kind: 'remove' as const }]));
    const result = await replaceExistingImages(source, changes, active);
    expect(await readExistingImages(result, active)).toEqual(images.filter(image => image.page === 2));
    await expect(replaceExistingImages(source, { '1:0:99': { kind: 'remove' } }, active)).rejects.toThrow(/safely matched/);
  });

  it('leaves stencil image masks outside the editable image list', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    const image = await pdf.embedPng(png);
    page.drawImage(image, { x: 10, y: 10 });
    await image.embed();
    const stream = pdf.context.lookup(image.ref, PDFStream);
    stream.dict.set(PDFName.of('ImageMask'), pdf.context.register(PDFBool.True));
    expect(await readExistingImages(await pdf.save(), active)).toEqual([]);
  });

  it('ignores inline image data rather than interpreting bytes as operators', async () => {
    const pdf = await PDFDocument.create();
    const page = pdf.addPage();
    const image = await pdf.embedPng(png);
    page.drawImage(image, { x: 10, y: 10 });
    page.node.addContentStream(pdf.context.register(pdf.context.flateStream('BI /W 1 /H 1 /BPC 8 /CS /G ID x EI')));
    expect(await readExistingImages(await pdf.save(), active)).toEqual([]);
  });
});
