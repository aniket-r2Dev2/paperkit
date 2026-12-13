import { useRef, useState, type PointerEvent } from 'react';
import { maxStrokePoints, normalizeFreehand, type FreehandStroke, type StrokePoint } from '../utils/editorMarkup';

export default function FreehandLayer({ onFinish, onCancel }: {
  onFinish: (stroke: FreehandStroke) => void;
  onCancel: () => void;
}) {
  const gesture = useRef<{ pointer: number; points: StrokePoint[] }>();
  const [draft, setDraft] = useState<StrokePoint[]>([]);

  function point(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect();
    const percent = (value: number, start: number, size: number) => Math.max(0, Math.min(100, (value - start) * 100 / size));
    return { x: percent(event.clientX, bounds.left, bounds.width), y: percent(event.clientY, bounds.top, bounds.height) };
  }

  function record(event: PointerEvent<HTMLDivElement>, finish = false) {
    const current = gesture.current;
    if (!current || current.pointer !== event.pointerId) return;
    const next = point(event);
    const last = current.points[current.points.length - 1];
    if (Math.hypot(next.x - last.x, next.y - last.y) >= (finish ? 0.03 : 0.18)) {
      if (current.points.length === maxStrokePoints) {
        current.points = current.points.filter((_, index) => index % 2 === 0);
      }
      current.points.push(next);
    }
    return current.points;
  }

  function clear() {
    gesture.current = undefined;
    setDraft([]);
  }

  return <div className="editor-freehand-layer" role="region" aria-label="Freehand drawing area" tabIndex={0}
    onKeyDown={event => {
      if (event.key === 'Escape') { event.preventDefault(); clear(); onCancel(); }
    }}
    onPointerDown={event => {
      if (event.button !== 0 || !event.isPrimary || gesture.current) return;
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      const start = point(event);
      gesture.current = { pointer: event.pointerId, points: [start] };
      setDraft([start]);
      event.currentTarget.setPointerCapture(event.pointerId);
    }}
    onPointerMove={event => {
      const points = record(event);
      if (points) setDraft(points.slice());
    }}
    onPointerUp={event => {
      const points = record(event, true);
      if (!points) return;
      clear();
      const stroke = normalizeFreehand(points);
      if (stroke) onFinish(stroke);
    }}
    onPointerCancel={clear}
    onLostPointerCapture={clear}>
    {draft.length > 1 && <svg aria-hidden="true" className="editor-freehand-draft" viewBox="0 0 100 100" preserveAspectRatio="none">
      <polyline points={draft.map(({ x, y }) => `${x},${y}`).join(' ')} vectorEffect="non-scaling-stroke"/>
    </svg>}
  </div>;
}
