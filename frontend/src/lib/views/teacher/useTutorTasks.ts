import { useCallback, useEffect, useRef, useState } from 'react';
import { siteRequest, SiteError } from '../../site/backend';

type Problem =
  | 'storage' | 'unknown' | 'context' | 'access' | 'model' | 'interrupted'
  | 'quota' | 'requests' | 'credit' | 'budget' | 'provider' | 'format';
export type TutorTask = {
  thread: string;
  id: string;
  goal: string;
  model: string;
  created: number;
  updated: number;
  status: 'queued' | 'running' | 'completed' | 'cancelled' | 'paused' | 'failed';
  steps: string[];
  outputs: string[];
  retries?: number;
  mockSets?: number;
  savedSets?: number;
  problem: Problem | '';
  result: string;
};
type Mailbox = { revision: number; task: TutorTask | null; recent: TutorTask[] | null };
type Action = 'pause' | 'resume' | 'cancel';
const path = 'agent/tasks';
export function inProgress(task?: TutorTask | null) {
  return task?.status === 'queued' || task?.status === 'running';
}

// Each server response is versioned. Ignore delayed polls and never replay
// control requests automatically after losing a network connection.
export function useTutorTasks(
  account: string | undefined,
  model: string | undefined,
  modelRevision: number | undefined,
  refreshToken: number,
) {
  const [box, setBox] = useState<Mailbox>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(0);
  const [reload, setReload] = useState(0);
  const request = useRef<AbortController | null>(null);
  const accept = useCallback((incoming: Mailbox) => {
    setBox((current) => (!current || current.revision <= incoming.revision ? incoming : current));
    setError(0);
  }, []);
  const refresh = () => setReload((x) => x + 1);
  const running = inProgress(box?.task);
  useEffect(() => {
    setBox(undefined);
    setBusy(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [account]);
  useEffect(() => {
    if (!account || busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    let timer: ReturnType<typeof setTimeout>;
    async function poll() {
      try {
        const state = await siteRequest<Mailbox>(path, undefined, 'GET', signal);
        if (signal.aborted) return;
        accept(state);
        if (inProgress(state.task)) timer = setTimeout(poll, 1800);
        else if (state.task?.status === 'paused' || state.task?.status === 'failed')
          timer = setTimeout(poll, 10000);
      } catch (e) {
        if (signal.aborted) return;
        setError(e instanceof SiteError ? e.status : 500);
        if (running || refreshToken) timer = setTimeout(poll, 5000);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [account, refreshToken, busy, accept, reload, running]);

  async function command(action: Action) {
    if (!account || !box || request.current) return false;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError(0);
    try {
      const incoming = await siteRequest<Mailbox>(
        path,
        { account, model, modelRevision, action, revision: box.revision, id: box.task?.id },
        'POST',
        controller.signal,
      );
      if (controller.signal.aborted) return false;
      accept(incoming);
      return true;
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof SiteError ? e.status : 500);
      return false;
    } finally {
      if (request.current === controller) {
        request.current = null;
        setBusy(false);
      }
    }
  }
  return { box, error, busy, running, refresh, command };
}
