import type { VocabBookWord } from './types';

interface Word {
  word: string;
  grammar: string;
  phonetic: string;
  definitions: { pos: string; meaning: string }[];
  examples: { en: string; zh: string }[];
}

export async function loadBook(): Promise<VocabBookWord[]> {
  const { default: content } = await import('./catalog/words.json?raw');
  const words: Word[] = JSON.parse(content);
  return words.map((entry) => {
    const meaning = entry.definitions.map((d) => [d.pos, d.meaning].filter(Boolean).join(' ')).join('；');
    return {
      word: entry.word,
      phonetic: entry.phonetic,
      pos: entry.grammar,
      meaningZh: meaning,
      meaningEn: meaning,
      example: entry.examples.map((e) => [e.en, e.zh].filter(Boolean).join(' ')).join('\n'),
    };
  });
}

export interface Topic {
  id: number;
  part: number;
  category: string;
  title: string;
  questions: string[];
  cue: string;
  bullets: string[];
}

export async function loadTopics(): Promise<Topic[]> {
  const { default: content } = await import('./catalog/topics.json?raw');
  return JSON.parse(content);
}

export function selectPrompts(topics: Topic[], part: string, selectedId: number, history: { prompts: string[] }[] = []): string[] {
  const seen = new Map<string, number>();
  for (const session of history) {
    for (const prompt of session.prompts) {
      const line = prompt.replace(/^Part [123] · /, '').split('\n')[0]!.trim();
      seen.set(line, (seen.get(line) ?? 0) + 1);
    }
  }
  function choose(pool: Topic[]) {
    const counts = pool.map((item) => seen.get(item.cue.trim() || item.questions[0]?.trim() || '') ?? 0);
    const least = Math.min(...counts);
    const choices = pool.filter((_, i) => counts[i] === least);
    return choices[Math.floor(Math.random() * choices.length)];
  }
  function introduction() {
    const pool = topics.filter((item) => item.part === 1 && item.questions.length);
    const selected = pool.find((item) => item.id === selectedId);
    const required = pool.filter((item) => /^(workorstudies|home\/accommodation|hometown)$/i.test(item.title.replace(/\s/g, '')));
    const core = selected && required.includes(selected) ? selected : choose(required);
    const chosen = new Set<Topic>();
    if (core) chosen.add(core);
    if (selected) chosen.add(selected);
    while (chosen.size < 3) {
      const item = choose(pool.filter((item) => !chosen.has(item)));
      if (!item) break;
      chosen.add(item);
    }
    if (!chosen.size) return [];
    return ['Good morning. Could you tell me your full name, please?',
      ...Array.from(chosen).flatMap((item) => item.questions.slice(0, 4).map((q) => q.trim()))];
  }
  if (part === 'part1') return introduction();
  const cards = topics.filter((item) => item.part === 2 && item.cue.trim());
  const cue = cards.find((item) => item.id === selectedId) ?? choose(cards);
  const card = cue ? [[cue.cue.trim(), ...(cue.bullets.length ? ['You should say:', ...cue.bullets.map((line) => '- ' + line)] : [])].join('\n')] : [];
  if (part === 'part2') return card;
  const discussions = topics.filter((item) => item.part === 3 && item.questions.length);
  const discussion = part === 'full' ? choose(discussions.filter((item) => item.title === cue?.title))
    : discussions.find((item) => item.id === selectedId) ?? choose(discussions);
  const questions = discussion?.questions.slice(0, 6) ?? [];
  if (part === 'part3') return questions;
  if (part !== 'full' || !card.length || !questions.length) return [];
  return [
    ...introduction().map((q) => 'Part 1 · ' + q),
    ...card.map((q) => 'Part 2 · ' + q),
    ...questions.map((q) => 'Part 3 · ' + q),
  ];
}
