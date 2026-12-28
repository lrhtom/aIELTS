import { isDueToday, scheduleLocalFsrs, type Rating } from './fsrs';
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
  title: string;
  queue: { id: string; version: number }[];
  ratings: { id: string; front: string; back: string; rating: Rating; previous: FSRSCardState }[];
};

export function readEntries(input: string): Entry[] {
  const entries: Entry[] = [];
  for (const value of input.split(/\r?\n/)) {
    const line = value.trim();
    if (!line) continue;
    const match = /^(.+?)(?:\s+-\s+|\s*[:：\t]\s*|\s*-?\s*(?=\p{Script=Han}))(.+)$/u.exec(line);
    const word = match?.[1]?.trim();
    const meaning = match?.[2]?.trim();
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
      const letters = shuffled([...word].flatMap((char, index) => /[a-z]/i.test(char) ? [index] : []));
      const blanks = new Set(letters.slice(0, Math.ceil(letters.length / 2)));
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

export function createDeckSession(deck: CustomDeck, dueOnly: boolean): DeckSession {
  const candidates = dueOnly ? deck.cards.filter((card) => isDueToday(card.fsrs)) : deck.cards;
  return {
    deckId: deck.id, title: deck.title, ratings: [],
    queue: candidates.slice(0, Math.max(1, deck.dailyCount || 20)).map((card) => ({ id: card.id, version: card.fsrs.version })),
  };
}

export function reviewCard(session: DeckSession, deck: CustomDeck, rating: Rating) {
  const target = session.queue[session.ratings.length];
  if (!target || deck.id !== session.deckId) return false;
  const card = deck.cards.find((item) => item.id === target.id);
  if (!card || card.fsrs.version !== target.version) return false;
  const previous = { ...card.fsrs };
  card.fsrs = scheduleLocalFsrs(previous, rating);
  session.ratings.push({ id: card.id, front: card.front, back: card.back, previous, rating });
  return true;
}

export function undoCard(session: DeckSession, deck: CustomDeck) {
  const last = session.ratings.at(-1);
  if (!last || deck.id !== session.deckId) return false;
  const card = deck.cards.find((item) => item.id === last.id);
  if (!card || card.fsrs.version !== last.previous.version + 1) return false;
  card.fsrs = { ...last.previous };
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
    && item.ratings.every((row: { rating?: number }) => [1, 2, 3, 4].includes(row?.rating ?? 0)) ? item : null;
}

export function loadTrainingSession(key: string, mode: string): TrainingSession | null {
  const item = restored(key);
  return item?.mode === mode && Array.isArray(item.questions) && item.questions.length && Array.isArray(item.answers)
    && Number.isInteger(item.index) && item.index >= 0 && item.index <= item.questions.length
    && item.answers.length >= item.index && item.answers.length <= item.index + 1
    && item.questions.every((row: Entry) => typeof row?.word === 'string' && typeof row?.meaning === 'string')
    && typeof item.draft === 'string' ? item : null;
}
