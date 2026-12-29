import { sessionFetch } from '../api/session-fetch';
import { get } from '../react/store';
import { authStore } from '../auth';

const maxReconnects = 10;
const deadline = 11 * 60_000;

function wait(ms: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    function abort() {
      clearTimeout(timer);
      reject(signal.reason);
    }
    signal.addEventListener('abort', abort, { once: true });
  });
}

function transient(response: Response) {
  // Explicit failures are terminal here. Only the workflow runner may retry
  // a unit after the server has classified it as safe to retry.
  return !response.headers.has('X-Workflow-State') && !response.headers.has('X-Retry-Safe') &&
    [502, 503, 504].includes(response.status);
}

// A dropped gateway response must never cause another billable request.
// After submission all reconnects are read-only, including a lost first 202.
export async function submitWorkflow(
  endpoint: string, payload: Record<string, unknown>, owner: string | undefined,
  csrf: string | null, signal: AbortSignal, slot?: string,
) {
  const headers = new Headers({ 'Content-Type': 'application/json', Prefer: 'respond-async' });
  if (csrf) headers.set('X-CSRF-Token', csrf);
  if (owner) headers.set('X-Workflow-Owner', owner);
  if (slot) headers.set('X-Workflow-Slot', slot);
  const paper = endpoint === '/api/v1/workflows/generate' && payload.mode === 'paper' && !!slot && !!owner;
  const body = JSON.stringify(payload);
  const session = { credentials: 'same-origin', mode: 'same-origin', redirect: 'error', cache: 'no-store' } as const;
  const checkOwner = () => {
    signal.throwIfAborted();
    if (owner !== get(authStore).user?.id) throw Error('Account changed');
  };
  const checkResponse = (response: Response) => {
    checkOwner();
    const target = response.headers.get('X-Workflow-Owner');
    if (target && target !== owner) throw Error('Account changed');
  };

  checkOwner();
  let response: Response | undefined;
  try {
    response = await sessionFetch(endpoint, { ...session, method: 'POST', headers, body, signal });
  } catch (error) {
    if (!paper) throw error;
  }
  const stopAt = Date.now() + deadline;
  let job: string | undefined;
  let reconnects = 0;
  for (;;) {
    checkOwner();
    if (response) checkResponse(response);
    if (response?.status === 202) {
      const result = await response.json().catch(() => null);
      if (typeof result?.job === 'string' && /^[a-f0-9]{64}$/.test(result.job)) {
        if (job && job !== result.job) throw Error('Job changed');
        job = result.job;
        reconnects = 0;
      } else {
        response = undefined;
      }
    } else if (response && !transient(response)) {
      return response;
    }
    if (!job && !paper) {
      if (response) return response;
      throw Error('Missing job');
    }
    if (!response || transient(response)) {
      if (++reconnects > maxReconnects) {
        if (response) return response;
        throw Error('Workflow status unavailable');
      }
    }
    if (Date.now() >= stopAt) throw Error('Workflow status timed out');
    await wait(reconnects ? Math.min(8000, 500 * 2 ** (reconnects - 1)) : 1500, signal);
    checkOwner();
    const readSignal = AbortSignal.any([signal, AbortSignal.timeout(20_000)]);
    try {
      response = job
        ? await sessionFetch('/api/v1/workflows/jobs/' + job, { ...session, signal: readSignal })
        : await sessionFetch(endpoint + '/lookup', { ...session, method: 'POST', headers, body, signal: readSignal });
    } catch {
      response = undefined;
    }
  }
}
