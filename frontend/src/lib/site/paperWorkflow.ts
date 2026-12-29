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
      const number = full ? parts.length + 1 : config.mode === 'full' ? config.sectionNum ?? 1 : part.number ?? 1;
      if (!text(part.transcript) || typeof number !== 'number' || ![1, 2, 3, 4].includes(number)) return null;
      const { formRows, mapLabels } = part;
 if(questions.some(q=>q.type==='map') && (!Array.isArray(mapLabels)||mapLabels.length<2||new Set(mapLabels.map(m=>m?.key)).size!==mapLabels.length))return null
 if(questions.some(q=>q.type==='form') && (!Array.isArray(formRows)||!formRows.length))return null
 
      if (formRows != null && (!Array.isArray(formRows) || !formRows.every((r) =>
        object(r) && text(r.label) && typeof r.value === 'string'))) return null;
      if (mapLabels != null && (!Array.isArray(mapLabels) || !mapLabels.every((m) =>
        object(m) && text(m.key) && text(m.label) && typeof m.x === 'number' && m.x >= 0 && m.x <= 100
        && typeof m.y === 'number' && m.y >= 0 && m.y <= 100))) return null;
      parts.push({
        ...base, number, transcript: part.transcript,
        scenario: text(part.scenario) ? part.scenario : config.scenario,
        formRows: Array.isArray(formRows) ? formRows.map(({ label, value }) => ({ label, value })) : undefined,
        mapLabels: Array.isArray(mapLabels) ? mapLabels.map(({ key, label, x, y }) => ({ key, label, x, y })) : undefined,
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
  const topic = 'questionType' in config ? config.topic : config.scenario;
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
