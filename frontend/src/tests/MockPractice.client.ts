import { afterEach, expect, it, vi } from 'vitest';
import { flushSync, mount, state, unmount } from '../lib/react/testing';
import { createInitialExtendedState } from '../lib/site/seed';
import { papers } from '../lib/site/papers';
import { createExam, finishPart, startPart } from '../lib/views/teacher/exams';
import { attempt, blankStudy } from '../lib/views/teacher/study';
import Practice from '../lib/views/teacher/Practice';
import { instructionText } from '../lib/site/examReview';
import { bindMockPractice, mockDraft, shortOralSession } from '../lib/views/site/pages/mockPractice';
import MockDoingPage from '../lib/views/site/pages/MockDoingPage';
import MockPaperView from '../lib/views/site/pages/MockPaperView';

vi.mock('../lib/router', () => ({ navigate: vi.fn(), routeStore: { value: { path: '/mock/test/doing', query: {} } } }));
vi.mock('../lib/auth', () => ({ authStore: { value: { user: { id: 'student' } } } }));
vi.mock('../lib/api', () => ({ apiClient: { getCsrfToken: () => null } }));

let instance: ReturnType<typeof mount>;
const target = document.createElement('div');
afterEach(async () => {
  if (instance) await unmount(instance);
  target.replaceChildren();
});

it.each(['listening', 'reading'] as const)('renders the shared %s controls with an isolated exam clock and answers', (skill) => {
  const ext = state(createInitialExtendedState()).value;
  const part = state(createExam('Mock').parts.find((item) => item.skill === skill)!).value;
  part.state = 'running';
  part.deadline = 300_000;
  part.paper = structuredClone(papers[skill].parts);
  part.tasks = part.paper.flatMap((page) => page.questions.map((q) => ({ ...attempt({ prompt: q.prompt }), id: q.id })));
  const task = part.tasks[0]!;
  const ordinary = skill === 'reading' ? ext.readingAnswers : ext.listeningAnswers;
  ordinary[task.id] = 'practice';
  task.response = 'exam';
  const end = vi.fn();
  instance = mount(MockDoingPage, { target, props: { ext, part, examId: 'test', now: 0, end } });
  expect(target.querySelector(skill === 'listening' ? '.listening-paper' : '.passage-pane')).toBeTruthy();
  expect(target.querySelector('.mock-countdown[data-warning=true]')?.textContent).toBe('05:00');
  expect(target.querySelectorAll('.questions-pane > .site-panel')).toHaveLength(part.paper[0]!.questions.length);
  const actions = target.querySelector('.question-actions')!;
  flushSync(() => actions.querySelector<HTMLButtonElement>('button[aria-pressed]')!.click());
  expect(part.marked).toEqual([task.id]);
  flushSync(() => actions.querySelector<HTMLButtonElement>('button:not([aria-pressed])')!.click());
  expect(task.response).toBe('');
  expect(ordinary[task.id]).toBe('practice');
  flushSync(() => target.querySelector<HTMLButtonElement>('.action-row .primary')!.click());
  expect(end).toHaveBeenCalledWith('submit');
  expect(part.paper[0]!.submitted).toBeFalsy();
});

it('keeps the legacy choice index when a short exam expires', () => {
  const exam = createExam('Short');
  startPart(exam, 0);
  const part = exam.parts[0]!;
  const task = part.tasks[0]!;
  const { answers, listening } = bindMockPractice(exam.id, part, () => 0, vi.fn());
  const choices = listening[0]!.questions[0]!.options!;
  answers[task.id] = choices[1]!;
  expect(task.response).toBe('1');
  expect(answers[task.id]).toBe(choices[1]);
  finishPart(exam, 'tick', part.deadline!);
  answers[task.id] = '';
  expect(task.response).toBe('1');
  expect(task.feedback).toBe('correct');
  expect(mockDraft(exam.parts[2]!, 0)?.table).toEqual(exam.parts[2]!.tasks[0]!.exercise.table);
  expect(shortOralSession(exam.parts[3]!).prompts).toEqual([exam.parts[3]!.tasks[0]!.exercise.prompt]);
});

it('uses the practice editor for both essays without overwriting the first response', () => {
  const ext = state(createInitialExtendedState()).value;
  const part = state(createExam('Mock').parts[2]!).value;
  part.state = 'running';
  part.tasks[0]!.response = 'My first draft';
  instance = mount(MockDoingPage, { target, props: { part, ext, examId: 'test', now: 0, end: vi.fn() } });
  const editor = () => target.querySelector<HTMLTextAreaElement>('.essay-split .editor')!;
  expect(editor().value).toBe('My first draft');
  expect(target.querySelector('progress')?.max).toBe(150);
  flushSync(() => target.querySelectorAll<HTMLButtonElement>('.tabs button')[1]!.click());
  expect(target.querySelector('progress')?.max).toBe(250);
  expect(editor().value).toBe('');
  expect(part.tasks[0]!.response).toBe('My first draft');
});

it('keeps the completed paper read-only while switching the review tab', () => {
  const part = createExam('Review').parts[1]!;
  part.state = 'submitted';
  part.selected = 2;
  part.paper = structuredClone(papers.reading.parts);
  instance = mount(MockPaperView, { target, props: { part } });
  flushSync(() => target.querySelectorAll<HTMLButtonElement>('.tabs button')[1]!.click());
  expect(target.querySelectorAll('.question')).toHaveLength(part.paper[1]!.questions.length);
  expect(target.querySelector('.questions-pane input')).toBeNull();
  expect(part.selected).toBe(2);
});

it('renders escaped and ordinary line breaks in the same way', () => {
  expect(instructionText('A\\nB\\r\\nC\nD')).toBe('A\nB\nC\nD');
});

it.each(['listening', 'reading', 'writing', 'speaking'] as const)('preserves single %s practice data and controls', (skill) => {
  const item = state(blankStudy().practice[skill]).value;
  const replace = vi.fn();
  instance = mount(Practice, { target, props: { skill, attempt: item, replace } });
  if (skill === 'listening') expect(target.querySelector('.playback-time')).toBeTruthy();
  if (skill === 'writing') {
    expect(target.querySelector('.essay-split .editor')).toBeTruthy();
    expect(target.querySelector('progress')?.max).toBe(250);
  }
  if (skill === 'speaking') {
    expect(target.querySelector('.questions-pane textarea')).toBeTruthy();
    expect(target.querySelector('.questions-pane button')).toBeTruthy();
  }
  if (item.exercise.choices) {
    const correct = item.exercise.correct!;
    const options = target.querySelectorAll<HTMLInputElement>('.single-choice input');
    flushSync(() => options[correct]!.click());
    expect(item.response).toBe(String(correct));
    flushSync(() => target.querySelector<HTMLButtonElement>('.questions-pane .site-btn.primary')!.click());
    expect(item.feedback).toBe('correct');
    expect(options[correct]!.disabled).toBe(true);
    flushSync(() => target.querySelector<HTMLButtonElement>('.questions-pane button')!.click());
    expect(replace).toHaveBeenCalledWith(expect.objectContaining({ response: '', feedback: '' }));
    expect(item.feedback).toBe('correct');
  }
});
