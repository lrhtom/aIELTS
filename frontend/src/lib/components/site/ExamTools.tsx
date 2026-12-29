import { useEffect, useRef, useState } from 'react';
import { examText } from '../../i18n/exam';
import './ExamTools.css';

type DividerProps = {
  label: string;
  column: number;
  value: number;
  min: number;
  max: number;
  reversed?: boolean;
  onChange: (value: number) => void;
};

export function ExamDivider({ label, column, value, min, max, reversed, onChange }: DividerProps) {
  const drag = useRef<{ x: number; start: number; width: number } | null>(null);
  const direction = reversed ? -1 : 1;
  const setWidth = (next: number) => onChange(Math.max(min, Math.min(max, Math.round(next))));
  return (
    <div className="exam-divider" role="separator" tabIndex={0}
      aria-label={label} aria-orientation="vertical" aria-valuenow={value}
      aria-valuemin={min} aria-valuemax={max} style={{ gridColumn: column + ' / span 1' }}
      onPointerDown={(event) => {
        const grid = event.currentTarget.parentElement;
        if (!grid || event.button !== 0) return;
        const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
        const dictWidth = grid.querySelector('.vocabulary')?.clientWidth ?? 0;
        let width = grid.clientWidth;
        if (column === 2) width -= dictWidth + 2 * gap;
        else if (!dictWidth) width -= gap;
        if (width <= 0) return;
        drag.current = { x: event.clientX, start: value, width };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        if (!drag.current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
        const { start, width, x } = drag.current;
        setWidth(start + direction * 100 * (event.clientX - x) / width);
      }}
      onLostPointerCapture={() => { drag.current = null; }}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
        event.preventDefault();
        setWidth(value + direction * (event.key === 'ArrowRight' ? 2 : -2));
      }}
    />
  );
}

type SelectionInfo = { range: Range; x: number; y: number; overlap: Range[] };

// CSS highlights never mutate the React-owned question text or editable answer fields.
type UnderlineProps = {
  selector: string;
  hasMark?: (range: Range) => boolean;
  onMark?: (range: Range) => boolean;
};
export function ExamUnderline({ selector, hasMark, onMark }: UnderlineProps) {
  const [selection, setSelection] = useState<SelectionInfo | null>(null);
  const lines = useRef<Range[]>([]);
  useEffect(() => {
    if (!onMark && (typeof Highlight === 'undefined' || !globalThis.CSS?.highlights)) return;
    function clear() { setSelection(null); }
    function capture() {
      const current = window.getSelection();
      const root = document.querySelector(selector);
      if (!root || !current?.rangeCount || current.isCollapsed || !current.toString().trim() ||
          !root.contains(current.anchorNode) || !root.contains(current.focusNode)) return clear();
      const range = current.getRangeAt(0).cloneRange();
      const rect = range.getBoundingClientRect();
      if (!rect.width || !rect.height) return clear();
      const overlap = lines.current.filter((line) =>
        range.compareBoundaryPoints(Range.END_TO_START, line) < 0 &&
        range.compareBoundaryPoints(Range.START_TO_END, line) > 0,
      );
      setSelection({
        range, overlap,
        x: Math.max(6, Math.min(window.innerWidth - 168, rect.left)),
        y: rect.top > 54 ? rect.top - 42 : rect.bottom + 6,
      });
    }
    document.addEventListener('selectionchange', capture);
    document.addEventListener('scroll', clear, true);
    return () => {
      document.removeEventListener('selectionchange', capture);
      document.removeEventListener('scroll', clear, true);
      globalThis.CSS?.highlights?.delete('aielts-underline');
    };
  }, [selector]);

  if (!selection) return null;
  return (
    <button className="site-btn sm exam-underline" style={{ left: selection.x, top: selection.y }}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        const { range, overlap } = selection;
        if (onMark?.(range)) {
          setSelection(null);
          window.getSelection()?.removeAllRanges();
          return;
        }
        if (typeof Highlight === 'undefined' || !globalThis.CSS?.highlights) return;
        lines.current = overlap.length
          ? lines.current.filter((line) => !overlap.includes(line))
          : [...lines.current, range];
        CSS.highlights.set('aielts-underline', new Highlight(...lines.current));
        setSelection(null);
        window.getSelection()?.removeAllRanges();
      }}>
      <u>U</u> {selection.overlap.length || hasMark?.(selection.range) ? examText.value.removeUnderline : examText.value.underline}
    </button>
  );
}
