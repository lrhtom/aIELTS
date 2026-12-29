import { expect, it } from 'vitest';
import { createInitialExtendedState } from '../lib/site/seed';
import { assessmentHistory, recordAssessment } from '../lib/site/assessmentHistory';
import { blankStudy } from '../lib/views/teacher/study';
import { projectLearning } from '../lib/views/teacher/learnerPanel';

it('preserves legacy feedback and associates later reports with the submitted answer', () => {
  const ext = createInitialExtendedState(1);
  const draft = ext.writingDrafts[0]!;
  draft.feedback = '{"Overall_Band":6,"Feedback":"first report"}';
  draft.submittedAt = 2;
  draft.response = 'Revised essay';
  recordAssessment(draft, draft.response, '{"Overall_Band":7,"Feedback":"second report"}');
  recordAssessment(draft, draft.response, draft.feedback);
  expect(assessmentHistory(draft).map((entry) => entry.response)).toEqual(['Revised essay', '']);
  const panel = (operation: string) => projectLearning({ operation }, blankStudy(), ext, '', false).rows;
  expect(panel('get_score_history')[0]).toContain('Writing · 7.0 · +1.0');
  expect(panel('get_writing_detail').join(' ')).toContain('first report');
  expect(panel('get_writing_detail').join(' ')).not.toContain('Overall_Band');
  for (let n = 0; n < 6; n++) recordAssessment(draft, 'essay ' + n, 'report ' + n);
  expect(assessmentHistory(draft)).toHaveLength(5);
  expect(assessmentHistory(draft)[0]?.response).toBe('essay 5');
});

it('keeps untouched questions in search and out of study history', () => {
  const ext = createInitialExtendedState();
  const prompt = ext.writingDrafts[0]!.prompt;
  const panel = (operation: string) => projectLearning({ operation, text: prompt }, blankStudy(), ext, '', false);
  expect(panel('get_practice_history').rows.join(' ')).not.toContain(prompt);
  expect(panel('search_questions').rows.join(' ')).toContain(prompt);
});
