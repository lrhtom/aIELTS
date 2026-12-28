import data from './catalog/papers.json';
import { copyPractice } from './bank';
import type { ExtendedSiteState, ListeningSectionData, ReadingPassageData } from './types';

export type PaperSkill = 'reading' | 'listening';

export const papers = data as {
  reading: { title: string; parts: ReadingPassageData[] };
  listening: { title: string; parts: ListeningSectionData[] };
};

export function startPaper(state: ExtendedSiteState, skill: PaperSkill) {
  const paperId = crypto.randomUUID();
  const createdAt = Date.now();
  function duplicate<T extends ReadingPassageData | ListeningSectionData>(part: T) {
    return { ...copyPractice(part), paperId, createdAt, source: 'local' as const };
  }
  if (skill === 'reading') {
    state.readingPassages.unshift(...papers.reading.parts.map(duplicate));
  } else {
    state.listeningSections.unshift(...papers.listening.parts.map(duplicate));
  }
  return '/' + skill + '?bankId=' + paperId;
}
