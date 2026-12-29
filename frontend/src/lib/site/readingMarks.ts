// Older accounts used snippets without coordinates. Keep rendering those
// records, but always give new marks exact offsets in the visible paragraph.
export type ReadingMark = string | PassageRange;
export type PassageRange = { paragraph: number; start: number; end: number; text: string };

export function selectionRanges(article: HTMLElement, range: Range) {
  const results: PassageRange[] = [];
  for (const element of article.querySelectorAll<HTMLElement>('[data-reading-paragraph]')) {
    if (!range.intersectsNode(element)) continue;
    const paragraph = Number(element.dataset.readingParagraph);
    const prefix = document.createRange();
    prefix.selectNodeContents(element);
    function offset(node: Node, pos: number, fallback: number) {
      if (!element.contains(node)) return fallback;
      prefix.setEnd(node, pos);
      return prefix.toString().length;
    }
    const source = element.textContent ?? '';
    const left = offset(range.startContainer, range.startOffset, 0);
    const right = offset(range.endContainer, range.endOffset, source.length);
    const raw = source.slice(left, right);
    const text = raw.trim();
    if (!text || !Number.isInteger(paragraph)) continue;
    const start = left + raw.indexOf(text);
    results.push({ paragraph, start, end: start + text.length, text });
  }
  return results;
}

export function intersectsMark(mark: ReadingMark, selected: PassageRange) {
  if (typeof mark === 'string') return mark === selected.text;
  return mark.paragraph === selected.paragraph && mark.end > selected.start && selected.end > mark.start;
}

export function toggleRanges(existing: ReadingMark[], selected: PassageRange[], remove = true) {
  const keep = existing.filter((mark) => !selected.some((range) => intersectsMark(mark, range)));
  if (remove && keep.length < existing.length) return keep;
  const additions = selected.filter(
    (range) =>
      !existing.some((mark) =>
        typeof mark === 'string'
          ? mark === range.text
          : mark.paragraph === range.paragraph && mark.start === range.start && mark.end === range.end,
      ),
  );
  return [...existing, ...additions];
}
