import { afterEach, expect, it, vi } from 'vitest';
import { runTutorTurn } from '../lib/views/teacher/harness';

vi.mock('../lib/auth', async () => {
  const { readable } = await import('../lib/react/store');
  return { authStore: readable({ user: { id: 'sample' } }), recheckSession: vi.fn() };
});
vi.mock('../lib/api', () => ({ apiClient: { getCsrfToken: () => 'token' } }));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function start() {
  const socket = { readyState: 1, send: vi.fn(), close: vi.fn(), onopen: vi.fn(), onmessage: vi.fn() };
  vi.stubGlobal(
    'WebSocket',
    class {
      static OPEN = 1;
      constructor() {
        return socket;
      }
    },
  );
  const activity = vi.fn();
  const progress = vi.fn();
  const send = (frame: object) => socket.onmessage({ data: JSON.stringify(frame) });
  const controller = new AbortController();
  const approval = vi.fn(async (_req: import('../lib/views/teacher/harness').TutorApprovalRequest) => true);
  const sync = vi.fn(async (_database: boolean) => true);
  const panel = vi.fn();
  const turn = runTutorTurn({
    onSync: sync,
    onApproval: approval,
    onPanel: panel,
    modelId: 'test',
    text: 'Study',
    signal: controller.signal,
    onActivity: activity,
    onProgress: progress,
    onThread: vi.fn(),
    onContext: vi.fn(),
    onPromptTokens: vi.fn(),
    onDelta: vi.fn(),
    onRead: () => ({ rows: [], truncated: false }),
  });
  socket.onopen();
  send({ id: 1, result: { version: '3' } });
  send({ id: 2, result: { thread: { id: 'thread' } } });
  send({ id: 3, result: { turn: { id: 'turn' } } });
  const event = (method: string, fields: object) =>
    send({ method, params: { threadId: 'thread', turnId: 'turn', ...fields } });
  return { event, activity, turn, controller, progress, approval, sync, panel, send, socket };
}

it('ignores private labels and other turns, then clears activity on reply', async () => {
  vi.useFakeTimers();
  const { event, activity, turn } = start();
  event('item/activity', { phase: 'get_notes' });
  event('item/activity', { phase: 'editing', threadId: 'other' });
  event('item/activity', { phase: 'planning', turnId: 'other' });
  expect(activity).not.toHaveBeenCalled();
  event('item/activity', { phase: 'reading' });
  event('item/agentMessage/reset', {});
  expect(activity).toHaveBeenLastCalledWith('reading');
  vi.advanceTimersByTime(800);
  expect(activity).toHaveBeenLastCalledWith('analyzing');
  event('item/agentMessage/delta', { itemId: 'answer', delta: 'Done' });
  expect(activity).toHaveBeenLastCalledWith(null);
  event('turn/completed', { turn: { id: 'turn', status: 'completed' } });
  await expect(turn).resolves.toBe('Done');
});

it('does not restore a delayed status after interruption', async () => {
  vi.useFakeTimers();
  const { event, activity, turn, controller } = start();
  event('item/activity', { phase: 'searching' });
  event('item/agentMessage/reset', {});
  controller.abort();
  vi.advanceTimersByTime(4000);
  await expect(turn).rejects.toThrow('Interrupted');
  expect(activity).toHaveBeenLastCalledWith(null);
  expect(activity).not.toHaveBeenCalledWith('analyzing');
});

it('keeps every rapid operation and a terminal state, excluding foreign activities and provider data', async () => {
  const { event, progress, turn } = start();
  event('item/activity', { phase: 'reading', subject: 'plan', text: 'secret' });
  event('item/activity', { phase: 'reading', subject: 'notes', threadId: 'other' });
  event('item/activity', { phase: 'reading', subject: 'words' });
  event('item/agentMessage/reset', {});
  event('item/agentMessage/delta', { itemId: 'answer', delta: 'Done' });
  event('turn/completed', { turn: { id: 'turn', status: 'completed' } });
  await turn;
  const steps = progress.mock.lastCall![0];
  expect(steps.map((step: { phase: string }) => step.phase)).toEqual([
    'connecting',
    'thinking',
    'reading',
    'reading',
    'analyzing',
    'responding',
  ]);
  expect(steps[2]).toEqual({ phase: 'reading', subject: 'plan', status: 'done' });
  expect(steps[3]).toEqual({ phase: 'reading', subject: 'words', status: 'done' });
  expect(JSON.stringify(steps)).not.toMatch(/secret|notes/);
});

it('keeps retry numbers on the current turn without accepting provider detail', async () => {
  const { event, turn, progress } = start();
  event('item/activity', { phase: 'reading', subject: 'plan' });
  event('item/activity', { phase: 'failed' });
  event('item/activity', { phase: 'retrying', retry: 10, subject: 'plan', error: 'secret' });
  expect(progress.mock.lastCall![0].at(-1)).toEqual({
    phase: 'retrying',
    retry: 10,
    subject: 'plan',
    status: 'running',
  });
  event('item/agentMessage/delta', { itemId: 'answer', delta: 'Done' });
  event('turn/completed', { turn: { id: 'turn', status: 'completed' } });
  await turn;
  expect(progress.mock.lastCall![0][2].status).toBe('retried');
});

it('binds sequential effects to their exact approval and acknowledges only after syncing', async () => {
  const { send, event, turn, approval, sync, panel, socket } = start();
  const identity = { threadId: 'thread', turnId: 'turn' };
  for (const [key, operation, text] of [['a', 'create_todo', 'Study'], ['b', 'generate_paper', 'both']] as const) {
    const proof = { ...identity, approvalId: key };
    send({ id: 10, method: 'item/approval/request', params: { ...proof, action: 'study.' + operation, summary: text, params: { text } } });
    await vi.waitFor(() => expect(JSON.parse(socket.send.mock.lastCall![0]).result).toEqual({ ...proof, approved: true }));
    const effect = { ...proof, effectId: key + '-result' };
    send({ id: 12, method: 'item/effect/request', params: {
      ...effect, operation, text, database: key === 'a', result: key === 'a' ? null : { parts: [] },
    } });
    await vi.waitFor(() => expect(JSON.parse(socket.send.mock.lastCall![0]).result).toEqual({ ...effect, applied: true }));
  }
  expect(approval).toHaveBeenCalledTimes(2);
  expect(approval.mock.lastCall![0].calls).toBe(7);
  expect(sync.mock.calls).toEqual([[true], [false]]);
  expect(panel).toHaveBeenCalledTimes(1);
  event('item/agentMessage/delta', { itemId: 'answer', delta: 'Done' });
  event('turn/completed', { turn: { id: 'turn', status: 'completed' } });
  await expect(turn).resolves.toBe('Done');
});

it('rejects substituted content following a valid approval', async () => {
  const { send, turn, sync, socket } = start();
  const proof = { threadId: 'thread', turnId: 'turn', approvalId: 'one' };
  send({ id: 10, method: 'item/approval/request', params: {
    ...proof, action: 'study.create_todo', summary: 'A', params: { text: 'A' },
  } });
  await vi.waitFor(() => expect(JSON.parse(socket.send.mock.lastCall![0]).result?.approved).toBe(true));
  send({ id: 12, method: 'item/effect/request', params: {
    ...proof, operation: 'create_todo', text: 'B', effectId: 'two', database: true,
  } });
  await expect(turn).rejects.toThrow();
  expect(sync).not.toHaveBeenCalled();
});
