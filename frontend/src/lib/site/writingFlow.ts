import type { WritingTaskDraft } from './types';

export type WritingService = 'all' | 'correction' | 'lesson' | 'opinion_drill' | 'typing_chat';
export type FullConfig = NonNullable<WritingTaskDraft['setConfig']>;
export type FullPart = 'task1' | 'task2';

export function serviceFor(kind: string): Exclude<WritingService, 'all'> {
  if (kind === 'chat' || kind === 'typing_chat') return 'typing_chat';
  if (kind === 'opinion_drill') return 'opinion_drill';
  if (kind === 'task1_teacher' || kind === 'task2_teacher' || kind === 'ai_teacher') return 'lesson';
  return 'correction';
}

export function shortEssay(kind: WritingTaskDraft['taskKind'], words: number) {
  if (kind === 'task1' || kind === 'full_t1') return words < 50 ? 'short1' : null;
  if (kind === 'task2' || kind === 'full_t2') return words < 100 ? 'short2' : null;
  return null;
}

export function submissionPath(draft: WritingTaskDraft, bank = false, mockId?: string) {
  const query = new URLSearchParams({ [bank ? 'bankId' : 'id']: draft.id });
  if (mockId) query.set('mockId', mockId);
  return '/writing/result?' + query;
}

export function fullDraft(draft: WritingTaskDraft, sid: string, setName: string, config: FullConfig): WritingTaskDraft {
  const first = draft.taskKind === 'task1';
  return {
    ...draft,
    id: (first ? 'ft1-' : 'ft2-') + sid,
    taskKind: first ? 'full_t1' : 'full_t2',
    setName,
    topic: setName + ' · ' + (first ? 'Task 1' : draft.topic),
    setConfig: { ...config, failed: undefined },
  };
}

export function targetCount(body: string, word: string) {
  if (!word.trim()) return 0;
  const escaped = word.trim().replace(/[.*+?^$\x7b\x7d()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+');
  return body.match(new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'giu'))?.length ?? 0;
}

export const prompts = {
  task1: [
    'The chart below shows the number of men and women in further education in Britain in three periods and whether they were studying full-time or part-time.',
    'The line graph below shows the changes in the amount and type of fast food consumed by Australian teenagers from 1975 to 2000.',
    'The maps below show the changes that took place in an Australian town called Burlot in 1990 and 2010.',
  ],
  task2: [
    'Some people think that governments should spend more money on public services rather than on the arts. To what extent do you agree or disagree?',
    'Some people believe that remote work greatly improves individual productivity. Do the advantages outweigh the disadvantages?',
    'Some people think that university education should be free for everyone. Discuss both views and give your opinion.',
  ],
};
