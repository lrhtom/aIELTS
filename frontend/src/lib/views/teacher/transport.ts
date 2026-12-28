import type { Exercise, Skill } from './study';
import { runAssessWorkflow, runGenerateExerciseWorkflow } from '../../site/workflows';

// Only the bundled multiple-choice exercises have a local answer key.
export function checkLocalAnswer(exercise: Exercise, answer: string) {
  if (!exercise.choices || exercise.correct === undefined || !answer) {
    throw new Error('Missing local answer key or selection');
  }
  return Number(answer) === exercise.correct ? 'correct' : 'wrong';
}

// Keep the existing function signatures while delegating to the deterministic Workflow runner.
export async function generate(skill: Skill, topic: string, token: string | null, signal: AbortSignal): Promise<Exercise> {
  const result = await runGenerateExerciseWorkflow(skill, topic, {}, token, signal);
  if (!result.ok || !result.data) {
    throw new Error(result.meta.error ?? 'Workflow unavailable');
  }
  return result.data;
}

export async function assess(skill: Skill, exercise: Exercise, answer: string, token: string | null, signal: AbortSignal) {
  const result = await runAssessWorkflow(skill, exercise, answer, token, signal);
  if (!result.ok || !result.data) {
    throw new Error(result.meta.error ?? 'Workflow unavailable');
  }
  return result.data;
}
