import { isDueToday } from './fsrs';
import type { LearningPlan, PlanWord } from './types';
import { runDeterministicWorkflow, type WorkflowCallback } from './workflows';

export type PlanActivity = 'article' | 'story';

export function planPath(id: string, mode?: PlanActivity | 'cards') {
  const encoded = encodeURIComponent(id);
  if (mode === 'cards') return '/vocabulary/flashcard/doing?planId=' + encoded;
  const suffix = mode === 'article' ? '/article-copy' : mode === 'story' ? '/story' : '';
  return '/vocabulary/plans/' + encoded + suffix;
}

export function studiedIds(plan: LearningPlan, today: string) {
  if (plan.lockedDay !== today) return new Set<string>();
  const existing = new Set(plan.words.map((entry) => entry.id));
  return new Set(plan.studiedTodayIds.filter((id) => existing.has(id)));
}

export function sessionWords(plan: LearningPlan, today: string, now = Date.now()) {
  const studied = studiedIds(plan, today);
  const carry: PlanWord[] = [];
  const due: PlanWord[] = [];
  const fresh: PlanWord[] = [];
  for (const word of plan.words) {
    if (studied.has(word.id)) continue;
    if (word.fsrs.state === 0) fresh.push(word);
    else if (word.fsrs.dueAt <= now) due.push(word);
    else if ([1, 3].includes(word.fsrs.state) && isDueToday(word.fsrs, now) && plan.lockedDay === today) carry.push(word);
  }
  const byDue = (a: PlanWord, b: PlanWord) => a.fsrs.dueAt - b.fsrs.dueAt;
  const remaining = Math.max(0, plan.dailyCount - studied.size);
  return [...carry.sort(byDue), ...due.sort(byDue), ...fresh.sort(byDue)].slice(0, Math.max(carry.length, remaining));
}

export function practiceWords(plan: LearningPlan, today: string) {
  const session = sessionWords(plan, today);
  if (session.length) return session;
  const studied = studiedIds(plan, today);
  return plan.words.filter((item) => studied.has(item.id)).slice(0, plan.dailyCount);
}

export function normalizeCopy(value: string) {
  return value.replace(/\r\n?/g, '\n').replace(/\p{Zs}/gu, ' ').replace(/[‐‑‒–—―]/g, '-')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/…/g, '...').replace(/\uFEFF/g, '');
}

export type Segment = { text: string; word?: string; start: number; end: number };

export function scanPassage(raw: string, words: string[], story = false) {
  const meanings = new Map<string, string>();
  const clean = story ? raw.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, (_, word: string, meaning: string) => {
    meanings.set(word.trim().toLowerCase(), meaning.trim());
    return word.trim();
  }) : raw;
  const text = normalizeCopy(clean);
  const targets = [...new Set(words.map((item) => normalizeCopy(item).trim().toLowerCase()).filter(Boolean))];
  const starts = new Map<string, string[]>();
  for (const word of targets.slice().sort((a, b) => b.length - a.length)) {
    const initial = word[0]!;
    const candidates = starts.get(initial) ?? [];
    candidates.push(word);
    starts.set(initial, candidates);
  }
  const segments: Segment[] = [];
  const found = new Set<string>();
  const lower = text.toLowerCase();
  let offset = 0;
  for (let start = 0; start < text.length; start++) {
    if (start && /[a-z0-9]/.test(lower[start - 1]!)) continue;
    const word = starts.get(lower[start]!)?.find((value) => lower.startsWith(value, start)
      && !/[a-z0-9]/.test(lower[start + value.length] ?? ''));
    if (!word) continue;
    if (start > offset) segments.push({ text: text.slice(offset, start), start: offset, end: start });
    found.add(word);
    offset = start + word.length;
    segments.push({ text: text.slice(start, offset), start, end: offset, word });
    start = offset - 1;
  }
  if (offset < text.length) segments.push({ text: text.slice(offset), start: offset, end: text.length });
  return { text, segments, meanings, found: [...found], missing: targets.filter((target) => !found.has(target)) };
}

export function passagePages(segments: Segment[], maxChars = 1300) {
  const pages: Segment[][] = [];
  let current: Segment[] = [];
  let length = 0;
  for (const segment of segments) {
    const pieces = segment.word ? [segment.text] : segment.text.split(/(?<=\s)/);
    let start = segment.start;
    for (const text of pieces) {
      if (current.length && length + text.length > maxChars) {
        pages.push(current);
        current = [];
        length = 0;
      }
      const end = start + text.length;
      const last = current.at(-1);
      if (last && !last.word && !segment.word) {
        last.text += text;
        last.end = end;
      } else current.push({ ...segment, text, start, end });
      start = end;
      length += text.length;
    }
  }
  if (current.length) pages.push(current);
  return pages;
}

export function copyProgress(text: string, draft: string) {
  const typed = normalizeCopy(draft).slice(0, text.length);
  let matches = 0;
  for (let i = 0; i < typed.length; i++) if (typed[i] === text[i]) matches++;
  return {
    typed, total: text.length, accuracy: typed.length ? Math.round(100 * matches / typed.length) : 100,
    complete: !!text.length && typed.length === text.length,
  };
}

export function validTargets(words: string[]) {
  const encoder = new TextEncoder();
  return words.length > 0 && words.length <= 500 && words.every((word) => word.trim() && encoder.encode(word).length <= 500);
}

export async function generatePassage(skill: PlanActivity, topic: string, words: string[], settings: {
  signal: AbortSignal; csrfToken: string | null; maxRetries: number; onUpdate: WorkflowCallback;
}) {
  let missing: string[] = [];
  const result = await runDeterministicWorkflow({
    ...settings, workflowId: 'generate:' + skill, endpoint: '/api/v1/workflows/generate',
    input: { skill, topic, config: { words } },
    validateInput: () => validTargets(words) ? null : 'Invalid target words',
    preparePayload: (input) => input,
    validateSchema(raw) {
      if (!raw || typeof raw !== 'object') return null;
      const { prompt, passage, explanation } = raw as Record<string, unknown>;
      if (typeof prompt !== 'string' || !prompt.trim() || typeof passage !== 'string' || !passage.trim()
        || typeof explanation !== 'string' || !explanation.trim()) return null;
      missing = scanPassage(passage, words, skill === 'story').missing;
      return missing.length ? null : { title: prompt.trim(), text: passage.trim(), translation: explanation.trim() };
    },
  });
  return { ...result, missing };
}

export function finishPractice(plan: LearningPlan, activity: PlanActivity, targets: string[], today: string, now = Date.now()) {
  if (!targets.length || (activity === 'article' ? plan.articleCopyDone : plan.storyModeDone)) return;
  const targetSet = new Set(targets);
  const complete = studiedIds(plan, today);
  const days = Math.max(0, Math.min(365, Math.floor(plan.articleReviewDays ?? 7)));
  const due = new Date(now);
  if (days) due.setHours(24 * days, 0, 0, 0);
  for (const entry of plan.words) {
    if (!targetSet.has(normalizeCopy(entry.word).trim().toLowerCase()) || complete.has(entry.id)) continue;
    const state = entry.fsrs;
    entry.fsrs = {
      ...state, state: 2, dueAt: due.getTime(), lastReviewAt: now, stability: Math.max(1, state.stability),
      reps: state.reps + 1, version: state.version + 1,
    };
    if (days) complete.add(entry.id);
  }
  plan.lockedDay = today;
  plan.studiedTodayIds = [...complete];
  if (activity === 'article') plan.articleCopyDone = true;
  else {
    plan.storyModeDone = true;
    plan.storyModeStage = 3;
  }
}
