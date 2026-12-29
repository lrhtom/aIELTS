import { scheduleLocalFsrs, type Rating } from './fsrs';
import type { CustomDeck, FSRSCardState } from './types';

export type TrainingMode = 'mcq' | 'dictation' | 'complete';
export type Entry = { word: string; meaning: string };
type Question = Entry & { options?: string[]; mask?: string };
export type TrainingSession = {
  mode: TrainingMode;
  questions: Question[];
  index: number;
  answers: { answer: string; ok: boolean }[];
  draft: string;
  shuffle: boolean;
};

export type DeckSession = {
  deckId: string;
  practice?: boolean;
  dueOnly?: boolean;
  title: string;
  queue: { id: string; version: number }[];
  ratings: {
    id: string;
    front: string;
    back: string;
    rating: Rating;
    previous: FSRSCardState;
    dueAt: number;
    intervalMs: number;
  }[];
};

export function readEntries(input: string): Entry[] {
  const entries: Entry[] = [];
  for (const value of input.split(/\r?\n/)) {
    const line = value.trim();
    if (!line) continue;
    const separator = / - |[:：\t]/.exec(line);
    const split = separator?.index ?? line.search(/\p{Script=Han}/u);
    if (split < 1) return [];
    const word = line.slice(0, split).trim().replace(/-$/, '').trim();
    const meaning = line.slice(split + (separator?.[0].length ?? 0)).trim();
    if (!word || !meaning) return [];
    entries.push({ word, meaning });
  }
  return entries;
}

function shuffled<T>(input: T[]): T[] {
  const result = input.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const index = Math.floor(Math.random() * (i + 1));
    [result[i], result[index]] = [result[index]!, result[i]!];
  }
  return result;
}

export function trainingSession(mode: TrainingMode, entries: Entry[], shuffle: boolean, choices = entries): TrainingSession | null {
  if (!entries.length) return null;
  const meanings = [...new Set(choices.map((row) => row.meaning))];
  if (mode === 'mcq' && meanings.length < 4) return null;
  const questions = (shuffle ? shuffled(entries) : entries).map(({ word, meaning }): Question => {
    if (mode === 'mcq') {
      const start = Math.floor(Math.random() * meanings.length);
      const options = [meaning];
      for (let i = 0; options.length < 4 && i < meanings.length; i++) {
        const choice = meanings[(start + i) % meanings.length]!;
        if (choice !== meaning) options.push(choice);
      }
      return { word, meaning, options: shuffled(options) };
    }
    if (mode === 'complete') {
      const letters = [...word].flatMap((char, index) => /[a-z]/i.test(char) ? [index] : []);
      const minimum = Math.ceil(letters.length * 0.1);
      const maximum = Math.ceil(letters.length * 0.25);
      const extra = minimum + Math.floor(Math.random() * (maximum - minimum + 1));
      const candidates = letters.length > 1 ? letters.slice(1) : letters;
      const blanks = new Set(shuffled(candidates).slice(0, Math.max(1, candidates.length - extra)));
      return { word, meaning, mask: [...word].map((char, index) => blanks.has(index) ? '_' : char).join('') };
    }
    return { word, meaning };
  });
  return { mode, questions, index: 0, answers: [], draft: '', shuffle };
}

export function gradeWord(session: TrainingSession, answer: string): TrainingSession {
  const question = session.questions[session.index];
  if (!question || session.answers.length !== session.index || !answer.trim()) return session;
  const expected = session.mode === 'mcq' ? question.meaning : question.word;
  const ok = answer.trim().toLowerCase() === expected.trim().toLowerCase();
  return { ...session, draft: answer, answers: [...session.answers, { answer, ok }] };
}

export function deckQuota(deck: CustomDeck, now = Date.now()) {
  const day = new Date(now).toDateString();
  const studied = deck.cards.filter(({ fsrs }) => fsrs.lastReviewAt != null
    && new Date(fsrs.lastReviewAt).toDateString() === day).length;
  const due = deck.cards.filter(({ fsrs }) => !fsrs.state || fsrs.dueAt <= now).length;
  return { studied, due, left: Math.max(0, (deck.dailyCount || 20) - studied) };
}

