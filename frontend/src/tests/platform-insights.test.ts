import { describe, it, expect } from 'vitest';
import { blankStudy } from '../lib/views/teacher/study';
import { accountDate, ledger, practiceResults } from '../lib/site/platformStats';
import { distribution, wrapReport } from '../lib/site/surveyReport';
import { createInitialExtendedState } from '../lib/site/seed';
import { copyPractice } from '../lib/site/bank';

describe('platform reports', () => {
  it('counts independent sample papers, full papers, copies and zero scores without counting unsubmitted attempts', () => {
    const data = createInitialExtendedState();
    const study = blankStudy();
    const reading = data.readingPassages[0]!;
    const listening = data.listeningSections[0]!;
    // The single-type samples use two questions from each larger seed section.
    reading.questions = reading.questions.slice(0, 2);
    listening.questions = listening.questions.slice(0, 2);
    reading.submitted = listening.submitted = true;
    const question = reading.questions[0]!;
    data.readingAnswers[question.id] = question.answer!;
    expect(
      practiceResults(study, data)
        .filter((r) => r.done)
        .map((r) => r.score),
    ).toEqual(['1 / 2', '0 / 2']);
    const a = copyPractice(reading),
      b = copyPractice(reading);
    a.paperId = b.paperId = 'paper';
    a.submitted = true;
    data.readingPassages.push(a, b);
    expect(practiceResults(study, data).filter((r) => r.done)).toHaveLength(2);
    b.submitted = true;
    expect(practiceResults(study, data).filter((r) => r.done)).toHaveLength(3);
  });
  it('uses account date boundaries and reconciles opening and closing balances', () => {
    expect(accountDate(new Date('2026-04-01T23:00:00Z'), 'Asia/Shanghai')).toBe('2026-04-02');
    const entries = [10, -8, 20, -6].map((delta, i) => ({
      delta,
      id: String(i),
      createdAt: Date.UTC(2026, 3, i + 1),
      reason: '',
      source: 'admin' as const,
      currency: 'AT_COIN' as const,
      idempotencyKey: String(i),
    }));
    expect(ledger(116, entries, '2026-04-02', '2026-04-03', 'UTC')).toMatchObject({
      opening: 110,
      closing: 122,
      income: 20,
      expense: 8,
    });
  });
  it('omits incomplete ratings and recalculates after deletion', () => {
    expect(distribution([0, undefined, 1, 5, null, 12])).toEqual({
      counts: [1, 0, 0, 0, 1],
      total: 2,
      mean: '3.0',
    });
    expect(distribution([0, undefined, 1])).toMatchObject({
      total: 1,
      mean: '1.0',
    });
    expect(distribution([]).mean).toEqual('—');
    expect(wrapReport(['ab🌏cd'], (v) => Array.from(v).length, 2)).toEqual(['ab', '🌏c', 'd', '']);
  });
});
