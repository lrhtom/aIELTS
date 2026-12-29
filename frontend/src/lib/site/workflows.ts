import { sessionFetch } from '../api/session-fetch';
import type { Exercise, Skill } from '../views/teacher/study';
import { allowModelRequest } from './consent';
import { get } from '../react/store';
import { authStore } from '../auth';
import type { WorkflowRunMeta, WorkflowStage, WorkflowStageId } from './types';

const STAGE_ORDER: WorkflowStageId[] = [
  'validate',
  'prepare',
  'invoke',
  'parse',
  'schema',
  'retry',
  'process',
  'persist',
];

export type WorkflowCallback = (meta: WorkflowRunMeta) => void;

export interface WorkflowResult<T> {
  ok: boolean;
  data?: T;
  meta: WorkflowRunMeta;
}

export interface WorkflowOptions<TInput, TOutput> {
  jobId?:string;
  workflowId: string;
  endpoint: string;
  input: TInput;
  csrfToken: string | null;
  signal: AbortSignal;
  maxRetries?: number;
  validateInput: (input: TInput) => string | null;
  preparePayload: (input: TInput) => Record<string, unknown>;
  validateSchema: (raw: unknown) => TOutput | null;
  postProcess?: (data: TOutput) => TOutput;
  onUpdate?: WorkflowCallback;
}

function createStages(): WorkflowStage[] {
  return STAGE_ORDER.map((id) => ({ id, status: 'idle' }));
}

function setStage(meta: WorkflowRunMeta, id: WorkflowStageId, status: WorkflowStage['status'], detail?: string): WorkflowRunMeta {
  return {
    ...meta,
    stages: meta.stages.map((s) => (s.id === id ? { ...s, status, detail } : s)),
  };
}

/**
 * Deterministic Workflow runner for all non-Agent AI tasks (generation, grading, parsing,
 * stories, workshop HTML, analytics summaries, and teacher grading drafts).
 * No autonomous Agent loop is used here.
 */
