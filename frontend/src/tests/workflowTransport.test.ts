import { afterEach, expect, it, vi } from 'vitest';
import { submitWorkflow } from '../lib/site/workflowTransport';

vi.mock('../lib/auth', async () => {
  const { readable } = await import('../lib/react/store');
  return { authStore: readable({ user: { id: 'learner' } }) };
});
vi.mock('../lib/api/session-fetch', () => ({
  sessionFetch: (url: string, init: RequestInit) => fetch(url, init),
}));

const endpoint = '/api/v1/workflows/generate';
const key = 'a'.repeat(64);
const pending = () => Response.json({ job: key }, { status: 202 });
function request() {
  return submitWorkflow(endpoint, { skill: 'papers', mode: 'paper' }, 'learner', 'csrf',
    new AbortController().signal, 'exam-papers');
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('rejoins a lost acknowledgement and polls past 502 and 504 without another generation', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn().mockResolvedValueOnce(new Response('', { status: 504 }))
    .mockResolvedValueOnce(pending()).mockResolvedValueOnce(new Response('', { status: 502 }))
    .mockResolvedValueOnce(new Response('', { status: 504 })).mockResolvedValueOnce(pending())
    .mockResolvedValueOnce(Response.json({ parts: [] }));
  vi.stubGlobal('fetch', fetcher);
  const result = request();
  await vi.advanceTimersByTimeAsync(20000);
  expect((await result).status).toBe(200);
  expect(fetcher.mock.calls.map(([path]) => path)).toEqual([endpoint, endpoint + '/lookup',
    ...Array(4).fill('/api/v1/workflows/jobs/' + key)]);
  for (const [, init] of fetcher.mock.calls.slice(2)) expect(init.method ?? 'GET').toBe('GET');
});

it('leaves a terminal or uncertain delivery to the server decision', async () => {
  vi.useFakeTimers();
  const fetcher = vi.fn().mockResolvedValueOnce(pending())
    .mockResolvedValueOnce(new Response('', { status: 502, headers: { 'X-Workflow-State': 'uncertain' } }));
  vi.stubGlobal('fetch', fetcher);
  const result = request();
  await vi.advanceTimersByTimeAsync(4000);
  expect((await result).status).toBe(502);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('stops on a different account before using the result', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(Response.json({}, { headers: { 'X-Workflow-Owner': 'other' } })));
  await expect(request()).rejects.toThrow('Account changed');
});
