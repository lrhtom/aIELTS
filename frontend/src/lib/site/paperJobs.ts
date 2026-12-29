import { apiClient } from '../api';
import { authStore } from '../auth';
import { jobText as text } from '../i18n/paperJobs';
import { rawState, snapshot } from '../react/view';
import { allowModelRequest } from './consent';
import { generatePaper } from './paperWorkflow';
import type { ExtendedSiteState, ListeningConfig, ReadingConfig, WorkflowRunMeta } from './types';

type Failure = 'interrupted' | 'cancelled' | 'network' | 'timeout' | 'invalid' | 'unavailable' | 'rejected' | 'login';
export type GenerationTask = {
  status: 'waiting' | 'running' | 'failed' | 'ready';
  error?: Failure;
  code?: number;
};
export type PaperJob = GenerationTask & {
  id: string;
  created: number;
  config: ListeningConfig | ReadingConfig;
};
export type GenerationSettings = {
 jobId?:string;
  signal: AbortSignal;
  csrfToken: string | null;
  maxRetries: number;
  onUpdate: (meta: WorkflowRunMeta) => void;
};

type ActiveRun = { controller: AbortController; meta: WorkflowRunMeta | null };
const runs = rawState(new Map<string, ActiveRun>());

export function activeRun(id: string) {
  return runs.value.get(id);
}

function setRun(id: string, run?: ActiveRun) {
  const next = new Map(runs.peek());
  if (run) next.set(id, run);
  else next.delete(id);
  runs.value = next;
}

export function canGenerate() {
  return allowModelRequest(authStore.value.user?.id);
}

// A stopped tab offers explicit recovery. The server reuses the same slot on retry.
export function taskStatus(id: string, task: GenerationTask) {
  if (task.status === 'ready' || task.status === 'failed') return task.status;
  return activeRun(id) ? task.status : 'failed';
}

export function failureMessage(task: GenerationTask) {
  return text.value[task.error ?? 'interrupted'] + (task.code ? ' (HTTP ' + task.code + ')' : '');
}

function failure(error: string | undefined, signal: AbortSignal, remote: boolean): Failure {
  if (signal.aborted) return signal.reason?.name === 'TimeoutError' ? 'timeout' : 'cancelled';
  if (error === 'Delivery uncertain') return 'timeout';
  if (error === 'Invalid paper') return 'invalid';
  if (error === 'Cancelled') return 'cancelled';
  if (error === 'Network unavailable') return 'network';
  if (error?.startsWith('HTTP ')) return 'rejected';
  return remote ? 'invalid' : 'unavailable';
}

export type GenerationStep = {
  task: GenerationTask;
  companion?: GenerationTask;
  remote: boolean;
  prepare: (settings: GenerationSettings | null) => Promise<() => void>;
};

// Commit each completed item independently to the reactive student workspace.
// Never keep session credentials or Workflow response bodies in the persisted task records.
export async function runSteps(id: string, steps: GenerationStep[], maxRetries: number) {
  if (activeRun(id) || !steps.length) return;
  const owner = authStore.value.user?.id;
  const controller = new AbortController();
  setRun(id, { controller, meta: null });
  const unsubscribe = authStore.subscribe((auth) => {
    if (auth.user?.id !== owner) controller.abort();
  });
  try {
    for (const step of steps) {
      const task = step.task;
      if (task.status === 'ready') continue;
      const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(11 * 60_000)]);
      task.status = 'running';
      delete task.error;
      delete task.code;
      if (step.companion) {
        step.companion.status = 'running';
        delete step.companion.error;
        delete step.companion.code;
      }
      setRun(id, { controller, meta: null });
      let error: string | undefined;
      try {
        signal.throwIfAborted();
        const settings = step.remote ? {
          signal,
          jobId:id+"-"+steps.indexOf(step),
          maxRetries,
          csrfToken: apiClient.getCsrfToken(),
          onUpdate(meta: WorkflowRunMeta) {
            error = meta.error;
            if (!signal.aborted) setRun(id, { controller, meta });
          },
        } : null;
        const commit = await step.prepare(settings);
        signal.throwIfAborted();
        commit();
        task.status = 'ready';
      } catch {
        task.status = 'failed';
        task.error = failure(error, signal, step.remote);
        const code = error?.match(/^HTTP (\d{3})$/)?.[1];
        if (code) task.code = Number(code);
        if (task.error === 'cancelled') controller.abort();
      } finally {
        if (step.companion) Object.assign(step.companion, task);
      }
    }
  } finally {
    unsubscribe();
    setRun(id);
  }
}

export function addPaperJob(jobs: PaperJob[], config: PaperJob['config']) {
  jobs.unshift({ id: crypto.randomUUID(), created: Date.now(), config, status: 'waiting' });
  return jobs[0]!;
}

export async function runPaperJob(jobs: PaperJob[], job: PaperJob, ext: ExtendedSiteState) {
  if (activeRun(job.id) || job.status === 'ready' || !jobs.some((item) => item.id === job.id)) return;
  const config = snapshot(job.config);
  let paperId: string | undefined;
  await runSteps(job.id, [{
    task: job,
    remote: true,
    async prepare(settings) {
      if (!settings) throw new Error('Missing Workflow settings');
      const { csrfToken, signal, onUpdate, maxRetries } = settings;
      if ('questionType' in config) {
        const result = await generatePaper(config, csrfToken, signal, onUpdate, maxRetries,job.id);
        const parts = result.data;
        if (!result.ok || !parts?.[0]?.paperId) throw new Error('Missing reading material');
        return () => {
          paperId = parts[0]!.paperId;
          ext.readingPassages.unshift(...parts);
        };
      }
      const result = await generatePaper(config, csrfToken, signal, onUpdate, maxRetries,job.id);
      const parts = result.data;
      if (!result.ok || !parts?.[0]?.paperId) throw new Error('Missing listening material');
      return () => {
        paperId = parts[0]!.paperId;
        ext.listeningSections.unshift(...parts);
      };
    },
  }], ext.aiRetryLimit);
  if (paperId) {
    const index = jobs.findIndex((item) => item.id === job.id);
    if (index >= 0) jobs.splice(index, 1);
  }
  return paperId;
}
