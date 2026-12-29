import { expect, it, vi } from 'vitest';
import { createTurns } from '../lib/views/teacher/tutorTurns';

it('isolates simultaneous turns and resolves approvals only on explicit stop or logout', () => {
  const owner = new AbortController();
  const turns = createTurns(owner.signal);
  const tools = () => ({ settleApproval: vi.fn() }) as unknown as Parameters<typeof turns.start>[1];
  const a = turns.start('a', tools());
  a.steps.value = [{ phase: 'reading', status: 'running' }];
  a.live.value = 'one';
  const b = turns.start('b', tools());
  b.live.value = 'two';
  expect(turns.get('a')?.live.value).toBe('one');
  expect(a.controller.signal.aborted).toBe(false);
  expect(() => turns.start('a', tools())).toThrow();
  turns.stop('b');
  expect(b.tools.settleApproval).toHaveBeenCalledWith(false);
  expect(a.tools.settleApproval).not.toHaveBeenCalled();
  expect(turns.busy.value).toBe(true);
  owner.abort();
  expect(a.controller.signal.aborted).toBe(true);
  expect(a.steps.value[0]?.status).toBe('cancelled');
  expect(turns.busy.value).toBe(false);
  expect(turns.get('a')).toBeUndefined();
  expect(() => turns.start('c', tools())).toThrow();
});
