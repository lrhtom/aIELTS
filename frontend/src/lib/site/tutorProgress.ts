import { isPhase, isSubject, type Phase, type Subject } from '../i18n/tutorProgress';

type Outcome = 'done' | 'failed' | 'cancelled' | 'retried';
export const retryLimit = 10;
const historyLimit = 512;
export type Step = { phase: Phase; retry?: number; subject?: Subject; status: Outcome | 'running' };
const outcomes = new Set(['done', 'failed', 'cancelled', 'retried', 'running']);
const edits = new Map<string, Subject>([
  ['study.save_note', 'newNote'],
  ['study.create_todo', 'newTodo'],
  ['study.update_todo', 'todoChange'],
  ['study.draft_plan', 'newPlan'],
  ['study.update_study_plan', 'target'],
  ['study.add_vocabulary', 'vocabulary'],
  ['study.create_flashcards', 'cards'],
  ['study.add_to_mistakes', 'errorBook'],
  ['study.schedule_review', 'review'],
  ['study.save_memory', 'remember'],
  ['study.batch', 'changes'],
  ['study.save_word', 'word'],
  ['study.draft_card', 'card'],
]);

function retryNumber(phase: Phase, value: unknown) {
  if (
    phase === 'retrying' &&
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= retryLimit
  )
    return { retry: value };
  return {};
}

// Persist public labels only. A history record may predate this UI or come from another device.
export function visibleSteps(value: unknown): Step[] {
  if (!Array.isArray(value)) return [];
  return value.slice(0, historyLimit).flatMap((step) => {
    if (!step || !isPhase(step.phase) || !outcomes.has(step.status)) return [];
    const subject = isSubject(step.subject) ? step.subject : undefined;
    return [{ phase: step.phase, subject, status: step.status, ...retryNumber(step.phase, step.retry) }];
  });
}

export function createProgress(show?: (steps: Step[]) => void) {
  const steps: Step[] = [];
  function finish(status: Outcome) {
    const last = steps.at(-1);
    if (last?.status === 'running') last.status = status;
  }
  function publish() {
    show?.(steps.map((step) => ({ ...step })));
  }
  function begin(phase: Phase, subject?: unknown, retry?: unknown) {
    if (steps.length >= historyLimit) return;
    if (phase === 'retrying') {
      // A failed request may already have a terminal marker.
      const last = steps.at(-1);
      if (last?.status === 'failed') last.status = 'retried';
      finish('retried');
    } else finish('done');
    steps.push({
      phase,
      ...retryNumber(phase, retry),
      subject: isSubject(subject) ? subject : undefined,
      status: 'running',
    });
    publish();
  }
  function end(status: Outcome) {
    finish(status);
    publish();
  }
  function batch(actions: { action: string }[], ok: boolean) {
    const outcome = ok ? 'done' : 'failed';
    finish(outcome);
    for (const { action } of actions) {
      const subject = edits.get(action);
      if (subject && steps.length < historyLimit)
        steps.push({ phase: action.includes('plan') ? 'planning' : 'editing', subject, status: outcome });
    }
    publish();
  }
  return { begin, end, batch };
}
