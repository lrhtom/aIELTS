import { sectionForType, sectionScenarios } from '../i18n/paperLabels';
import { practiceWords } from './planPractice';
import type { LearningPlan, ListeningConfig, ListeningQuestionType, ReadingConfig, ReadingQuestionType } from './types';

export type PaperConfig = ReadingConfig | ListeningConfig;
export const sections = [1, 2, 3, 4] as const;
export const listeningGroups = {
  complete: ['article', 'sentence', 'form', 'table', 'flowchart'],
  choice: ['multiple_choice'],
  match: ['matching', 'map'],
  other: ['short_answer'],
} satisfies Record<string, ListeningQuestionType[]>;

export function hasWordLimit(config: PaperConfig) {
  if (config.mode !== 'single') return false;
  return 'questionType' in config
    ? ['sentence_completion', 'summary_completion', 'note_completion', 'short_answer'].includes(config.questionType)
    : !['map', 'multiple_choice', 'matching'].includes(config.practiceType);
}

export function setWordLimit(config: PaperConfig, key: 'wordCountMin' | 'wordCountMax', limit: number) {
  if (!Number.isInteger(limit) || limit < 1 || limit > ('questionType' in config ? 4 : 3)) return;
  config[key] = limit;
  if (key === 'wordCountMin') config.wordCountMax = Math.max(config.wordCountMax, limit);
  else config.wordCountMin = Math.min(config.wordCountMin, limit);
}

export function toggleMix(config: ReadingConfig, type: ReadingQuestionType) {
  const selected = config.questionTypes ?? [];
  if (selected.includes(type)) config.questionTypes = selected.filter((item) => item !== type);
  else if (selected.length < 3) config.questionTypes = [...selected, type];
}

export function selectedScenario(config: ListeningConfig, section?: ListeningConfig['sectionNum']) {
  const number = section ?? sectionForType[config.practiceType];
  const scenario = section ? config[`scenarioS${section}`] : config.scenario;
  return sectionScenarios[number].includes(scenario) ? scenario : 'random';
}

export function usesVocabulary(config: PaperConfig) {
  return config.mode === 'single' && (config.useCustomVocab ?? Boolean(config.customVocab.trim()));
}

export function missingVocabulary(config: PaperConfig) {
  return usesVocabulary(config) && !config.customVocab.trim();
}

export function planVocabulary(plan: LearningPlan, day: string) {
  const words = practiceWords(plan, day);
  const lines = words.filter(({ word, meaning }) => word.trim() && meaning.trim())
    .map(({ word, meaning }) => word.trim() + ' - ' + meaning.trim());
  return { lines, skipped: words.length - lines.length };
}

// The input is a detached snapshot. Keep hidden drafts on the original form only.
export function preparePaperConfig(config: PaperConfig) {
  config.customName = config.customName?.trim();
  config.customDescription = config.customDescription?.trim();
  config.customPrompt = config.customPrompt.trim();
  config.useCustomVocab = usesVocabulary(config);
  config.customVocab = config.useCustomVocab ? config.customVocab.trim() : '';
  config.fullScope ??= 'all';
  if ('questionType' in config) {
    if (config.mode !== 'full' || config.fullScope !== 'single') delete config.questionTypes;
    if (config.mode !== 'single' || config.questionType !== 'true_false') config.judgementMode = 'normal';
  } else if (config.mode === 'single') {
    config.sectionNum = sectionForType[config.practiceType];
    config.scenario = selectedScenario(config);
    for (const n of sections) config[`scenarioS${n}`] = 'random';
  } else {
    config.scenario = 'random';
    if (config.fullScope === 'all') delete config.sectionNum;
    else config.sectionNum ??= 1;
    for (const n of sections) {
      config[`scenarioS${n}`] = config.sectionNum && config.sectionNum !== n ? 'random' : selectedScenario(config, n);
    }
  }
  return config;
}
