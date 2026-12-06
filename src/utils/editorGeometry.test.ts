import { describe, it, expect } from 'vitest';
import { transformEditorBox } from './editorGeometry';
const box = { x: 10, y: 20, width: 40, height: 30 };
describe('visual editor geometry', () => {
  it('moves within the visible page without changing size', () => {
    expect(transformEditorBox(box, 5, -10)).toEqual({ ...box, x: 15, y: 10 });
    expect(transformEditorBox(box, 200, -200)).toEqual({ ...box, x: 60, y: 0 });
  });
  it('resizes without crossing the page boundary or becoming zero-sized', () => {
    expect(transformEditorBox(box, 200, -200, true)).toEqual({ ...box, width: 90, height: 0.1 });
    expect(transformEditorBox(box, 5, 10, true)).toEqual({ ...box, width: 45, height: 40 });
  });
  it('does not propagate invalid geometry or non-finite pointer movement', () => {
    expect(transformEditorBox(box, NaN, 1)).toBe(box);
    const invalid = { ...box, x: 99 };
    expect(transformEditorBox(invalid, 1, 1)).toBe(invalid);
  });
});
