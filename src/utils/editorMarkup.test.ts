import { expect, it } from 'vitest';
import { PDFDocument } from 'pdf-lib';
import { editPdf, type EditorItem } from './pdfEditor';
import { maxStrokePoints, normalizeFreehand } from './editorMarkup';

it('gives a straight or edge-to-edge stroke a selectable box without moving its endpoints', () => {
  const original = [{ x: 0, y: 99 }, { x: 60, y: 99 }, { x: 100, y: 99 }];
  const stroke = normalizeFreehand(original)!;
  expect(stroke.height).toBeGreaterThan(0);
  expect(stroke.x).toBe(0);
  expect(stroke.width).toBe(100);
  for (const [i, point] of stroke.points.entries()) {
    expect(stroke.x + point.x * stroke.width).toBeCloseTo(original[i].x);
    expect(stroke.y + point.y * stroke.height).toBeCloseTo(original[i].y);
  }
  expect(normalizeFreehand([{ x: 10, y: 10 }, { x: 10.1, y: 10.1 }])).toBeUndefined();
});

it('rejects invalid stroke points and an unknown arrow direction before export', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage();
  const source = await pdf.save();
  const box = { id: 1, page: 1, x: 10, y: 10, width: 30, height: 20, thickness: 2, color: '#1956b5', opacity: 1 };
  const invalidStroke: EditorItem = { ...box, kind: 'freehand', points: [{ x: 0, y: 0 }, { x: 2, y: 1 }] };
  await expect(editPdf(source, [invalidStroke])).rejects.toThrow(/valid points/);
  await expect(editPdf(source, [{ ...invalidStroke, points: Array.from({ length: maxStrokePoints + 1 }, () => ({ x: 0, y: 0 })) }])).rejects.toThrow(/valid points/);
  const invalidArrow = { ...box, kind: 'arrow', direction: 'invalid' } as unknown as EditorItem;
  await expect(editPdf(source, [invalidArrow])).rejects.toThrow(/valid line direction/);
});
