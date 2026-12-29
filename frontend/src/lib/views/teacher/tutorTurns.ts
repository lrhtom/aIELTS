import { computed, signal } from '@preact/signals-react';
import type { Step } from '../../site/tutorProgress';
import type { createWorkspace } from '../../site/student';
import type { createTutorTools } from './tutorTools';

type Workspace = ReturnType<typeof createWorkspace>;
type TurnTools = ReturnType<typeof createTutorTools>;

// Navigating inside the student site only detaches the view. The workspace
// owns the sockets, approvals and streams until logout or explicit stop.
export function newTurn(tools: TurnTools) {
  return {
    tools,
    controller: new AbortController(),
    pending: signal(true),
    steps: signal<Step[]>([]),
    live: signal(''),
    promptTokens: signal(0),
    error: signal(''),
  };
}
type Turn = ReturnType<typeof newTurn>;

export function createTurns(signalOwner: AbortSignal) {
  const turns = signal(new Map<string, Turn>());
  const taskRevision = signal(0);
  const busy = computed(() => [...turns.value.values()].some((turn) => turn.pending.value));
  function get(id: string) {
    return turns.value.get(id);
  }
  function start(id: string, tools: TurnTools) {
    if (signalOwner.aborted || get(id)?.pending.value) throw Error('Turn unavailable');
    const turn = newTurn(tools);
    turns.value = new Map(turns.value).set(id, turn);
    return turn;
  }
  function stop(id: string) {
    const turn = get(id);
    if (!turn?.pending.value) return;
    turn.tools.settleApproval(false);
    turn.controller.abort();
    turn.steps.value = turn.steps.value.map((step) =>
      step.status === 'running' ? { ...step, status: 'cancelled' } : step,
    );
    turn.live.value = '';
    turn.pending.value = false;
  }
  function forget(id: string) {
    stop(id);
    const next = new Map(turns.value);
    next.delete(id);
    turns.value = next;
  }
  signalOwner.addEventListener(
    'abort',
    () => {
      for (const id of turns.value.keys()) stop(id);
      turns.value = new Map();
    },
    { once: true },
  );
  return { taskRevision, busy, get, start, stop, forget };
}

const sessions = new WeakMap<Workspace, ReturnType<typeof createTurns>>();
export function workspaceTurns(data: Workspace) {
  let turns = sessions.get(data);
  if (!turns) {
    turns = createTurns(data.signal);
    sessions.set(data, turns);
  }
  return turns;
}
