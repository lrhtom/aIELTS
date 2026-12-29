import { expect, it } from 'vitest';
import { createProgress, visibleSteps, type Step } from '../lib/site/tutorProgress';
import { saveWorkflowResult, resultPath } from '../lib/views/teacher/tutorWorkflowResult';
import { blankStudy } from '../lib/views/teacher/study';
import { createInitialExtendedState } from '../lib/site/seed';

it('shows each fast read and each applied edit without labels from the model', () => {
  let steps: Step[] = [];
  const progress = createProgress((next) => {
    steps = next;
  });
  progress.begin('reading', 'plan');
  progress.begin('reading', 'plan');
  progress.end('failed');
  progress.begin('retrying', 'plan');
  progress.begin('reading', 'private string');
  progress.begin('confirming');
  progress.begin('editing', 'changes');
  progress.batch([{ action: 'study.save_note' }, { action: 'study.draft_plan' }], false);
  expect(steps.map((s) => s.status)).toEqual([
    'done',
    'retried',
    'done',
    'done',
    'done',
    'failed',
    'failed',
    'failed',
  ]);
  expect(steps.slice(-2).map((s) => s.subject)).toEqual(['newNote', 'newPlan']);
  expect(JSON.stringify(steps)).not.toContain('private');
  expect(
    visibleSteps([
      { phase: '__proto__', status: 'done' },
      { phase: 'reading', status: 'done', subject: 'constructor', text: 'private' },
    ]),
  ).toEqual([{ phase: 'reading', status: 'done', subject: undefined }]);
});

it('keeps a generated exercise in the bank with a direct link to that attempt', () => {
  const study = blankStudy();
  const { ref } = saveWorkflowResult(
    {
      approved: true,
      operation: 'generate_practice',
      text: 'reading\nForests',
      result: { skill: 'reading', prompt: 'Question', passage: 'Trees', choices: ['1', '2'], correct: 0 },
    },
    study,
    createInitialExtendedState(),
  );
  expect(resultPath(ref)).toContain('legacy=' + study.archive[0]?.attempt.id);
  expect(study.archive[0]?.attempt.topic).toBe('Forests');
});

it('stores the approved response and the structured report, rejecting substitutions', () => {
  const study = blankStudy();
  const site = createInitialExtendedState();
  const writing = {
    approved: true,
    operation: 'assess_writing',
    text: 'Question\nEssay\nparagraph two',
    result: { skill: 'writing', feedback: '{"Overall_Band":7}' },
  };
  expect(() => saveWorkflowResult({ ...writing, approved: false }, study, site)).toThrow();
  expect(() => saveWorkflowResult({ ...writing, operation: 'assess_speaking' }, study, site)).toThrow();
  const { ref, summary } = saveWorkflowResult(writing, study, site);
  expect(summary).toContain('7.0');
  expect(site.writingDrafts[0]?.assessmentHistory?.[0]?.response).toBe('Essay\nparagraph two');
  expect(resultPath(ref)).toBe('/writing/correction?id=' + site.writingDrafts[0]?.id);
  const oral = saveWorkflowResult(
    {
      approved: true,
      operation: 'assess_speaking',
      text: 'Part 2\nTranscript',
      result: {
        skill: 'speaking',
        feedback: JSON.stringify({
          grammar: 6,
          vocab: 6,
          relevance: 7,
          coherence: 7,
          depth: 6,
          advice: 'Practice',
        }),
      },
    },
    study,
    site,
  );
  expect(resultPath(oral.ref)).toBe('/speaking/summary?id=' + site.speakingSessions[0]?.id);
  expect(site.speakingSessions[0]?.part).toBe('part2');
});
it('keeps the final retry on long turns and strips untrusted retry values', () => {
  const rows = Array.from({ length: 110 }, () => ({ phase: 'reading', status: 'done', retry: 3 }));
  const steps = visibleSteps([
    ...rows,
    { phase: 'retrying', status: 'done', retry: 'private' },
    { phase: 'retrying', status: 'failed', retry: 10 },
  ]);
  expect(steps[0]?.retry).toBeUndefined();
  expect(steps[110]?.retry).toBeUndefined();
  expect(steps.at(-1)?.retry).toBe(10);
});

it('opens the native mock list for a completed batch', () => {
  expect(resultPath({ kind: 'mock', id: 'only-a-reference' })).toBe('/practice/ai/mock');
});
