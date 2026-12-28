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

export function selectPrompts(topics: Topic[], part: string, selectedId: number): string[] {
  function choose(number: number, title?: string) {
    const options = topics.filter((t) => t.part === number && (!title || t.title === title));
    return options.find((t) => t.id === selectedId) ?? options[Math.floor(Math.random() * options.length)];
  }
  function prompts(topic?: Topic) {
    if (!topic) return [];
    if (!topic.cue) return topic.questions;
    return [[topic.cue, ...topic.bullets.map((line) => '• ' + line)].join('\n')];
  }
  if (part !== 'full') return prompts(choose(Number(part.slice(-1))));
  const cue = choose(2);
  return [
    ...prompts(choose(1)).map((q) => 'Part 1 · ' + q),
    ...prompts(cue).map((q) => 'Part 2 · ' + q),
    ...prompts(choose(3, cue?.title)).map((q) => 'Part 3 · ' + q),
  ];
}