export async function runDeterministicWorkflow<TInput, TOutput>(
  options: WorkflowOptions<TInput, TOutput>,
): Promise<WorkflowResult<TOutput>> {
  const maxRetries = Math.min(Math.max(options.maxRetries ?? 1, 0), 2);
  let meta: WorkflowRunMeta = {
    workflowId: options.workflowId,
    endpoint: options.endpoint,
    startedAt: Date.now(),
    attempts: 0,
    stages: createStages(),
  };

  const emit = () => options.onUpdate?.({ ...meta, stages: meta.stages.map((s) => ({ ...s })) });

  // 1. Input validation
  meta = setStage(meta, 'validate', 'running');
  emit();
  const inputError = options.validateInput(options.input);
  if (inputError) {
    meta = { ...setStage(meta, 'validate', 'error', inputError), finishedAt: Date.now(), error: inputError };
    emit();
    return { ok: false, meta };
  }
  meta = setStage(meta, 'validate', 'done');
  const owner=get(authStore).user?.id;
  if (!allowModelRequest(owner)) {
    meta = { ...setStage(meta, 'invoke', 'skipped'), finishedAt: Date.now(), error: 'Cancelled' };
    emit();
    return { ok: false, meta };
  }

  // 2. Payload preparation
  meta = setStage(meta, 'prepare', 'running');
  emit();
  const payload = options.preparePayload(options.input);
  meta = setStage(meta, 'prepare', 'done');
  emit();

  // 3..6. Model invocation -> structured parse -> JSON Schema check -> bounded retry
  let parsedOutput: TOutput | null = null;
  let lastError = 'Workflow unavailable';

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    options.signal.throwIfAborted();
    meta = { ...meta, attempts: attempt + 1 };
    if (attempt > 0) {
      meta = setStage(meta, 'retry', 'running', `attempt ${attempt + 1}`);
      emit();
    } else {
      meta = setStage(meta, 'retry', 'skipped');
    }

    meta = setStage(meta, 'invoke', 'running');
    emit();

    let response: Response;
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      if (options.csrfToken) headers.set('X-CSRF-Token', options.csrfToken);
      if(owner)headers.set('X-Workflow-Owner',owner)
 headers.set('Prefer','respond-async')
 if(options.jobId)headers.set('X-Workflow-Slot',options.jobId)
 response = await sessionFetch(options.endpoint, {
        method: 'POST',
        headers,
        signal: options.signal,
        credentials: 'same-origin',
        mode: 'same-origin',
        redirect: 'error',
        body: JSON.stringify(payload),
      });
 // An interrupted tab can rejoin the same request by submitting its saved slot.
 while(response.status===202){
 const {job}=await response.json()
 if(typeof job!=='string'|| !/^[a-f0-9]{64}$/.test(job))throw Error('Invalid job')
 await new Promise<void>(resolve=>setTimeout(resolve,1500))
 options.signal.throwIfAborted()
 if(owner!==get(authStore).user?.id)throw Error('Account changed')
 response=await sessionFetch('/api/v1/workflows/jobs/'+job,{credentials:'same-origin',mode:'same-origin',cache:'no-store',redirect:'error',signal:options.signal})
 }
 if(owner!==get(authStore).user?.id)throw Error('Account changed')
 
    } catch {
      lastError = options.signal.aborted ? 'Cancelled' : 'Network unavailable';
      meta = setStage(meta, 'invoke', 'error', lastError);
      emit();
      // Delivery is uncertain. The model may already have incurred a charge.
      break;
    }

    if (!response.ok) {
      lastError = `HTTP ${response.status}`;
      meta = setStage(meta, 'invoke', 'error', lastError);
      emit();
      if (response.headers.get('X-Retry-Safe') !== 'true') break;
      continue;
    }
    meta = setStage(meta, 'invoke', 'done');

    meta = setStage(meta, 'parse', 'running');
    emit();
    let rawJson: unknown;
    try {
      rawJson = await response.json();
 const serverOwner=response.headers.get('X-Workflow-Owner')
 if(owner!==get(authStore).user?.id||(serverOwner&&serverOwner!==owner))throw Error('Account changed')
    } catch {
      lastError = 'Invalid JSON';
      meta = setStage(meta, 'parse', 'error', lastError);
      emit();
      continue;
    }
    meta = setStage(meta, 'parse', 'done');

    meta = setStage(meta, 'schema', 'running');
    emit();
    const validated = options.validateSchema(rawJson);
    if (!validated) {
      lastError = 'Schema mismatch';
      meta = setStage(meta, 'schema', 'error', lastError);
      emit();
      continue;
    }
    meta = setStage(meta, 'schema', 'done');
    if (attempt > 0) meta = setStage(meta, 'retry', 'done', `recovered #${attempt + 1}`);
    parsedOutput = validated;
    break;
  }

  if (!parsedOutput) {
    meta = { ...meta, finishedAt: Date.now(), error: lastError };
    emit();
    return { ok: false, meta };
  }

  // 7. Post-processing
  meta = setStage(meta, 'process', 'running');
  emit();
  const processed = options.postProcess ? options.postProcess(parsedOutput) : parsedOutput;
  meta = setStage(meta, 'process', 'done');

  // 8. Persist / ready for display
  meta = { ...setStage(meta, 'persist', 'done'), finishedAt: Date.now() };
  emit();
  return { ok: true, data: processed, meta };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

export function runGenerateExerciseWorkflow(
  skill: Skill,
  topic: string,
  config: Record<string, unknown>,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate?: WorkflowCallback,
  maxRetries = 1,
): Promise<WorkflowResult<Exercise>> {
  return runDeterministicWorkflow({
    workflowId: `generate:${skill}`,
    endpoint: '/api/v1/workflows/generate',
    input: { skill, topic, config },
    csrfToken,
    signal,
    maxRetries,
    onUpdate,
    validateInput: (input) => (input.topic.length > 200 ? 'Topic exceeds 200 characters' : null),
    preparePayload: (input) => ({ skill: input.skill, topic: input.topic.trim(), config: input.config }),
    validateSchema: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      if (!isNonEmptyString(obj.prompt)) return null;
      if (skill === 'reading' || skill === 'listening') {
        if (!isNonEmptyString(obj.passage)) return null;
        return {
          prompt: obj.prompt.trim(),
          passage: obj.passage.trim(),
          choices: Array.isArray(obj.choices) && obj.choices.every((c) => typeof c === 'string') ? obj.choices : undefined,
          correct: typeof obj.correct === 'number' ? obj.correct : undefined,
          explanation: typeof obj.explanation === 'string' ? obj.explanation : undefined,
        };
      }
      return {
        prompt: obj.prompt.trim(),
        passage: isNonEmptyString(obj.passage) ? obj.passage.trim() : undefined,
      };
    },
  });
}

