import { scheduleLocalFsrs, type Rating } from './fsrs';
import type { LearningPlan, PlanWord, ReviewUndoSnapshot } from './types';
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
    if (word.progress?.day === today) carry.push(word);
    else if (word.fsrs.state === 0) fresh.push(word);
    else if (word.fsrs.dueAt <= now) due.push(word);
  }
  const byDue = (a: PlanWord, b: PlanWord) => a.fsrs.dueAt - b.fsrs.dueAt;
  const remaining = Math.max(0, plan.dailyCount - studied.size);
  const first = [...due.sort(byDue), ...fresh.sort(byDue)].slice(0, Math.max(0, remaining - carry.length));
  return [...first, ...carry.sort((a, b) => a.progress!.order - b.progress!.order)].slice(0, remaining);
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
    delete entry.progress;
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

export function answerGoal(plan: LearningPlan, word: PlanWord, today: string) {
  switch (plan.studyMode) {
    case 'spelling': return plan.masteryTarget ?? 2;
    case 'copy': return plan.copyRepetitions ?? 3;
    case 'choice': return word.progress?.day === today && word.progress.missed ? 2 : 1;
    default: return 1;
  }
}

function normalizedWord(text: string) {
  return normalizeCopy(text).trim().toLowerCase().replace(/\s+/g, ' ');
}

// Copying the answer after asking for help is still a missed recall.
export function spellingOutcome(input: string, word: string, assisted: boolean) {
  if (!input.trim()) return 'idle';
  const correct = normalizedWord(input) === normalizedWord(word);
  if (assisted && !correct) return 'retry';
  return !assisted && correct ? 'ok' : 'bad';
}

export function countCopies(input: string, word: string) {
  const target = normalizedWord(word);
  if (!target) return 0;
  const escaped = target.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
  const pattern = new RegExp('(?<![\\p{L}\\p{N}])' + escaped + '(?![\\p{L}\\p{N}])', 'gu');
  return normalizedWord(input).match(pattern)?.length ?? 0;
}

export type CopyAnswer = { input: string; days: number };

export function rateWord(plan: LearningPlan, id: string, version: number, rating: Rating, today: string,
  quick = false, now = Date.now(), copy?: CopyAnswer): ReviewUndoSnapshot | null {
  const word = sessionWords(plan, today, now)[0];
  if (!word || word.id !== id || word.fsrs.version !== version) return null;
  const previous = { ...word.fsrs };
  const snapshot: ReviewUndoSnapshot = { scope: 'plan', ownerId: plan.id, itemId: id, previous, day: today,
    progress: word.progress ? { ...word.progress } : undefined };
  const learned = studiedIds(plan, today);
  const mode = plan.studyMode ?? 'flashcard';
  const progress = word.progress?.day === today && word.progress.mode === mode ? word.progress : undefined;
  let increment = 1;
  if (copy) {
    if (mode !== 'copy' || rating !== 3 || !Number.isInteger(copy.days) || copy.days < 0 || copy.days > 365) return null;
    increment = countCopies(copy.input, word.word);
    if ((progress?.correct ?? 0) + increment < answerGoal(plan, word, today)) return null;
  }
  const correct = rating >= 3 ? (progress?.correct ?? 0) + increment : 0;
  const graduate = correct >= answerGoal(plan, word, today) || (mode === 'spelling' && quick && rating === 4);
  plan.lockedDay = today;
  word.fsrs = scheduleLocalFsrs(previous, rating, now);
  if (graduate) {
    delete word.progress;
    if (mode === 'copy') {
      const days = copy?.days ?? plan.copyReviewDays ?? 2;
      const due = new Date(now);
      if (days) due.setHours(24 * days, 0, 0, 0);
      word.fsrs = { ...word.fsrs, state: 2, dueAt: due.getTime() };
      if (days) learned.add(id);
    } else learned.add(id);
  } else {
    word.progress = { day: today, mode, correct, missed: !correct || !!progress?.missed, order: now };
    // Keep unfinished answers in today's queue and make them eligible tomorrow.
    word.fsrs.dueAt = now;
  }
  plan.studiedTodayIds = [...learned];
  return snapshot;
}

export function undoWord(plan: LearningPlan, snapshot: ReviewUndoSnapshot, today: string) {
  const word = plan.words.find((row) => row.id === snapshot.itemId);
  if (!word || snapshot.scope !== 'plan' || plan.id !== snapshot.ownerId || snapshot.day !== today
    || word.fsrs.version !== snapshot.previous.version + 1) return false;
  word.fsrs = { ...snapshot.previous };
  word.progress = snapshot.progress;
  plan.studiedTodayIds = plan.studiedTodayIds.filter((id) => id !== word.id);
  return true;
}

type Material = NonNullable<LearningPlan['practiceHistory']>[number];

export function currentMaterial(plan: LearningPlan, activity: PlanActivity, today: string): Material {
  const article = activity === 'article';
  return {
    activity, day: (article ? plan.articleDay : plan.storyDay) ?? today,
    text: (article ? plan.articleText : plan.storyText) ?? '',
    title: (article ? plan.articleTitle : plan.storyTitle) ?? '',
    translation: (article ? plan.articleTranslation : plan.storyTranslation) ?? '',
    targets: (article ? plan.articleTargets : plan.storyTargets) ?? [],
    seconds: (article ? plan.articleSeconds : plan.storySeconds) ?? 0,
    draft: article ? plan.articleCopyDraft : '', clicked: article ? [] : plan.storyClicked ?? [],
    stage: article ? 0 : plan.storyModeStage, done: article ? plan.articleCopyDone : plan.storyModeDone,
  };
}

// Keep one record per plan, activity and day. The editable record stays in the
// original fields so older workspaces can continue their unfinished draft.
export function switchMaterial(plan: LearningPlan, next: Material, today: string) {
  const current = currentMaterial(plan, next.activity, today);
  const history = (plan.practiceHistory ?? []).filter((row) =>
    row.activity !== next.activity || (row.day !== current.day && row.day !== next.day));
  if (current.day !== next.day && (current.text || current.draft)) history.push(current);
  plan.practiceHistory = history;
  if (next.activity === 'article') {
    Object.assign(plan, { articleDay: next.day, articleText: next.text, articleTitle: next.title,
      articleTranslation: next.translation, articleTargets: next.targets, articleSeconds: next.seconds,
      articleCopyDraft: next.draft, articleCopyDone: next.done });
  } else {
    Object.assign(plan, { storyDay: next.day, storyText: next.text, storyTitle: next.title,
      storyTranslation: next.translation, storyTargets: next.targets, storySeconds: next.seconds,
      storyClicked: next.clicked, storyModeStage: next.stage, storyModeDone: next.done });
  }
}

export function openMaterial(plan: LearningPlan, activity: PlanActivity, day: string, today: string) {
  const current = currentMaterial(plan, activity, today);
  if (current.day === day) {
    if (activity === 'article') plan.articleDay = day;
    else plan.storyDay = day;
    return;
  }
  const stored = plan.practiceHistory?.find((row) => row.day === day && row.activity === activity);
  switchMaterial(plan, stored ?? { activity, day, title: '', text: '', targets: [], translation: '', seconds: 0,
    draft: '', clicked: [], stage: 0, done: false }, today);
}
