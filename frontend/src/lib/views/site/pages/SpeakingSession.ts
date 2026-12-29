import type { SpeakingSessionRecord } from '../../../site/types';
import { runDeterministicWorkflow, type WorkflowCallback } from '../../../site/workflows';

export type Part = 'part1' | 'part2' | 'part3';
export type PartSession = SpeakingSessionRecord & { partFeedback?: Partial<Record<Part, string>> };
type Turn = SpeakingSessionRecord['turns'][number] & { durationMs?: number };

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

export function assessOral(
  prompt: string,
  answer: string,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate: WorkflowCallback,
  maxRetries: number,
  config?: ReturnType<typeof oralConfig>,
) {
  return runDeterministicWorkflow({
    workflowId: 'assess:speaking',
    endpoint: '/api/v1/workflows/assess',
    input: { skill: 'speaking', mode: 'oral', prompt, answer, config },
    csrfToken,
    signal,
    onUpdate,
    maxRetries,
    validateInput: (input) => (input.prompt.trim() && input.answer.trim() ? null : 'Missing prompt or answer'),
    preparePayload: (input) => input,
    validateSchema(raw) {
      if (!raw || typeof raw !== 'object' || !('feedback' in raw)) return null;
      return typeof raw.feedback === 'string' &&
        oralReport(raw.feedback).band !== null &&
        oralReport(raw.feedback).advice.trim()
        ? raw.feedback.trim()
        : null;
    },
  });
}

export function targetList(input: string) {
  const phrases = input
    .split(/[,，;；\n]/)
    .map((word) => word.trim().replace(/\s+/g, ' '))
    .filter(Boolean);
  return [...new Map(phrases.map((word) => [word.toLowerCase(), word])).values()].slice(0, 50);
}

export function usedTargets(session: SpeakingSessionRecord) {
  const answers = session.turns
    .filter((turn) => turn.role === 'candidate')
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

export function appendAnswer(session: PartSession, durationMs?: number) {
  const text = session.transcriptNotes.trim();
  if (!text) return;
  const index = currentPrompt(session);
  const turnIndex = session.turns.length;
  session.turns.push({ role: 'candidate', text, promptIndex: index, at: Date.now() });
  const submitted: Turn | undefined = session.turns[turnIndex];
  if (submitted && durationMs && Number.isFinite(durationMs) && durationMs > 0) submitted.durationMs = durationMs;
  const part = partAt(session, index);
  if (part && session.partFeedback) delete session.partFeedback[part];
  delete session.submittedAt;
  session.transcriptNotes = '';
  session.feedback = '';
  if (session.mode === 'exam' && index < session.prompts.length - 1 && !answersFor(session, index + 1).length) {
    openPrompt(session, index + 1);
  }
  return session.turns[turnIndex];
}

// Old sessions contain all examiner prompts first and have no reliable per-answer index.
export function assessmentInput(session: SpeakingSessionRecord, turn?: Turn) {
  const candidates = turn ? [turn] : session.turns.filter((item) => item.role === 'candidate');
  const prompt =
    turn?.promptIndex === undefined
      ? session.prompts.map((text, i) => '#' + (i + 1) + ' ' + text).join('\n')
      : (session.prompts[turn.promptIndex] ?? '');
  const answer = candidates
    .map((item) => {
      if (turn || item.promptIndex === undefined) return item.text;
      return '#' + (item.promptIndex + 1) + ' ' + item.text;
    })
    .join('\n');
  return { prompt, answer };
}

export function partAt(session: SpeakingSessionRecord, index: number): Part | undefined {
  if (session.mode !== 'exam' || !session.prompts[index]) return;
  if (session.part !== 'full' && !session.continuedPart3) return session.part;
  const number = /^Part\s*([123])\b/i.exec(session.prompts[index]!)?.[1];
  if (number) return ('part' + number) as Part;
  if (session.continuedPart3) return index === 0 ? 'part2' : 'part3';
  return;
}

export function partReports(session: PartSession) {
  const reports = [];
  if (session.turns.some((turn) => turn.role === 'candidate' && turn.promptIndex === undefined)) return [];
  for (const part of ['part1', 'part2', 'part3'] as const) {
    const indices = session.prompts.flatMap((_, i) => (partAt(session, i) === part ? [i] : []));
    if (!indices.length) continue;
    const missing = indices.filter((i) => !answersFor(session, i).length);
    const turns = session.turns.filter(
      (turn) => turn.role === 'candidate' && turn.promptIndex !== undefined && indices.includes(turn.promptIndex),
    );
    const prompt = indices.map((i) => '#' + (i + 1) + ' ' + session.prompts[i]).join('\n');
    const answer = turns.map((turn) => '#' + (turn.promptIndex! + 1) + ' ' + turn.text).join('\n');
    reports.push({ part, indices, missing, turns, prompt, answer, feedback: session.partFeedback?.[part] });
  }
  return reports;
}

export function oralConfig(session: SpeakingSessionRecord, turn?: Turn, part?: Part) {
  if (session.mode !== 'exam') return;
  const scope = turn
    ? partAt(session, turn.promptIndex ?? -1)
    : (part ?? (session.continuedPart3 ? 'full' : session.part));
  const reports = partReports(session).filter((r) => !part || r.part === part);
  const answers: Turn[] = turn ? [turn] : reports.flatMap((r) => r.turns);
  return {
    part: scope,
    unanswered: turn ? [] : reports.flatMap((r) => r.missing.map((i) => i + 1)),
    recordedSeconds: answers.flatMap((t) =>
      t.durationMs && t.promptIndex !== undefined
        ? [{ question: t.promptIndex + 1, seconds: Math.round(t.durationMs / 1000) }]
        : [],
    ),
  };
}

export function scenarioValid(value: string) {
  return (
    value.length <= 1500 &&
    /\p{L}.*\p{L}/su.test(value.trim()) &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(value)
  );
}

export function scenarioResult(raw: unknown) {
  if (!raw || typeof raw !== 'object' || !('prompt' in raw) || !('passage' in raw)) return null;
  if (
    (raw.prompt !== 'ALLOW' && raw.prompt !== 'BLOCK') ||
    typeof raw.passage !== 'string' ||
    !raw.passage.trim() ||
    raw.passage.length > 1500
  )
    return null;
  return { allowed: raw.prompt === 'ALLOW', message: raw.passage.trim() };
}

export function checkScenario(
  scenario: string,
  modifiers: Record<string, string[]>,
  csrfToken: string | null,
  signal: AbortSignal,
  onUpdate: WorkflowCallback,
) {
  return runDeterministicWorkflow({
    workflowId: 'generate:scenario_check',
    endpoint: '/api/v1/workflows/generate',
    input: { skill: 'speaking', config: { mode: 'scenario_check', scenario, modifiers } },
    csrfToken,
    signal,
    onUpdate,
    maxRetries: 0,
    validateInput: (input) => (scenarioValid(input.config.scenario) ? null : 'Invalid scenario'),
    preparePayload: (input) => input,
    validateSchema: scenarioResult,
  });
}
