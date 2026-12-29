import { describe, it, expect, vi, afterEach } from 'vitest';
import { createNewFsrsState, isDueToday, previewIntervals, scheduleLocalFsrs } from '../lib/site/fsrs';
import { claimIdempotencyKey, computeCheckinBonus, computeStreak, countWords, daysUntilDate } from '../lib/site/storage';
import { createInitialExtendedState } from '../lib/site/seed';
import { sitePage, links, EXTRA_SITE_ALIASES, legacyRedirects } from '../lib/site/navigation';
import { runDeterministicWorkflow } from '../lib/site/workflows';
import { isAllowedNavigationHref } from '../lib/views/teacher/harness';
import { redirectFor } from '../lib/auth/portal';
import { gradeWord, trainingSession } from '../lib/site/vocabSessions';

describe('site migration core logic', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps the original student URLs and resolves legacy redirects', () => {
    // The account pages are shared by all three portals.
    const original = [
      '/',
      '/vocabulary',
      '/vocabulary/practice',
      '/vocabulary/practice/:mode/doing',
      '/vocabulary/custom-cards',
      '/vocabulary/custom-cards/study',
      '/vocabulary/custom-cards/result',
      '/vocabulary/flashcard',
      '/vocabulary/flashcard/doing',
      '/vocabulary/notebook',
      '/vocabulary/notebook/:id',
      '/vocabulary/plans',
      '/vocabulary/plans/:id',
      '/vocabulary/plans/:id/article-copy',
      '/vocabulary/plans/:id/story',
      '/vocabulary/books',
      '/vocabulary/books/:id',
      '/practice',
      '/practice/ai',
      '/practice/ai/bank',
      '/practice/ai/others',
      '/practice/ai/reading',
      '/practice/ai/listening',
      '/practice/ai/mock',
      '/mock/:id',
      '/reading',
      '/listening',
      '/speaking',
      '/speaking/chat',
      '/speaking/summary',
      '/writing',
      '/writing/chat-config',
      '/writing/chat',
      '/writing/correction',
      '/writing/task1',
      '/writing/task2',
      '/writing/task2/opinion',
      '/writing/task2/opinion-drill',
      '/writing/task2/opinion-drill/generating',
      '/writing/task2/opinion-drill/doing',
      '/writing/task2/doing',
      '/writing/chart',
      '/writing/chart/doing',
      '/writing/full',
      '/writing/full/:id',
      '/writing/ai-teacher',
      '/writing/ai-teacher/lesson',
      '/writing/task1-ai-teacher',
      '/writing/task1-ai-teacher/lesson',
      '/writing/ai-teachers',
      '/writing/ai-teachers/records',
      '/profile',
      '/prompts',
      '/store',
      '/feedback',
      '/markdown-notes',
      '/creative-workshop',
      '/creative-workshop/favorites',
      '/creative-workshop/pages/:id',
      '/creative-workshop/edit/:id',
    ];
    const current = new Set([...Object.values(links), ...EXTRA_SITE_ALIASES]);
    expect(original.filter(path => !current.has(path))).toEqual([]);
    expect(legacyRedirects.get('/vocabulary/flashcard')).toBe('/vocabulary/plans');
    expect(legacyRedirects.get('/writing/chart')).toBe('/writing/task1');
    for (const target of legacyRedirects.values()) {
      expect(current.has(target)).toBe(true);
      expect(legacyRedirects.has(target)).toBe(false);
    }
  });

  it('maps all website routes cleanly without colliding with Engram routes', () => {
    expect(sitePage('/')).toBe('dashboard');
    expect(sitePage('/practice/ai')).toBe('hub');
    expect(sitePage('/practice/ai/reading')).toBe('reading');
    expect(sitePage('/reading')).toBe('reading');
    expect(sitePage('/listening')).toBe('listening');
    expect(sitePage('/writing/task1')).toBe('writing');
    expect(sitePage('/speaking/chat')).toBe('speaking');
    expect(sitePage('/mock/abc-123')).toBe('mock');
    expect(sitePage('/vocabulary/plans')).toBe('plans');
    expect(sitePage('/vocabulary/books')).toBe('books');
    expect(sitePage('/vocabulary/custom-cards')).toBe('customCards');
    expect(sitePage('/vocabulary/notebook')).toBe('words');
    expect(sitePage('/creative-workshop')).toBe('workshop');
    expect(sitePage('/prompts')).toBe('prompts');
    expect(sitePage('/markdown-notes')).toBe('notes');
    expect(sitePage('/assets')).toBe('assets');
    expect(sitePage('/store')).toBe('store');
    expect(sitePage('/classroom')).toBe('classroom');
    // Ensure Engram routes and separate admin/teacher portals are never mixed into student links.
    const paths = Object.values(links);
    expect(paths).not.toContain('/console');
    expect(paths).not.toContain('/admin-portal');
    expect(paths).not.toContain('/teacher-portal');
    expect(paths).not.toContain('/settings');
    expect(paths).not.toContain('/today');
    expect(paths).not.toContain('/review');
    expect(paths).not.toContain('/decks');
    expect(paths).not.toContain('/admin/users');
  });

  it('schedules local FSRS ratings deterministically with preview intervals', () => {
    const fixedNow = Date.UTC(2026, 11, 28, 8, 0, 0);
    const fresh = createNewFsrsState('c-1', fixedNow);
    expect(isDueToday(fresh, fixedNow)).toBe(true);
    const again = scheduleLocalFsrs(fresh, 1, fixedNow);
    expect(again.lapses).toBe(0);
    expect(again.dueAt).toBe(Date.UTC(2026, 11, 29));
    const easy = scheduleLocalFsrs(fresh, 4, fixedNow);
    expect(easy.state).toBe(2);
    expect(isDueToday(easy, fixedNow)).toBe(false);
    const iv = previewIntervals(fresh, fixedNow);
    expect(iv[1]).toBe('16h');
    expect(iv[4]).toBe('15d');
    expect(easy.dueAt).toBe(Date.UTC(2027, 0, 12));
    expect(scheduleLocalFsrs(easy,1,easy.dueAt)).toMatchObject({lapses:1,state:3,dueAt:easy.dueAt + 300000});
  });

  it('computes check-in streaks, milestone bonuses, and idempotency keys', () => {
    const dates = new Set(['2026-12-26', '2026-12-27', '2026-12-28']);
    expect(computeStreak(dates, '2026-12-28')).toBe(3);
    expect(computeStreak(new Set(['2026-12-27']), '2026-12-28')).toBe(1);
    expect(computeCheckinBonus(1)).toBe(1000);
    expect(computeCheckinBonus(7)).toBe(11000);
    expect(computeCheckinBonus(30)).toBe(31000);
    expect(countWords('one  two\nthree')).toBe(3);
    expect(daysUntilDate('invalid')).toBeNull();

    const state = createInitialExtendedState();
    expect(claimIdempotencyKey(state, 'k1')).toBe(true);
    expect(claimIdempotencyKey(state, 'k1')).toBe(false);
  });

  it('runs deterministic workflow stages, validates schema, and retries server errors', async () => {
    let calls = 0;
    vi.stubGlobal('fetch', vi.fn(async () => {
      calls += 1;
      if (calls === 1) {
        return new Response(JSON.stringify({ wrong: true }), { status: 200 });
      }
      return new Response(JSON.stringify({ prompt: 'Valid prompt', passage: 'Valid passage' }), { status: 200 });
    }));

    const controller = new AbortController();
    const res = await runDeterministicWorkflow({
      workflowId: 'test:gen',
      endpoint: '/api/v1/workflows/generate',
      input: { topic: 'city' },
      csrfToken: 'tok',
      signal: controller.signal,
      maxRetries: 1,
      validateInput: (i) => (i.topic ? null : 'empty'),
      preparePayload: (i) => i,
      validateSchema: (raw) => {
        const obj = raw as Record<string, unknown>;
        return typeof obj.prompt === 'string' && typeof obj.passage === 'string'
          ? { prompt: obj.prompt, passage: obj.passage }
          : null;
      },
    });
    expect(res.ok).toBe(true);
    expect(res.meta.attempts).toBe(2);
    expect(res.data?.prompt).toBe('Valid prompt');
    expect(res.meta.stages.find((st) => st.id === 'schema')?.status).toBe('done');
    expect(res.meta.stages.find((st) => st.id === 'persist')?.status).toBe('done');
  });

  it('stops workflow on 4xx client errors without retrying', async () => {
    const mockFetch = vi.fn(async () => new Response('Forbidden', { status: 403 }));
    vi.stubGlobal('fetch', mockFetch);
    const res = await runDeterministicWorkflow({
      workflowId: 'test:403',
      endpoint: '/api/v1/workflows/assess',
      input: { answer: 'hi' },
      csrfToken: null,
      signal: new AbortController().signal,
      maxRetries: 2,
      validateInput: () => null,
      preparePayload: (i) => i,
      validateSchema: (r) => r,
    });
    expect(res.ok).toBe(false);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    expect(res.meta.error).toBe('HTTP 403');
  });

  it('only allows safe internal navigation targets from Agent action items', () => {
    expect(isAllowedNavigationHref('/practice/ai/reading')).toBe(true);
    expect(isAllowedNavigationHref('https://evil.example.com')).toBe(false);
    expect(isAllowedNavigationHref('//evil.example.com')).toBe(false);
    expect(isAllowedNavigationHref('/../secret')).toBe(false);
    expect(isAllowedNavigationHref('javascript:alert(1)')).toBe(false);
  });

  it('selects the correct login when opening a protected portal', () => {
    expect(redirectFor('/classroom', null)).toBe('/login');
    expect(redirectFor('/teacher-portal', null)).toBe('/login?role=teacher');
    expect(redirectFor('/admin-portal', null)).toBe('/login?role=admin');
  });

  it('masks letters in completion practice and grades the unmasked word', () => {
    const session = trainingSession('complete', [{ word: 'mitigate', meaning: '减轻' }], false);
    if (!session) throw new Error('Missing completion session');
    const mask = session.questions[0]?.mask;
    expect(mask).toMatch(/^m[a-z_]{7}$/);
    expect(mask).toContain('_');
    expect(gradeWord(session, 'Mitigate').answers[0]?.ok).toBe(true);
    expect(gradeWord(session, 'mitigation').answers[0]?.ok).toBe(false);
  });
});
