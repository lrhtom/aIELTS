import type {
  ListeningConfig, ListeningSectionData, ListeningQuestionType,
  ReadingConfig, ReadingPassageData, ReadingQuestionType,
} from './types';
import { runDeterministicWorkflow, type WorkflowCallback } from './workflows';

export const readingGroups = {
  choice: ['multiple_choice'],
  judge: ['true_false', 'yes_no'],
  match: ['matching_headings', 'matching_info', 'matching_features', 'matching_sentence'],
  complete: ['sentence_completion', 'summary_completion', 'note_completion', 'short_answer'],
} satisfies Record<string, ReadingQuestionType[]>;

export const listeningTypes: ListeningQuestionType[] = [
  'article', 'sentence', 'form', 'table', 'flowchart', 'multiple_choice', 'matching', 'map', 'short_answer',
];

type Config = ReadingConfig | ListeningConfig;
type Part<C> = C extends ReadingConfig ? ReadingPassageData : ListeningSectionData;

export function validWordRange(config: Config) {
  return Number.isInteger(config.wordCountMin) && Number.isInteger(config.wordCountMax)
    && config.wordCountMin >= 1 && config.wordCountMax <= ('questionType' in config ? 4 : 3)
    && config.wordCountMin <= config.wordCountMax;
}

function object(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function text(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

type ListeningBindings = Pick<ListeningSectionData, 'mapLabels' | 'formRows'>;

// Canonicalise section-local slots to paper-wide numbering before rendering.
// A form must have one and only one slot for each of its text answers.
function bindListening(
  { formRows, mapLabels }: ListeningBindings,
  questions: { type: string; number: number; answer: string; options?: string[] }[],
  offset: number,
): ListeningBindings | null {
  const labels = mapLabels?.map(({ key, label, x, y }) => ({ key: key.trim().toUpperCase(), label, x, y }));
  const keys = new Set(labels?.map((item) => item.key));
  if (labels && (keys.size !== labels.length ||
    new Set(labels.map(({ x, y }) => x + ',' + y)).size !== labels.length)) return null;
  const form = new Set<number>();
  for (const question of questions) {
    if (question.type === 'form') {
      if (question.options?.length) return null;
      form.add(question.number);
    }
    if (question.type !== 'map') continue;
    const answer = question.answer.toUpperCase();
    if (keys.size < 2 || !keys.has(answer)) return null;
    const choices = question.options?.length ? question.options.map((key) => key.toUpperCase()) : [...keys];
    if (choices.length < 2 || new Set(choices).size !== choices.length ||
        !choices.includes(answer) || choices.some((key) => !keys.has(key))) return null;
    question.options = choices;
    question.answer = answer;
  }
  const token = /\[Q(\d+)\]/gi;
  const refs = (formRows ?? []).flatMap((row) => [...row.value.matchAll(token)].map((match) => Number(match[1])));
  if (refs.length !== form.size || new Set(refs).size !== refs.length) return null;
  const shift = refs.every((n) => form.has(n)) ? 0 : offset;
  if (refs.some((n) => !form.has(n + shift))) return null;
  return {
    mapLabels: labels,
    formRows: formRows?.map(({ label, value }) => ({
      label, value: value.replace(token, (_, n) => '[Q' + (Number(n) + shift) + ']'),
    })),
  };
}

// Keep local attempt metadata out of generated content. The wire format contains no trusted IDs.
export function parsePaper<C extends Config>(raw: unknown, config: C): Part<C>[] | null {
  const reading = 'questionType' in config;
  const full = config.mode === 'full' && config.fullScope !== 'single';
  const allowed: string[] = reading ? Object.values(readingGroups).flat() : listeningTypes;
  const partCount = full ? (reading ? 3 : 4) : 1;
  if (!object(raw) || !Array.isArray(raw.parts) || raw.parts.length !== partCount) return null;

  const paperId = crypto.randomUUID();
  const createdAt = Date.now();
  const parts: unknown[] = [];
  let count = 0;
  for (const part of raw.parts) {
    if (!object(part) || !text(part.title) || !Array.isArray(part.questions) || !part.questions.length) return null;
    if (full && part.questions.length !== (reading ? [13, 13, 14][parts.length] : 10)) return null;
    const questions = [];
    for (const q of part.questions) {
      if (!object(q) || !text(q.type) || !allowed.includes(q.type) || !text(q.prompt) || !text(q.answer)) return null;
      if (config.mode === 'single' && q.type !== (reading ? config.questionType : config.practiceType)) return null;
      const options = q.options;
      if (options != null && (!Array.isArray(options) || !options.every(text))) return null;
      const hasOptions = Array.isArray(options) && options.length > 0;
      if (['true_false', 'yes_no', 'multiple_choice', 'matching', 'matching_headings', 'matching_info',
        'matching_features', 'matching_sentence'].includes(q.type) && (!hasOptions || options.length < 2)) return null;
      count += 1;
      if (count > 40) return null;
      questions.push({
        id: crypto.randomUUID(),
        type: q.type,
        number: count,
        prompt: q.prompt.trim(),
        answer: q.answer.trim(),
        options: hasOptions ? options.map((choice: string) => choice.trim()) : undefined,
        instructions: text(q.instructions) ? q.instructions : undefined,
        evidence: text(q.evidence) ? q.evidence : undefined,
        explanation: text(q.explanation) ? q.explanation : undefined,
      });
    }
    if (reading && !full && config.mode === 'full' && config.questionTypes?.length) {
      const selected = config.questionTypes;
      const actual = new Set(questions.map((q) => q.type));
      if (actual.size !== selected.length || !selected.every((type) => actual.has(type))) return null;
    }
    const base = {
      customName: config.customName?.trim(),
      customDescription: config.customDescription?.trim(),
      targetVocab: config.customVocab.trim(),
      id: crypto.randomUUID(), paperId, createdAt, submitted: false, source: 'workflow',
      title: part.title.trim(), questions,
    };
    if (reading) {
      if (!Array.isArray(part.paragraphs) || !part.paragraphs.length
        || !part.paragraphs.every((p) => object(p) && text(p.text) && text(p.key))) return null;
      const position = full ? parts.length + 1 : config.mode === 'full' ? config.passageNum : 1;
      parts.push({
        ...base,
        label: text(part.label) ? part.label : 'Passage ' + position,
        paragraphs: part.paragraphs.map(({ key, text }) => ({ key, text })),
      });
    } else {
      const number = full ? parts.length + 1 : config.sectionNum ?? part.number ?? 1;
      if (!text(part.transcript) || typeof number !== 'number' || ![1, 2, 3, 4].includes(number)) return null;
      const { formRows, mapLabels, mapFeatures } = part;
      if (mapFeatures != null && (!Array.isArray(mapFeatures) || mapFeatures.length > 20 ||
        !mapFeatures.every((point) => object(point) && text(point.label) && point.label.length <= 80 &&
          typeof point.x === 'number' && point.x >= 0 && point.x <= 100 &&
          typeof point.y === 'number' && point.y >= 0 && point.y <= 100))) return null;
      if (formRows != null && (!Array.isArray(formRows) || !formRows.every((r) =>
        object(r) && text(r.label) && typeof r.value === 'string'))) return null;
      if (mapLabels != null && (!Array.isArray(mapLabels) || !mapLabels.every((m) =>
        object(m) && text(m.key) && text(m.label) && typeof m.x === 'number' && m.x >= 0 && m.x <= 100
        && typeof m.y === 'number' && m.y >= 0 && m.y <= 100))) return null;
      const bindings = bindListening({
        mapLabels: Array.isArray(mapLabels) ? mapLabels : undefined,
        formRows: Array.isArray(formRows) ? formRows : undefined,
      }, questions, count - questions.length);
      if (!bindings) return null;
      parts.push({
        ...base, ...bindings, mapFeatures, number, transcript: part.transcript,
        scenario: text(part.scenario) ? part.scenario : config.mode === 'single' ? config.scenario
          : config[`scenarioS${number as ListeningSectionData['number']}`],
      });
    }
  }
  if (full && count !== 40) return null;
  return parts as Part<C>[];
}

export function generatePaper<C extends Config>(
  config: C, csrfToken: string | null, signal: AbortSignal, onUpdate: WorkflowCallback, maxRetries: number,jobId?:string,
) {
  const skill = 'questionType' in config ? 'reading' : 'listening';
  const topic = 'questionType' in config ? config.topic : config.mode === 'single' ? config.scenario
    : config.fullScope === 'single' ? config[`scenarioS${config.sectionNum ?? 1}`] : 'random';
  return runDeterministicWorkflow({
    workflowId: 'generate:' + skill,
    endpoint: '/api/v1/workflows/generate',
    input: { skill, mode: 'paper', topic, config },
    csrfToken, signal, onUpdate, maxRetries,jobId,
    validateInput: () => validWordRange(config) ? null : 'Invalid word limits',
    preparePayload: (input) => input,
    validateSchema: (raw) => parsePaper(raw, config),
  });
}

// Both subjects arrive in one fixed-order result. Validate both before the
// caller can assign either subject to an exam or a question bank.
export function parsePaperPair(raw: unknown, listening: ListeningConfig, reading: ReadingConfig) {
  if (!object(raw) || !Array.isArray(raw.parts) || raw.parts.length !== 7) return null;
  const audio = parsePaper({ parts: raw.parts.slice(0, 4) }, listening);
  const passages = parsePaper({ parts: raw.parts.slice(4) }, reading);
  if (!audio || !passages) return null;
  return { listening: audio, reading: passages };
}

export function generatePaperPair(
  listening: ListeningConfig, reading: ReadingConfig,
  settings: { csrfToken: string | null; signal: AbortSignal; onUpdate: WorkflowCallback; maxRetries: number },
  jobId: string,
) {
  return runDeterministicWorkflow({
    workflowId: 'generate:papers',
    endpoint: '/api/v1/workflows/generate',
    input: { skill: 'papers', mode: 'paper', config: { listening, reading } },
    ...settings, jobId,
    validateInput: () => validWordRange(listening) && validWordRange(reading) ? null : 'Invalid word limits',
    preparePayload: (input) => input,
    validateSchema: (raw) => parsePaperPair(raw, listening, reading),
  });
}
