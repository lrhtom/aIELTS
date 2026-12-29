import type { WritingLessonRecord, WritingTaskDraft } from './types';

export type HistoryHeader = { id: number; title: string; skill?: string; service_type?: string; favorite?: boolean; favorited_at?: string };
export type HistoryStar = { hidden?: boolean; starred?: number };
export function starTime(row: HistoryHeader, state?: HistoryStar) {
  return state?.starred ?? (Date.parse(row.favorited_at ?? '') || (row.favorite ? 1 : 0));
}

export function orderRecords(a: { star: number; date: number }, b: { star: number; date: number }) {
  return b.star - a.star || b.date - a.date;
}

export function toggleRecord(item: { favorite?: boolean; favoritedAt?: number }) {
  item.favorite = !item.favorite;
  item.favoritedAt = item.favorite ? Date.now() : undefined;
}

export function lessonSetup(kind: 'task1' | 'task2') {
  return kind === 'task1' ? '/writing/task1-ai-teacher' : '/writing/ai-teacher';
}

export function lessonUrl(lesson: WritingLessonRecord) {
  return lessonSetup(lesson.kind) + (lesson.incomplete ? '?resume=' : '/lesson?record=') + encodeURIComponent(lesson.id);
}

function obj(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}
function text(value: unknown) {
  return typeof value === 'string' ? value.trim() : '';
}

export function coursePrompt(item: HistoryHeader, value: unknown) {
  if (item.service_type !== 'task1_teacher' && item.service_type !== 'task2_teacher') return null;
  const data = obj(value);
  const title = text(data.original_topic) || text(data.topic);
  if (!title) return null;
  const kind = item.service_type === 'task1_teacher' ? 'task1' as const : 'task2' as const;
  return { title, kind };
}

// Only reconstruct supported practice fields. In particular, never execute saved HTML or scripts.
export function historicalDraft(item: HistoryHeader, source: unknown): WritingTaskDraft | null {
  if (item.skill !== 'writing' && !item.service_type) return null;
  const data = obj(source);
  const mode = text(data.writingKind) || item.service_type;
  const chart = mode === 'chart' || (mode === 'correction' && data.task_type === 'task1');
  const drill = mode === 'opinion_drill';
  const chat = mode === 'typing_chat';
  if (!chart && !drill && !chat && mode !== 'task2' && mode !== 'correction') return null;
  const drillQuestions = drill && Array.isArray(data.questions)
    ? data.questions.map((q) => text(obj(q).prompt) || text(q)) : undefined;
  if (drill && (!drillQuestions?.length || drillQuestions.some((prompt) => !prompt))) return null;
  const prompt = text(data.prompt) || text(data.topic) || (drill ? drillQuestions?.[0] : '');
  if (!prompt) return null;
  return {
    id: crypto.randomUUID(), topic: item.title || prompt.slice(0, 80), prompt,
    taskKind: chart ? 'task1' : drill ? 'opinion_drill' : chat ? 'chat' : 'task2',
    subType: text(data.chartType) || text(data.taskType) || mode || 'manual',
    drillQuestions, drillAnswers: drill ? [] : undefined,
    chatTurns: chat ? [] : undefined,
    response: '', feedback: '', submittedAt: null, updatedAt: Date.now(), source: 'local',
  };
}
