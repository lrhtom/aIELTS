import { getLocale } from '../i18n';
import type { WritingTask1Type, WritingTask2Type } from './types';

export const drillTopics = ['education', 'technology', 'culture', 'urbanization', 'government', 'environment', 'media', 'society', 'abstract'];
export const essayTopics = ['all', ...drillTopics, 'random', 'innovation'];
export const charts = ['line', 'pie', 'bar', 'horizontal', 'table', 'mixed'] as const;
const opinions = ['opinion_agree', 'opinion_discuss', 'opinion_advantages'] as const;

export function language() {
  return getLocale().startsWith('zh') ? 'zh' as const : 'en' as const;
}

export function minimumWords(kind: 'task1' | 'task2') {
  return kind === 'task1' ? 150 : 250;
}

export function category(value?: string) {
  const key = value?.trim().toLowerCase();
  return key && essayTopics.includes(key) ? key : 'all';
}

export function pick<T>(items: readonly T[]): T {
  return items[Math.floor(Math.random() * items.length)]!;
}

// The old random options first picked a family, then a subtype within that family.
export function chartType(value: WritingTask1Type | 'chart'): WritingTask1Type {
  const family = value === 'random' ? pick(['chart', 'map', 'flowchart'] as const) : value;
  return family === 'chart' ? pick(charts) : family;
}

export function essayType(value: WritingTask2Type): WritingTask2Type {
  const family = value === 'random' ? pick(['opinion', 'report', 'mixed', 'innovation'] as const) : value;
  return family === 'opinion' ? pick(opinions) : family;
}
