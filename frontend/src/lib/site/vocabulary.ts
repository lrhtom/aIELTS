import { createNewFsrsState } from './fsrs';
import type { CustomCard, LearningPlan, NotebookEntry, PlanWord, VocabBookWord, VocabNotebook } from './types';

export const wordKey = (value: string) => value.trim().toLowerCase();

export function includesWord(entries: { id?: string; word: string }[], value: string, exceptId?: string) {
  const key = wordKey(value);
  return entries.some((entry) => (!exceptId || entry.id !== exceptId) && wordKey(entry.word) === key);
}

export function parseCardBatch(text: string) {
  const seen = new Set<string>();
  const pairs: { front: string; back: string }[] = [];
  let skipped = 0;
  for (const raw of text.split(/\r\n?|\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const separator = [' - ', ' | ', '\t', ':', '：', ' — '].find((item) => line.includes(item));
    const at = separator ? line.indexOf(separator) : -1;
    const front = separator ? line.slice(0, at).trim() : line;
    const back = separator ? line.slice(at + separator.length).trim() : '';
    const key = JSON.stringify([front, back]);
    if (!front || seen.has(key)) { skipped++; continue; }
    seen.add(key);
    pairs.push({ front, back });
  }
  return { pairs, skipped, valid: pairs.length <= 300 && (!text.trim() || !!pairs.length) };
}

export function makeCards(batch: ReturnType<typeof parseCardBatch>): CustomCard[] {
  if (!batch.valid) return [];
  const now = Date.now();
  return batch.pairs.map(({ front, back }) => {
    const id = crypto.randomUUID();
    return { id, front, back, hint: '', fsrs: createNewFsrsState(id, now) };
  });
}

type Starred = { favorite: boolean; favoritedAt?: number; createdAt: number };

export function toggleFavorite(item: Starred) {
  item.favorite = !item.favorite;
  item.favoritedAt = item.favorite ? Date.now() : undefined;
}

export function favoriteFirst<T extends Starred>(items: T[]) {
  return [...items].sort((a, b) => Number(b.favorite) - Number(a.favorite)
    || (a.favorite ? (b.favoritedAt ?? 0) - (a.favoritedAt ?? 0) : 0) || b.createdAt - a.createdAt);
}

export function sortedWords(words: PlanWord[], by: string, descending: boolean, favoriteIds: string[] = []) {
  // IDs are appended when starred, so the last ID is the newest favorite.
  const favorites = new Map(favoriteIds.map((id, index) => [id, index + 1]));
  return [...words].sort((a, b) => (favorites.get(b.id) ?? 0) - (favorites.get(a.id) ?? 0) || (descending ? -1 : 1) * (
    !by ? 0 : by === 'word' ? a.word.localeCompare(b.word, 'en', { sensitivity: 'base' })
      : a.fsrs.state - b.fsrs.state || a.fsrs.dueAt - b.fsrs.dueAt
  ));
}

export type SourceWord = VocabBookWord | NotebookEntry;

export function selectWords(items: SourceWord[], mode: string, start: number, end: number, checked: SourceWord[]) {
  if (mode === 'checked') {
    const selected = new Set(checked);
    return items.filter((item) => selected.has(item));
  }
  if (mode !== 'range') return items;
  return Number.isInteger(start) && Number.isInteger(end) && start > 0 && start <= end && end <= items.length
    ? items.slice(start - 1, end) : [];
}

export function transferWords(source: SourceWord[], target: LearningPlan | VocabNotebook, zh: boolean) {
  const seen = new Set(('entries' in target ? target.entries : target.words).map((row) => wordKey(row.word)));
  const added: { term: string; meaning: string }[] = [];
  for (const item of source) {
    const word = item.word.trim();
    const key = wordKey(word);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const id = crypto.randomUUID();
    const meaning = 'customMeaning' in item ? item.customMeaning : zh ? item.meaningZh || item.meaningEn : item.meaningEn || item.meaningZh;
    const common = { id, word, phonetic: item.phonetic, example: item.example ?? '' };
    if ('entries' in target) {
      target.entries.push({ ...common, customMeaning: meaning, grammar: 'pos' in item ? item.pos : item.grammar,
        notes: '', tags: ['book'], addedAt: Date.now(), masteryLevel: 0, lastReviewed: null });
    } else {
      target.words.push({ ...common, meaning, fsrs: createNewFsrsState(id) });
    }
    added.push({ term: word, meaning });
  }
  return added;
}
