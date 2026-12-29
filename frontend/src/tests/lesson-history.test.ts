import { describe, expect, it } from 'vitest';
import { coursePrompt, historicalDraft, lessonUrl, orderRecords, starTime, toggleRecord } from '../lib/site/lessonHistory';
import type { WritingLessonRecord } from '../lib/site/types';

const record = { id: 1, skill: 'writing', title: 'Sample' };
describe('writing history', () => {
  it('copies a past essay without grade, answer or unsafe fields', () => {
    const source = { writingKind: 'task2', prompt: 'Discuss this.', response: 'Old answer', htmlContent: '<script>' };
    const draft = historicalDraft(record, source);
    expect(draft).toMatchObject({ taskKind: 'task2', response: '', feedback: '', submittedAt: null });
    expect(draft).not.toHaveProperty('htmlContent');
    expect(source.response).toBe('Old answer');
  });

  it('supports old chart and argument question data and rejects incomplete drills', () => {
    expect(historicalDraft(record, { writingKind: 'chart', chartType: 'bar', prompt: 'Explain.' }))
      .toMatchObject({ taskKind: 'task1', subType: 'bar' });
    expect(historicalDraft(record, { writingKind: 'opinion_drill', questions: [{ prompt: 'A' }, 'B'] })?.drillQuestions)
      .toEqual(['A', 'B']);
    expect(historicalDraft(record, { writingKind: 'opinion_drill', questions: [{}] })).toBeNull();
    expect(historicalDraft({ ...record, skill: 'reading' }, { writingKind: 'task2', prompt: 'X' })).toBeNull();
  });

  it('copies a legacy lesson topic and resumes the original unfinished course', () => {
    expect(coursePrompt({ ...record, service_type: 'task1_teacher' }, { original_topic: 'A graph' }))
      .toEqual({ kind: 'task1', title: 'A graph' });
    const row = { id: 'a+b', kind: 'task2', incomplete: true } as WritingLessonRecord;
    expect(lessonUrl(row)).toBe('/writing/ai-teacher?resume=a%2Bb');
    row.incomplete = false;
    expect(lessonUrl(row)).toBe('/writing/ai-teacher/lesson?record=a%2Bb');
  });

  it('sorts recent stars first across sources and honors explicit removal', () => {
    const past = { ...record, favorite: true, favorited_at: '2026-01-01T00:00:00Z' };
    const stamp = starTime(past);
    expect(stamp).toBe(Date.UTC(2026, 0, 1));
    expect(starTime(past, { starred: 0 })).toBe(0);
    const rows = [{ star: 0, date: 5 }, { star: stamp, date: 1 }, { star: 0, date: 7 }, { star: stamp + 1, date: 3 }];
    expect(rows.sort(orderRecords).map((row) => row.date)).toEqual([3, 1, 7, 5]);
    const lesson = { favorite: false, favoritedAt: undefined };
    toggleRecord(lesson);
    expect(lesson.favoritedAt).toBeTypeOf('number');
    toggleRecord(lesson);
    expect(lesson.favoritedAt).toBeUndefined();
  });
});