export function createDeckSession(deck: CustomDeck, dueOnly: boolean, practice = false, now = Date.now()): DeckSession {
  const limit = practice ? deck.cards.length : deckQuota(deck, now).left;
  const candidates = deck.cards.filter(({ fsrs }) => !dueOnly || !fsrs.state || fsrs.dueAt <= now);
  // Stable sorting retains entry order for cards with the same due time.
  candidates.sort((a, b) => a.fsrs.dueAt - b.fsrs.dueAt);
  return {
    deckId: deck.id, title: deck.title, ratings: [], practice, dueOnly,
    queue: candidates.slice(0, limit).map((card) => ({ id: card.id, version: card.fsrs.version })),
  };
}

export function reviewCard(session: DeckSession, deck: CustomDeck, rating: Rating) {
  const target = session.queue[session.ratings.length];
  if (!target || deck.id !== session.deckId) return false;
  const card = deck.cards.find((item) => item.id === target.id);
  if (!card || card.fsrs.version !== target.version) return false;
  const previous = { ...card.fsrs };
  const now = Date.now();
  if (!session.practice && (!deckQuota(deck, now).left || (session.dueOnly && previous.state && previous.dueAt > now))) return false;
  if (!session.practice) card.fsrs = scheduleLocalFsrs(previous, rating, now);
  const { dueAt, lastReviewAt } = card.fsrs;
  session.ratings.push({
    id: card.id, front: card.front, back: card.back, previous, rating, dueAt,
    intervalMs: dueAt - (lastReviewAt ?? Date.now()),
  });
  return true;
}

export function undoCard(session: DeckSession, deck: CustomDeck) {
  const last = session.ratings.at(-1);
  if (!last || deck.id !== session.deckId) return false;
  const card = deck.cards.find((item) => item.id === last.id);
  if (!card || card.fsrs.version !== last.previous.version + (session.practice ? 0 : 1)) return false;
  if (!session.practice) card.fsrs = { ...last.previous };
  session.ratings.pop();
  return true;
}

// Each tab and account has its own current attempt. A disabled storage API should not block navigation.
const memory = new Map<string, string>();
export function sessionKey(account: string | number | undefined, scope: string) {
  return 'aielts:vocab:2:' + (account == null ? 'guest' : 'account:' + account) + ':' + scope;
}

export function saveSession(key: string, value: TrainingSession | DeckSession): boolean {
  const data = JSON.stringify(value);
  memory.set(key, data);
  try {
    sessionStorage.setItem(key, data);
    memory.delete(key);
    return true;
  } catch {
    return false;
  }
}

function restored(key: string) {
  try {
    return JSON.parse(memory.get(key) ?? sessionStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

export function loadDeckSession(key: string, deckId: string): DeckSession | null {
  const item = restored(key);
  return item?.deckId === deckId && Array.isArray(item.queue) && item.queue.length && Array.isArray(item.ratings)
    && item.ratings.length <= item.queue.length && item.queue.every((card: { id?: string }) => typeof card?.id === 'string')
    && item.ratings.every((row: DeckSession['ratings'][number]) => [1, 2, 3, 4].includes(row?.rating)
      && row.previous?.cardId === row.id && Number.isInteger(row.previous.version)) ? item : null;
}

export function loadTrainingSession(key: string, mode: string): TrainingSession | null {
  const item = restored(key);
  return item?.mode === mode && Array.isArray(item.questions) && item.questions.length && Array.isArray(item.answers)
    && Number.isInteger(item.index) && item.index >= 0 && item.index <= item.questions.length
    && item.answers.length >= item.index && item.answers.length <= item.index + 1
    && item.questions.every((row: Entry) => typeof row?.word === 'string' && typeof row?.meaning === 'string')
    && typeof item.draft === 'string' ? item : null;
}