export function runAssessWorkflow(
  skill: Skill,
  exercise: Exercise,
  answer: string,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate?: WorkflowCallback,
  maxRetries = 1,
): Promise<WorkflowResult<string>> {
  return runDeterministicWorkflow({
    workflowId: `assess:${skill}`,
    endpoint: '/api/v1/workflows/assess',
    input: { skill, exercise, answer },
    csrfToken,
    signal,
    maxRetries,
    onUpdate,
    validateInput: (input) => (!input.answer.trim() ? 'Answer is empty' : null),
    preparePayload: (input) => ({
      skill: input.skill,
      prompt: input.exercise.prompt,
      passage: input.exercise.passage,
      table: input.exercise.table,
      answer: input.answer.trim(),
    }),
    validateSchema: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const obj = raw as Record<string, unknown>;
      return isNonEmptyString(obj.feedback) ? obj.feedback.trim() : null;
    },
  });
}

export function runVocabParseWorkflow(
  rawText: string,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate?: WorkflowCallback,
): Promise<WorkflowResult<{ word: string; meaning: string }[]>> {
  return runDeterministicWorkflow({
    workflowId: 'vocab:parse',
    endpoint: '/api/v1/workflows/generate',
    input: { rawText },
    csrfToken,
    signal,
    maxRetries: 0,
    onUpdate,
    validateInput: (i) => (!i.rawText.trim() ? 'Input text is empty' : null),
    preparePayload: (i) => ({ skill: 'vocab_parse', text: i.rawText.trim() }),
    validateSchema: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const list = (raw as Record<string, unknown>).words;
      if (!Array.isArray(list)) return null;
      const cleaned = list
        .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .filter((item) => isNonEmptyString(item.word) && isNonEmptyString(item.meaning))
        .map((item) => ({ word: String(item.word).trim(), meaning: String(item.meaning).trim() }));
      return cleaned.length ? cleaned : null;
    },
  });
}

export function runWorkshopGenerateWorkflow(
  title: string,
  description: string,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate?: WorkflowCallback,
 originalHtml?:string,
): Promise<WorkflowResult<{ html: string }>> {
  return runDeterministicWorkflow({
    workflowId: 'workshop:generate',
    endpoint: '/api/v1/workflows/generate',
    input: { title, description },
    csrfToken,
    signal,
    maxRetries: 0,
    onUpdate,
    validateInput: (i) => (!i.title.trim() ? 'Title required' : null),
    preparePayload: (i) => ({ skill: 'workshop',text:originalHtml, title: i.title.trim(), description: i.description.trim() }),
    validateSchema: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const html = (raw as Record<string, unknown>).html;
      return isNonEmptyString(html) ? { html } : null;
    },
  });
}

export function runTeacherAssistWorkflow(
  skill: Skill | 'vocab' | 'mock',
  prompt: string,
  submissionText: string,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate?: WorkflowCallback,
): Promise<WorkflowResult<string>> {
  return runDeterministicWorkflow({
    workflowId: 'classroom:assist',
    endpoint: '/api/v1/workflows/assess',
    input: { skill, prompt, submissionText },
    csrfToken,
    signal,
    maxRetries: 0,
    onUpdate,
    validateInput: (i) => (!i.submissionText.trim() ? 'Submission is empty' : null),
    preparePayload: (i) => ({ skill: i.skill, mode: 'teacher_draft', prompt: i.prompt, answer: i.submissionText }),
    validateSchema: (raw) => {
      if (!raw || typeof raw !== 'object') return null;
      const feedback = (raw as Record<string, unknown>).feedback;
      return isNonEmptyString(feedback) ? feedback.trim() : null;
    },
  });
}
