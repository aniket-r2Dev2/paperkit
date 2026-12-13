import { BlendMode, LineCapStyle, LineJoinStyle, popGraphicsState, pushGraphicsState, rgb, setLineJoin, type PDFPage, type Rotation } from 'pdf-lib';
import type { EditorBox } from './editorGeometry';

export const markupLabels = {
  rectangle: 'Rectangle', ellipse: 'Ellipse', highlight: 'Highlight', strike: 'Strike-through',
  underline: 'Underline', line: 'Line', arrow: 'Arrow', whiteout: 'Whiteout', freehand: 'Freehand',
};
export const strokeDirections = {
  right: 'Right', left: 'Left', down: 'Down', up: 'Up',
  'down-right': 'Down right', 'down-left': 'Down left', 'up-right': 'Up right', 'up-left': 'Up left',
};
const endpoints = {
  right: [[0, 0.5], [1, 0.5]], left: [[1, 0.5], [0, 0.5]],
  down: [[0.5, 0], [0.5, 1]], up: [[0.5, 1], [0.5, 0]],
  'down-right': [[0, 0], [1, 1]], 'down-left': [[1, 0], [0, 1]],
  'up-right': [[0, 1], [1, 0]], 'up-left': [[1, 1], [0, 0]],
} as const;
export const maxStrokePoints = 512;
export type MarkupKind = keyof typeof markupLabels;
export type StrokeDirection = keyof typeof strokeDirections;
export type StrokePoint = { x: number; y: number };
export type FreehandStroke = EditorBox & { points: StrokePoint[] };
type Paint = { color: string; opacity: number; thickness: number };
export type MarkupStyle = { kind: 'whiteout' } | (Paint & (
  { kind: 'rectangle' | 'ellipse'; fillColor?: string }
  | { kind: 'highlight' | 'strike' | 'underline' }
  | { kind: 'line' | 'arrow'; direction?: StrokeDirection }
  | { kind: 'freehand'; points: StrokePoint[] }
));
type Placement = EditorBox & { rotate: Rotation };

export function normalizeFreehand(points: StrokePoint[]): FreehandStroke | undefined {
  if (points.length < 2 || points.length > maxStrokePoints
    || points.some(({ x, y }) => ![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 100))) return;
  const xs = points.map(point => point.x);
  const ys = points.map(point => point.y);
  const left = Math.min(...xs), right = Math.max(...xs);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  if (Math.hypot(right - left, bottom - top) < 0.3) return;
  // Give nearly horizontal or vertical marks enough box area to select and resize.
  const paddingX = Math.max(0.25, (2 - (right - left)) / 2);
  const paddingY = Math.max(0.25, (2 - (bottom - top)) / 2);
  const x = Math.max(0, left - paddingX), y = Math.max(0, top - paddingY);
  const width = Math.min(100 - x, right + paddingX - x);
  const height = Math.min(100 - y, bottom + paddingY - y);
  return { x, y, width, height, points: points.map(point => ({ x: (point.x - x) / width, y: (point.y - y) / height })) };
}

function parseColor(hex: string) {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error('Choose a valid markup color.');
  return rgb(parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255);
}

function path(points: StrokePoint[]) {
  return points.map(({ x, y }, index) => `${index === 0 ? 'M' : 'L'} ${x.toFixed(4)} ${y.toFixed(4)}`).join(' ');
}

