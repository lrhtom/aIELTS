import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { cancelledSummary, InlineTask } from '../lib/views/teacher/TutorTasks';
import { it, expect } from 'vitest';
import { mergeStudy, patchInPlace } from '../lib/site/mergeStudy';
import { claimPublication } from '../lib/site/published';
import { createInitialExtendedState } from '../lib/site/seed';
import { applyStudyDraft } from '../lib/views/teacher/studyTools';
import { blankStudy } from '../lib/views/teacher/study';
import { todayIsoDate } from '../lib/site/storage';

it('merges different cards and blocks simultaneous grades on the same card', () => {
  const data = (a: number, b: number) => ({
    plans: [
      {
        id: 'p',
        words: [
          { id: 'a', grade: a },
          { id: 'b', grade: b },
        ],
      },
    ],
  });
  expect(mergeStudy(data(0, 0), data(1, 0), data(0, 2)).data).toEqual(data(1, 2));
  expect(mergeStudy(data(0, 0), data(1, 0), data(2, 0)).conflict).toContain('/plans/p/words/a');
});
it('keeps the in-flight reply reference while merging a remote conversation', () => {
  const active = { id: 'chat', messages: ['hello'] };
  const threads = [active];
  patchInPlace(threads, [{ id: 'other', messages: [] }, { ...active }]);
  active.messages.push('reply');
  expect(threads[1]?.messages).toEqual(['hello', 'reply']);
});
it('reuses the personal copy for the same publication and isolates later versions', () => {
  const site = createInitialExtendedState();
  const task = { skill: 'writing' as const, revision: 2, data: { prompt: 'Draft', taskKind: 'task2' } };
  const href = claimPublication(site, task);
  site.writingDrafts[0]!.response = 'private';
  expect(claimPublication(site, task)).toBe(href);
  expect(site.writingDrafts[0]?.response).toBe('private');
  expect(claimPublication(site, { ...task, revision: 3 })).not.toBe(href);
  expect(site.writingDrafts[0]?.response).toBe('');
});
it('cannot change a started plan via a tutor tool', () => {
  const site = createInitialExtendedState();
  const plan = site.plans[0]!;
  plan.lockedDay = todayIsoDate();
  expect(applyStudyDraft(blankStudy(), site, 'study.update_study_plan', plan.name + ' | 5', 'tutor')).toBe(
    false,
  );
});

it('keeps completed steps when a cancelled job moves out of the active slot', () => {
  const summary = cancelledSummary({
    id: 'old',
    thread: 'thread',
    goal: 'review',
    steps: ['completed step', 'later'],
    outputs: ['saved answer'],
    result: '',
    created: 1,
    updated: 2,
    status: 'cancelled',
    problem: '',
    model: 'test',
  });
  expect(summary).toContain('saved answer');
  expect(summary).not.toContain('later');
});

it('distinguishes tutor token limits, request limits, provider credit and unavailable accounting', () => {
  const render = (problem: string) =>
    renderToStaticMarkup(
      createElement(InlineTask, {
        id: 'sample',
        state: {
          box: {
            task: {
              id: 'sample', status: 'failed', steps: ['Listening'], outputs: [], problem,
              mockSets: 1, model: 'sample', updated: 0,
            },
          },
        },
        session: { selectedModel: { value: { enabled: true } } },
      } as unknown as ComponentProps<typeof InlineTask>),
    );
  expect(render('quota')).toMatch(/24 小时的可用 token|24-hour tutor token/);
  expect(render('requests')).toMatch(/请求次数|request limit/);
  expect(render('credit')).toMatch(/服务商提示余额不足|provider reported insufficient credit/);
  expect(render('budget')).toMatch(/无法核对|could not be checked/);
});
