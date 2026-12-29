import { afterEach, describe, expect, it, vi } from 'vitest';
import { createInitialExtendedState } from '../lib/site/seed';
import * as writing from '../lib/site/writingWorkflow';
import { activeRun, runSteps, taskStatus, type GenerationTask } from '../lib/site/paperJobs';
import { createMockRecord, prepareMock, readySkills } from '../lib/views/site/pages/MockPaper';

vi.mock('../lib/api', () => ({ apiClient: { getCsrfToken: () => null } }));
vi.mock('../lib/auth', () => ({ authStore: { value: {}, subscribe: () => () => {} } }));

afterEach(() => { vi.restoreAllMocks(); });

describe('Paper generation', () => {
  it('keeps Task 2 and all other successful skills when Task 1 needs a retry', async () => {
    const ext = createInitialExtendedState();
    const exam = createMockRecord('Test', {
      difficulty: '7.0', absurdMode: false,
      scenarios: { 1: 'random', 2: 'random', 3: 'random', 4: 'random' },
      readingTopic: 'random', task1Type: 'table', task2Type: 'report', task2Topic: 'technology',
      topicId: 0, showSubtitles: true,
    }, false);
    const createDraft = vi.spyOn(writing, 'createWritingDraft').mockResolvedValueOnce(null);
    await prepareMock(exam, ext);
    expect(readySkills(exam)).toBe(3);
    expect(exam.generation?.tasks.task1.status).toBe('failed');
    const retained = exam.parts[2]?.drafts?.[0];
    expect(retained?.taskKind).toBe('task2');
    const saved = structuredClone(exam);
    await prepareMock(saved, ext, 'task1');
    expect(readySkills(saved)).toBe(4);
    expect(saved.parts[2]?.drafts?.[1]).toEqual(retained);
    expect(saved.parts[0]).toEqual(exam.parts[0]);
    await prepareMock(saved, ext, 'task1');
    expect(createDraft).toHaveBeenCalledTimes(3);
  });

  it('prevents duplicate starts, discards results after cancellation, and never replays a restored job', async () => {
    const job: GenerationTask = { status: 'waiting' };
    const commit = vi.fn();
    const prepare = vi.fn(async () => commit);
    const steps = [{ task: job, remote: false, prepare }];
    const pending = runSteps('paper', steps, 0);
    const duplicate = runSteps('paper', steps, 0);
    expect(job.status).toBe('running');
    activeRun('paper')?.controller.abort();
    await Promise.all([pending, duplicate]);
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(job.error).toBe('cancelled');
    expect(taskStatus('restored', { status: 'running' })).toBe('failed');
    expect(activeRun('restored')).toBeUndefined();
  });
});