export function drawEditorMarkup(page: PDFPage, box: Placement, item: MarkupStyle) {
  if (item.kind === 'whiteout') {
    page.drawRectangle({ ...box, color: rgb(1, 1, 1), opacity: 1, borderWidth: 0, blendMode: BlendMode.Normal });
    return;
  }

  const { kind, opacity, thickness } = item;
  if (!Number.isFinite(opacity) || opacity < 0.05 || opacity > 1 || !Number.isFinite(thickness) || thickness < 0.5 || thickness > 12) {
    throw new Error('Choose a valid color, opacity from 0.05 to 1, and line thickness from 0.5 to 12 pt.');
  }
  const color = parseColor(item.color);
  if (kind === 'highlight') {
    page.drawRectangle({ ...box, color, opacity, borderWidth: 0, blendMode: BlendMode.Multiply });
    return;
  }
  if (thickness >= Math.min(box.width, box.height) && kind !== 'freehand') {
    throw new Error('Enlarge the markup box or reduce line thickness.');
  }

  const inset = thickness / 2;
  const radians = box.rotate.angle * Math.PI / 180;
  const point = (x: number, y: number) => ({
    x: box.x + x * Math.cos(radians) - y * Math.sin(radians),
    y: box.y + x * Math.sin(radians) + y * Math.cos(radians),
  });

  if (kind === 'rectangle' || kind === 'ellipse') {
    const paint = {
      rotate: box.rotate, borderColor: color, borderWidth: thickness, borderOpacity: opacity,
      color: item.fillColor === undefined ? undefined : parseColor(item.fillColor), opacity,
    };
    if (kind === 'rectangle') {
      page.drawRectangle({ ...point(inset, inset), width: box.width - thickness, height: box.height - thickness, ...paint });
    } else {
      page.drawEllipse({ ...point(box.width / 2, box.height / 2), xScale: (box.width - thickness) / 2, yScale: (box.height - thickness) / 2, ...paint });
    }
    return;
  }

  if (kind === 'strike' || kind === 'underline') {
    const y = kind === 'strike' ? box.height / 2 : inset;
    page.drawLine({ start: point(inset, y), end: point(box.width - inset, y), thickness, color, opacity });
    return;
  }

  const strokeOrigin = point(0, box.height);
  const paint = { ...strokeOrigin, rotate: box.rotate, borderColor: color, borderWidth: thickness, borderOpacity: opacity, borderLineCap: LineCapStyle.Round };
  if (kind === 'freehand') {
    if (!Array.isArray(item.points) || item.points.length < 2 || item.points.length > maxStrokePoints
      || item.points.some(({ x, y }) => ![x, y].every(value => Number.isFinite(value) && value >= 0 && value <= 1))) {
      throw new Error('Draw a freehand stroke using valid points.');
    }
    const drawPoints = item.points.map(({ x, y }) => ({ x: box.width * x, y: box.height * y }));
    page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
    page.drawSvgPath(path(drawPoints), paint);
    page.pushOperators(popGraphicsState());
    return;
  }

  if (item.kind !== 'line' && item.kind !== 'arrow') throw new Error('Choose a supported markup type.');
  const direction = item.direction ?? 'right';
  if (!Object.hasOwn(endpoints, direction)) throw new Error('Choose a valid line direction.');
  const [[fromX, fromY], [toX, toY]] = endpoints[direction];
  const start = { x: inset + (box.width - thickness) * fromX, y: inset + (box.height - thickness) * fromY };
  const end = { x: inset + (box.width - thickness) * toX, y: inset + (box.height - thickness) * toY };
  if (kind === 'line') {
    page.drawSvgPath(path([start, end]), paint);
    return;
  }

  const dx = end.x - start.x, dy = end.y - start.y;
  const distance = Math.hypot(dx, dy);
  const length = Math.min(distance / 3, Math.min(box.width, box.height) / 2, Math.max(8, thickness * 3));
  const back = { x: end.x - dx / distance * length, y: end.y - dy / distance * length };
  const wing = { x: -dy / distance * length / 2, y: dx / distance * length / 2 };
  const clampWing = (x: number, y: number) => ({
    x: Math.max(inset, Math.min(box.width - inset, x)),
    y: Math.max(inset, Math.min(box.height - inset, y)),
  });
  const first = clampWing(back.x + wing.x, back.y + wing.y);
  const second = clampWing(back.x - wing.x, back.y - wing.y);
  page.pushOperators(pushGraphicsState(), setLineJoin(LineJoinStyle.Round));
  page.drawSvgPath(`${path([start, end])} ${path([first, end, second])}`, paint);
  page.pushOperators(popGraphicsState());
}
