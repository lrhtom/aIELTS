import type { ReadingMark } from '../../site/readingMarks';
import * as View from '../../react/view';
import './ExamMarkedText.css';

export function targetWords(vocabulary: string | undefined, paragraphs: { text: string }[]) {
  const words = new Set<string>();
  for (const line of (vocabulary ?? '').split(/\r?\n/)) {
    const [term = ''] = line.split(/\s+-\s+/);
    for (const word of term.split(/[,，;；]/)) if (word.trim()) words.add(word.trim());
  }
  for (const paragraph of paragraphs) {
    for (const match of paragraph.text.matchAll(/\*\*(.+?)\*\*/g)) words.add(match[1]!.trim());
  }
  return [...words].filter(Boolean);
}

export function plainPassage(text: string) {
  return text.replace(/\*\*(.+?)\*\*/g, '$1');
}

// Match literal text from the Workflow and user selections without interpreting HTML or regular expressions.
function highlightRanges(text: string, values: ReadingMark[], wholeWords: boolean, paragraph?: number) {
  const source = text.toLowerCase();
  const ranges: { start: number; end: number }[] = [];
  for (const value of values) {
    if (typeof value !== 'string') {
      if (
        value &&
        value.paragraph === paragraph &&
        value.start >= 0 &&
        value.end <= text.length &&
        value.start < value.end &&
        text.slice(value.start, value.end) === value.text
      )
        ranges.push(value);
      continue;
    }
    const term = value.trim().toLowerCase();
    if (!term) continue;
    for (let start = source.indexOf(term); start >= 0; start = source.indexOf(term, start + term.length)) {
      const end = start + term.length;
      if (wholeWords && (/[a-z0-9]/.test(source[start - 1] ?? '') || /[a-z0-9]/.test(source[end] ?? '')))
        continue;
      ranges.push({ start, end });
    }
  }
  return ranges.sort((a, b) => a.start - b.start || b.end - a.end);
}

type ViewProps = {
  text: string;
  highlights: ReadingMark[];
  paragraph?: number;
  underlines?: ReadingMark[];
  targets?: string[];
};
const ExamMarkedText = View.component<ViewProps>(function ExamMarkedText(input) {
  const text = View.prop(input, 'text');
  const paragraph = View.prop(input, 'paragraph');
  const highlights = View.prop(input, 'highlights');
  const underlines = View.prop(input, 'underlines');
  const targets = View.prop(input, 'targets');
  const spans = View.computed(() => {
    const source = plainPassage(text.value);
    const lines = highlightRanges(source, underlines.value ?? [], false, paragraph.value);
    const manual = highlightRanges(source, highlights.value, false, paragraph.value);
    const auto = highlightRanges(source, targets.value ?? [], true);
    const cuts = [
      ...new Set([
        0,
        source.length,
        ...[...lines, ...manual, ...auto].flatMap((range) => [range.start, range.end]),
      ]),
    ].sort((a, b) => a - b);
    return cuts.slice(1).map((end, i) => {
      const start = cuts[i]!;
      const covers = (span: { start: number; end: number }) => span.start <= start && span.end >= end;
      const text = source.slice(start, end);
      const segment = manual.some(covers) ? (
        <mark className="view-exammarkedtext">{text}</mark>
      ) : auto.some(covers) ? (
        <strong className="exam-target-word">{text}</strong>
      ) : (
        text
      );
      return lines.some(covers) ? (
        <u key={start}>{segment}</u>
      ) : (
        <View.Fragment key={start}>{segment}</View.Fragment>
      );
    });
  });
  return () => <>{spans.value}</>;
});
export default ExamMarkedText;
