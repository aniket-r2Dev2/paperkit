import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  maxTextMarkupQuads, type TextMarkupKind, type TextMarkupQuad,
} from '../utils/pdfTextMarkup';

export type EditorTextLayer = {
  element: HTMLDivElement;
  spans: HTMLElement[];
  width: number;
  height: number;
  rotation: number;
  page: number;
};

function currentRange(element: HTMLElement) {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount !== 1) return;
  const range = selection.getRangeAt(0);
  if (element.contains(range.startContainer) && element.contains(range.endContainer)) return range;
}

const cornerOrder = [
  [0, 1, 2, 3], [1, 3, 0, 2], [3, 2, 1, 0], [2, 0, 3, 1],
];

function selectionQuads(range: Range, layer: EditorTextLayer, bounds: DOMRect) {
  const quads: TextMarkupQuad[] = [];
  const percent = (n: number, origin: number, extent: number) => Math.min(100, Math.max(0, (n - origin) * 100 / extent));
  for (const span of layer.spans) {
    if (!span.isConnected || !range.intersectsNode(span)) continue;
    const part = document.createRange();
    part.selectNodeContents(span);
    if (part.compareBoundaryPoints(Range.START_TO_START, range) < 0) part.setStart(range.startContainer, range.startOffset);
    if (part.compareBoundaryPoints(Range.END_TO_END, range) > 0) part.setEnd(range.endContainer, range.endOffset);
    if (!part.toString().trim()) continue;

    // The browser supplies axis-aligned rectangles. The text transform supplies
    // the reading direction, including when the page itself is rotated.
    const matrix = new DOMMatrixReadOnly(span.style.transform || undefined);
    const angle = Math.atan2(matrix.b, matrix.a) * 180 / Math.PI + layer.rotation;
    const quarter = Math.round(angle / 90);
    if (Math.abs(angle - quarter * 90) > 0.1) throw new Error('Select text oriented at a right angle to the page.');
    const order = cornerOrder[((quarter % 4) + 4) % 4];

    for (const rect of part.getClientRects()) {
      if (rect.width < 0.25 || rect.height < 0.25) continue;
      const left = percent(rect.left, bounds.left, bounds.width), right = percent(rect.right, bounds.left, bounds.width);
      const top = percent(rect.top, bounds.top, bounds.height), bottom = percent(rect.bottom, bounds.top, bounds.height);
      if (left >= right || top >= bottom) continue;
      const corners = [[left, top], [right, top], [left, bottom], [right, bottom]];
      quads.push(order.flatMap(index => corners[index]) as TextMarkupQuad);
      if (quads.length > maxTextMarkupQuads) throw new Error('Select a shorter passage and apply markup in smaller sections.');
    }
  }
  return quads;
}

export default function EditorTextMarkup({ sheet, layer, onApply }: {
  sheet: HTMLDivElement;
  layer: EditorTextLayer;
  onApply: (kind: TextMarkupKind, quads: TextMarkupQuad[]) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [hasSelection, setHasSelection] = useState(false);
  const [message, setMessage] = useState('');

  useEffect(() => {
    const target = host.current!;
    target.replaceChildren(layer.element);
    function position() {
      const { width, height } = target.getBoundingClientRect();
      const turned = layer.rotation % 180 !== 0;
      const xOffset = layer.rotation === 90 || layer.rotation === 180 ? width : 0;
      const yOffset = layer.rotation === 180 || layer.rotation === 270 ? height : 0;
      layer.element.style.transform = `translate(${xOffset}px, ${yOffset}px) scale(${width / (turned ? layer.height : layer.width)}, ${height / (turned ? layer.width : layer.height)}) rotate(${layer.rotation}deg)`;
    }
    const observer = new ResizeObserver(position);
    observer.observe(target);
    position();
    const selectionChanged = () => setHasSelection(!!currentRange(layer.element));
    document.addEventListener('selectionchange', selectionChanged);
    setHasSelection(false);
    setMessage('');
    return () => {
      document.removeEventListener('selectionchange', selectionChanged);
      observer.disconnect();
      if (currentRange(layer.element)) window.getSelection()?.removeAllRanges();
      target.replaceChildren();
    };
  }, [layer]);

  function apply(kind: TextMarkupKind) {
    if (!host.current) return;
    const range = currentRange(layer.element);
    if (!range) return;
    try {
      const quads = selectionQuads(range, layer, host.current.getBoundingClientRect());
      if (!quads.length) throw new Error('Select a visible passage on the current page.');
      window.getSelection()?.removeAllRanges();
      onApply(kind, quads);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not mark up the selected text.');
    }
  }

  return <>
    {createPortal(<div ref={host} className="editor-text-markup-host" role="region" aria-label="Selectable PDF text"/>, sheet)}
    <div className="option-row" role="group" aria-label="Apply text markup">
      {(Object.entries({ highlight: 'Highlight selection', underline: 'Underline selection', strike: 'Strike through selection' }) as [TextMarkupKind, string][])
        .map(([kind, label]) => <button key={kind} type="button" disabled={!hasSelection}
          onPointerDown={event => event.preventDefault()} onClick={() => apply(kind)}>{label}</button>)}
    </div>
    <p className="inline-help" aria-live="polite">
      {message || (layer.spans.some(span => layer.element.contains(span)) ? 'Select words on this page, then choose a markup action.' : 'This page has no selectable text.')}
    </p>
  </>;
}
