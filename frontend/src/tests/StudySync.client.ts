import { createExam, startPart } from '../lib/views/teacher/exams';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { component, mount, unmount } from '../lib/react/testing';
import { createWorkspace } from '../lib/site/student';
import { siteRequest, SiteError } from '../lib/site/backend';
import { authStore } from '../lib/auth';

vi.mock('../lib/auth', async () => {
  const { writable } = await import('../lib/react/store');
  return { authStore: writable({ user: { id: 'sample' } }) };
});
vi.mock('../lib/site/backend', async (load) => ({
  ...(await load<typeof import('../lib/site/backend')>()),
  siteRequest: vi.fn(),
}));

const call = vi.mocked(siteRequest);
const meta = 'aielts:study:1:account:sample:sync';
const cloud = (revision: number, data: object | null = {}) => ({ revision, data, wallet: { atBalance: 9 } });
let workspace: ReturnType<typeof createWorkspace>;
let instance: object;
function init() {
  const Probe = component(function Probe() {
    workspace = createWorkspace();
    return () => null;
  });
  instance = mount(Probe, { target: document.createElement('div') });
}
beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  call.mockReset();
  init();
});
afterEach(async () => {
  await unmount(instance);
  vi.useRealTimers();
});

it('preserves an unsent draft on the first upload to an empty account', async () => {
  await unmount(instance);
  localStorage.setItem(meta, JSON.stringify({ revision: 0, dirty: true }));
  localStorage.setItem('aielts:site:1:account:sample', JSON.stringify({ markdownNotes: [{ id: 'note', content: 'draft' }] }));
  init();
  call.mockResolvedValueOnce(cloud(0, null)).mockResolvedValueOnce({ revision: 1 });
  await workspace.load();
  expect(call.mock.calls[1]?.[1]).toMatchObject({ revision: 0, data: { markdownNotes: [{ content: 'draft' }] } });
  expect(workspace.pending).toBe(false);
});

it('reconnects on its own, then pulls changes on focus without a write loop', async () => {
  call.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(cloud(1, { notes: [] }));
  await workspace.load();
  expect(workspace.issue).toBe('offline');
  await vi.advanceTimersByTimeAsync(1600);
  expect(workspace.ready).toBe(true);
  call.mockResolvedValueOnce(cloud(2, { tasks: [{ text: 'cloud', done: false }] }));
  window.dispatchEvent(new Event('focus'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(workspace.study.tasks[0]?.text).toBe('cloud');
  expect(call).toHaveBeenCalledTimes(3);
  expect(workspace.issue).toBe('');
});

it('resumes offline writes on online and handles a racing edit while saving', async () => {
  call.mockResolvedValueOnce(cloud(2)).mockRejectedValueOnce(new Error('offline'));
  await workspace.load();
  workspace.study.tasks.push({ text: 'first', done: false });
  await workspace.flush();
  expect(workspace.pending).toBe(true);
  call.mockResolvedValueOnce(cloud(2)).mockImplementationOnce(async () => {
    workspace.study.tasks.push({ text: 'second', done: false });
    return { revision: 3 };
  }).mockResolvedValueOnce({ revision: 4 });
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(5000);
  expect(call.mock.calls[4]?.[1]).toMatchObject({ revision: 3, data: { tasks: [{text:'first'},{text:'second'}] } });
  expect(workspace.issue).toBe('');
  expect(workspace.pending).toBe(false);
  expect(call).toHaveBeenCalledTimes(5);
});

it('keeps cloud conflicts and uploads unrelated edits without overwriting wallet data', async () => {
  const tasks = [{ text: 'cloud', done: false }];
  call.mockResolvedValueOnce(cloud(2))
    .mockRejectedValueOnce(new SiteError(409))
    .mockResolvedValueOnce(cloud(3, { tasks }))
    .mockResolvedValueOnce({ revision: 4 });
  await workspace.load();
  workspace.study.tasks.push({ text: 'local', done: false });
  workspace.ext.dailyStudySeconds['2026-01-01'] = 20;
  await workspace.flush();
  expect(workspace.study.tasks).toEqual(tasks);
  expect(JSON.parse(localStorage.getItem(meta + ':backup:2')!).tasks[0].text).toBe('local');
  const sent = call.mock.calls[3]?.[1];
  expect(sent).toMatchObject({ revision: 3, data: { tasks, dailyStudySeconds: { '2026-01-01': 20 } } });
  expect(sent).not.toHaveProperty('data.atBalance');
  expect(workspace.issue).toBe('');
});

it('restores only the invalid collection on a policy rejection and can keep syncing', async () => {
  call.mockResolvedValueOnce(cloud(1))
    .mockRejectedValueOnce(new SiteError(422, ['plans']))
    .mockResolvedValueOnce(cloud(1, { plans: [] }))
    .mockResolvedValueOnce({ revision: 2 });
  await workspace.load();
  workspace.ext.plans.push({ id: 'bad' } as never);
  workspace.study.tasks.push({ text: 'allowed', done: false });
  expect(await workspace.flush()).toBe(false);
  expect(call.mock.calls[3]?.[1]).toMatchObject({ revision: 1, data: { plans: [], tasks: [{text:'allowed'}] } });
  await vi.advanceTimersByTimeAsync(8000);
  expect(workspace.pending).toBe(false);
  expect(workspace.issue).toBe('');
});

it('cancels pending retries on unmount and never sends a draft under another account', async () => {
  call.mockResolvedValueOnce(cloud(1)).mockRejectedValueOnce(new Error('offline'));
  await workspace.load();
  workspace.study.tasks.push({ text: 'private', done: false });
  await workspace.flush();
  const saved = authStore.value;
  authStore.set({ ...saved, user: { ...saved.user!, id: 'other' } });
  try {
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(6000);
    expect(call).toHaveBeenCalledTimes(2);
  } finally {
    authStore.set(saved);
  }
  await unmount(instance);
  window.dispatchEvent(new Event('online'));
  expect(call).toHaveBeenCalledTimes(2);
});

it('keeps a timed exam closed until the server confirms the exact start', async () => {
  call.mockResolvedValueOnce(cloud(1)).mockRejectedValueOnce(new Error('offline'));
  await workspace.load();
  const exam = createExam('Sample');
  startPart(exam);
  workspace.study.exams.push(exam);
  const part = exam.parts[0]!;
  await workspace.flush();
  expect(workspace.startConfirmed(exam.id, part.skill, part.deadline)).toBe(false);
  call.mockResolvedValueOnce(cloud(1)).mockResolvedValueOnce({ revision: 2 });
  window.dispatchEvent(new Event('online'));
  await vi.advanceTimersByTimeAsync(4000);
  expect(workspace.startConfirmed(exam.id, part.skill, part.deadline)).toBe(true);
  expect(workspace.startConfirmed(exam.id, part.skill, null)).toBe(false);
});
