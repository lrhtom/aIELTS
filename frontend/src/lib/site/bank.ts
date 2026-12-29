import type { ExtendedSiteState, ListeningSectionData, ReadingPassageData, WritingTaskDraft } from './types';

type Practice = ReadingPassageData | ListeningSectionData;
type Query = Record<string, string>;

// Section numbers identify positions in a paper. Many attempts can have the same number.
export function practiceId(part: Practice): string {
  return part.id ?? ('number' in part ? String(part.number) : '');
}

export function practiceParts<T extends Practice>(parts: T[], query: Query): T[] {
  if (query.bankId !== undefined) {
    return parts.filter((part) => (part.paperId ?? practiceId(part)) === query.bankId);
  }
  const paper = parts.filter((part) => !part.copyOf && part.source !== 'workflow');
  if (query.part !== undefined) {
    const index = Number(query.part) - 1;
    const part = Number.isInteger(index) && index >= 0 ? paper[index] : undefined;
    return part ? [part] : [];
  }
  if (query.mode !== 'single') return paper;
  const match = paper.find((part) => !query.type || part.questions.some((q) => q.type === query.type));
  return match ? [match] : [];
}

export function practicePath(path: string, query: Query): string {
  const params = new URLSearchParams();
  for (const key of ['bankId', 'mode', 'type', 'mockId', 'part']) {
    if (query[key] !== undefined) params.set(key, query[key]);
  }
  return params.size ? path + '?' + params : path;
}

export function resetPractice(part: Practice, state: ExtendedSiteState) {
  const answers = 'number' in part ? state.listeningAnswers : state.readingAnswers;
  for (const q of part.questions) delete answers[q.id];
  if ('paragraphs' in part){delete state.readingHighlights[part.id];if(state.readingUnderlines)delete state.readingUnderlines[part.id]}
  part.submitted = false;
  delete part.elapsedSeconds;
}

// Upgrade old local records once. Only answered parts can be attributed to the old global submission.
export function normalizePractice(state: ExtendedSiteState) {
  for (const passage of state.readingPassages) {
    passage.submitted ??= state.readingSubmitted && passage.questions.some((q) => state.readingAnswers[q.id]?.trim());
    if (!passage.source && !passage.copyOf && !passage.id.startsWith('rd-p')) passage.source = 'workflow';
  }
  for (const section of state.listeningSections) {
    section.submitted ??= state.listeningSubmitted && section.questions.some((q) => state.listeningAnswers[q.id]?.trim());
    if (!section.id && section.title.startsWith('Workflow ·')) {
      section.id = crypto.randomUUID();
      section.source = 'workflow';
    }
  }
  state.readingSubmitted = false;
  state.listeningSubmitted = false;
}

export function copyPractice<T extends Practice>(snapshot: T): T {
  const copy = structuredClone(snapshot);
  copy.copyOf = practiceId(snapshot);
  copy.id = crypto.randomUUID();
  copy.submitted = false;
  delete copy.elapsedSeconds;
  copy.createdAt = Date.now();
  for (const question of copy.questions) question.id = crypto.randomUUID();
  return copy;
}

export function copyPaper<T extends Practice>(parts: T[]): T[] {
  const paperId = crypto.randomUUID();
  const createdAt = Date.now();
  return parts.map((part) => ({ ...copyPractice(part), paperId, createdAt }));
}

export function writingPath(draft: WritingTaskDraft, edit = false, fromBank = true): string {
  const params = new URLSearchParams({ [fromBank ? 'bankId' : 'id']: draft.id });
  if (draft.taskKind === 'chat') return '/writing/chat?' + params;
  if (draft.taskKind === 'opinion_drill') return '/writing/task2/opinion-drill/doing?' + params;
  if (!edit && (draft.feedback || draft.submittedAt)) return '/writing/correction?' + params;
  if (draft.taskKind === 'task1' || draft.taskKind === 'full_t1') {
    params.set('type', draft.subType);
    return '/writing/chart/doing?' + params;
  }
  return '/writing/task2/doing?' + params;
}
