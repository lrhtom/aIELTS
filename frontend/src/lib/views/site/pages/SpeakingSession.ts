import type { SpeakingSessionRecord } from '../../../site/types';
import { runDeterministicWorkflow, type WorkflowCallback } from '../../../site/workflows';

type Turn = SpeakingSessionRecord['turns'][number];

export const dimensions = ['grammar', 'vocab', 'relevance', 'coherence', 'depth'] as const;

export function oralReport(raw: string) {
  const plain = { advice: raw, scores: [] as number[], band: null };
  try {
    const data = JSON.parse(raw);
    if (!data || typeof data !== 'object') return plain;
    const scores = dimensions.map((key): number => data[key]);
    if (!scores.every((score) => Number.isFinite(score) && score >= 0 && score <= 9)) return plain;
    const average = scores.reduce((total, score) => total + score, 0) / scores.length;
    const advice = typeof data.advice === 'string' ? data.advice : '';
    return { advice, scores, band: Math.round(average * 2) / 2 };
  } catch {
    return plain;
  }
}

export function assessOral(prompt: string, answer: string, csrfToken: string | null,
  signal: AbortSignal, onUpdate: WorkflowCallback, maxRetries: number) {
  return runDeterministicWorkflow({
    workflowId: 'assess:speaking', endpoint: '/api/v1/workflows/assess',
    input: { skill: 'speaking', mode: 'oral', prompt, answer },
    csrfToken, signal, onUpdate, maxRetries,
    validateInput: (input) => input.prompt.trim() && input.answer.trim() ? null : 'Missing prompt or answer',
    preparePayload: (input) => input,
    validateSchema(raw) {
      if (!raw || typeof raw !== 'object' || !('feedback' in raw)) return null;
      return typeof raw.feedback === 'string' && raw.feedback.trim() ? raw.feedback.trim() : null;
    },
  });
}

export function targetList(input: string) {
  const phrases = input.split(/[,，;；\n]/).map((word) => word.trim().replace(/\s+/g, ' ')).filter(Boolean);
  return [...new Map(phrases.map((word) => [word.toLowerCase(), word])).values()].slice(0, 50);
}

export function usedTargets(session: SpeakingSessionRecord) {
  const answers = session.turns.filter((turn) => turn.role === 'candidate')
    .map((turn) => turn.text.toLowerCase().replace(/\s+/g, ' '));
  return (session.targetWords ?? []).filter((word) => {
    const value = word.toLowerCase().replace(/[.*+?^$()|[\]\\]/g, '\\$&');
    const pattern = new RegExp('(?:^|[^a-z])' + value + '(?![a-z])');
    return answers.some((answer) => pattern.test(answer));
  });
}

export function answersFor(session: SpeakingSessionRecord, index: number) {
  return session.turns.filter((turn) => turn.role === 'candidate' && turn.promptIndex === index);
}

export function currentPrompt(session: SpeakingSessionRecord) {
  const latest = session.turns.at(-1);
  return latest?.promptIndex !== undefined && session.prompts[latest.promptIndex] ? latest.promptIndex : 0;
}

export function openPrompt(session: SpeakingSessionRecord, index: number) {
  if (!session.prompts[index] || currentPrompt(session) === index) return;
  session.turns.push({ role: 'examiner', text: session.prompts[index], promptIndex: index, at: Date.now() });
}

export function appendAnswer(session: SpeakingSessionRecord) {
  const text = session.transcriptNotes.trim();
  if (!text) return;
  const index = currentPrompt(session);
  session.turns.push({ role: 'candidate', text, promptIndex: index, at: Date.now() });
  session.transcriptNotes = '';
  session.feedback = '';
  if (session.mode === 'exam' && index < session.prompts.length - 1 && !answersFor(session, index + 1).length) {
    openPrompt(session, index + 1);
  }
}

// Old sessions contain all examiner prompts first and have no reliable per-answer index.
export function assessmentInput(session: SpeakingSessionRecord, turn?: Turn) {
  const candidates = turn ? [turn] : session.turns.filter((item) => item.role === 'candidate');
  const prompt = turn?.promptIndex === undefined
    ? session.prompts.map((text, i) => '#' + (i + 1) + ' ' + text).join('\n')
    : session.prompts[turn.promptIndex] ?? '';
  const answer = candidates.map((item) => {
    if (turn || item.promptIndex === undefined) return item.text;
    return '#' + (item.promptIndex + 1) + ' ' + item.text;
  }).join('\n');
  return { prompt, answer };
}
