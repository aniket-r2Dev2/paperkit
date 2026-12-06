export type EditorBox = { x: number; y: number; width: number; height: number };
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
export function transformEditorBox(box: EditorBox, dx: number, dy: number, resize = false): EditorBox {
  if (![box.x, box.y, box.width, box.height, dx, dy].every(Number.isFinite) || box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0 || box.x + box.width > 100 || box.y + box.height > 100) return box;
  if (resize) return { ...box, width: clamp(box.width + dx, 0.1, 100 - box.x), height: clamp(box.height + dy, 0.1, 100 - box.y) };
  return { ...box, x: clamp(box.x + dx, 0, 100 - box.width), y: clamp(box.y + dy, 0, 100 - box.height) };
}
