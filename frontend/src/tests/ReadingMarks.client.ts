import { expect, it } from 'vitest';
import { selectionRanges, toggleRanges } from '../lib/site/readingMarks';

it('marks the selected occurrence through nested markup and restores paragraph offsets', () => {
  const article = document.createElement('article');
  article.innerHTML = '<p data-reading-paragraph="0">echo <strong>echo</strong> </p><p data-reading-paragraph="1"> echo again</p>';
  const range = document.createRange();
  range.setStart(article.querySelector('strong')!.firstChild!, 0);
  range.setEnd(article.lastChild!.firstChild!, 5);
  const selected = selectionRanges(article, range);
  expect(selected).toEqual([
    { paragraph: 0, start: 5, end: 9, text: 'echo' },
    { paragraph: 1, start: 1, end: 5, text: 'echo' },
  ]);
  const saved = JSON.parse(JSON.stringify(toggleRanges([], selected)));
  expect(toggleRanges(saved, [selected[0]!])).toEqual([selected[1]]);
  expect(toggleRanges(['echo'], selected)).toEqual([]);
});
