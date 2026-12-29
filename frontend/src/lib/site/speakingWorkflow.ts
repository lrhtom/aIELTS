import { authStore } from '../auth';
import { apiClient } from '../api';
import { runDeterministicWorkflow, type WorkflowCallback } from './workflows';
import type { SpeakingPart } from './types';

export const counts = { part1: 10, part2: 1, part3: 6 } as const;
type Part = keyof typeof counts;
type Question = { topic: string; question: string };
type Interview = Partial<Record<Part, Question[]>>;
type Inputs = { part: SpeakingPart; topic: string; targetWords: string[]; part2Topic?: string };
type Run = { owner: string; id: string; key: string; parts: Interview };

export function readQuestions(raw: unknown, part: Part): Question[] | null {
  if (!raw || typeof raw !== 'object' || !('questions' in raw)) return null;
  if (!Array.isArray(raw.questions) || raw.questions.length !== counts[part]) return null;
  const result: Question[] = [];
  for (const row of raw.questions) {
    if (typeof row?.topic !== 'string' || !row.topic.trim() || typeof row.question !== 'string' || !row.question.trim()) return null;
    result.push({ topic: row.topic.trim(), question: row.question.trim() });
  }
  return result;
}

// Store only a random slot ID in the tab. The server keys each result by
// owner, model, input and slot. Retrying after navigation can rejoin it.
export function generationSlot(owner: string, reset = false) {
  const key = 'oral-generation:' + owner;
  try {
    if (reset) sessionStorage.removeItem(key);
    const saved = sessionStorage.getItem(key);
    if (saved) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem(key, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

export function createOralRun(owner: string, input: Inputs, previous?: Run): Run {
  const key = JSON.stringify(input);
  if (previous?.owner === owner && previous.key === key) return previous;
  return { owner, id: generationSlot(owner), parts: {}, key };
}

export async function generateInterview(
  input: Inputs, run: Run, signal: AbortSignal, update: WorkflowCallback, stage: (part: Part) => void,
) {
  const parts: Part[] = input.part === 'full' ? ['part1', 'part2', 'part3'] : [input.part];
  const prompts: string[] = [];
  for (const part of parts) {
    signal.throwIfAborted();
    if (authStore.value.user?.id !== run.owner || run.key !== JSON.stringify(input)) throw Error('Interview settings changed');
    let questions = run.parts[part];
    if (!questions) {
      stage(part);
      const part2Topic = part === 'part3' ? run.parts.part2?.[0]?.topic ?? input.part2Topic : undefined;
      const topic = (part2Topic || input.topic).slice(0, 200);
      const config = { mode: part, questionCount: counts[part], targetWords: input.targetWords, part2Topic };
      const result = await runDeterministicWorkflow({
        workflowId: 'generate:speaking:' + part, endpoint: '/api/v1/workflows/generate',
        jobId: run.id + '-' + part, input: { skill: 'speaking', topic, config }, signal,
        csrfToken: apiClient.getCsrfToken(), onUpdate: update, maxRetries: 0,
        validateInput: () => null, preparePayload: (value) => value, validateSchema: (raw) => readQuestions(raw, part),
      });
      signal.throwIfAborted();
      if (!result.ok || !result.data || authStore.value.user?.id !== run.owner) throw Error('Oral generation incomplete');
      questions = result.data;
      run.parts[part] = questions;
    }
    const prefix = input.part === 'full' ? 'Part ' + part.slice(-1) + ' · ' : '';
    prompts.push(...questions.map(({ question }) => prefix + question));
  }
  return { prompts, cueTopic: run.parts.part2?.[0]?.topic };
}
