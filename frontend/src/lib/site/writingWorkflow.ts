import type { WritingTaskDraft, WritingTask1Type, WritingTask2Type, WritingLessonRecord } from './types';
import { runDeterministicWorkflow, type WorkflowCallback } from './workflows';
import { category, chartType, drillTopics, essayType, language, minimumWords, pick } from './writingOptions';
import { countWords } from './storage';

export const visuals: WritingTask1Type[] = ['line', 'bar', 'pie', 'horizontal', 'table', 'mixed', 'map', 'flowchart'];
export const essays: WritingTask2Type[] = ['opinion_agree', 'opinion_discuss', 'opinion_advantages', 'report', 'mixed', 'innovation'];
export const topics = ['all', ...drillTopics];

type Settings = {
 jobId?:string;
  signal: AbortSignal;
  csrfToken: string | null;
  onUpdate: WorkflowCallback;
  maxRetries: number;
};

type Question = Pick<WritingTaskDraft, 'prompt' | 'chartLabels' | 'chartSeries' | 'table' | 'flowchartSteps' | 'mapSvgNote'>;
type Task = { kind: 'task1'; subType: WritingTask1Type } | { kind: 'task2'; subType: WritingTask2Type };
type Lesson = Pick<WritingLessonRecord, 'kind' | 'title' | 'viewpoint' | 'customInstructions' | 'imageBase64' | 'lang'>;

function string(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function strings(value: unknown): value is string[] {
  return Array.isArray(value) && value.length > 0 && value.every(string);
}

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}


export function parseQuestion(raw: unknown, kind: string, type: string): Question | null {
  if (!record(raw) || !string(raw.prompt)) return null;
  const question: Question = { prompt: raw.prompt.trim() };
  if (kind === 'task2') return question;
  if (type === 'map') {
    if (!string(raw.mapSvgNote)) return null;
    return { ...question, mapSvgNote: raw.mapSvgNote };
  }
  if (type === 'flowchart') {
    if (!strings(raw.flowchartSteps) || raw.flowchartSteps.length < 2) return null;
    return { ...question, flowchartSteps: raw.flowchartSteps };
  }
  if (type === 'table' || type === 'mixed') {
    if (!Array.isArray(raw.table) || raw.table.length < 2 || !raw.table.every(strings)) return null;
    const columns = raw.table[0]!.length;
    if (columns < 2 || !raw.table.every((row) => row.length === columns)) return null;
    question.table = raw.table;
    if (type === 'table') return question;
  }
  const labels = raw.chartLabels;
  const series = raw.chartSeries;
  if (!strings(labels) || labels.length > 30 || !Array.isArray(series) || !series.length || series.length > 20) return null;
  if (!series.every((row) => record(row) && string(row.label) && Array.isArray(row.values)
    && row.values.length === labels.length && row.values.every((v) => Number.isFinite(v) && v >= 0))) return null;
  if (type === 'pie' && labels.some((_, i) => Math.abs(series.reduce((sum, row) => sum + row.values[i], 0) - 100) > 1)) return null;
  return { ...question, chartLabels: labels, chartSeries: series };
}

const mapNote = '2010: Car park in the west, farmland in the east and a main road to the south. 2025: Cycle hub in the west, library in the east and a bus and bike lane to the south.';

const mapFormat = 'For mapSvgNote, supply two lines of pipe-separated text, one for each year. Each line must have exactly ten fields: Year | NW | N | NE | W | Centre | E | SW | S | SE. Replace each compass position with the name of the building or land use at that location. Use short labels. No HTML.';

export function mapPanels(note: string) {
  const lines = note.trim().split(/\r?\n/).map((line) => line.split('|').map((label) => label.trim()));
  if (lines.length !== 2 || !lines.every((line) => line.length === 10 && line.every(string))) return [];
  return lines.map((line) => ({ year: line[0]!, locations: line.slice(1) }));
}

function sampleVisual(type: string): Question {
  const finish = ' Summarise the main features and make comparisons where relevant. Write at least 150 words.';
  if (type === 'map') return { prompt: 'The maps show how a neighbourhood changed from 2010 to 2025.' + finish, mapSvgNote: mapNote };
  if (type === 'flowchart') return {
    prompt: 'The diagram shows how rainwater is treated for household use.' + finish,
    flowchartSteps: ['Collect roof runoff', 'Remove debris', 'Filter', 'Store', 'Disinfect', 'Distribute to homes'],
  };
  const table = [['Mode', '2010', '2020'], ['Car', '60%', '45%'], ['Bus', '30%', '35%'], ['Cycle', '10%', '20%']];
  if (type === 'table') return { prompt: 'The table shows the percentage of commuters by mode of transport in a city.' + finish, table };
  const mixed = type === 'mixed';
  return {
    prompt: 'The chart shows the percentage of commuters using each mode of transport in a city between 2010 and 2020.'
      + (mixed ? ' The table gives average commuting times in minutes in 2020.' : '') + finish,
    chartLabels: ['2010', '2015', '2020'],
    chartSeries: [{ label: 'Car', values: [60, 52, 45] }, { label: 'Bus', values: [30, 33, 35] }, { label: 'Cycle', values: [10, 15, 20] }],
    table: mixed ? [['Mode', 'Minutes'], ['Car', '31'], ['Bus', '43'], ['Cycle', '24']] : undefined,
  };
}

const examples: Record<string, string> = {
  innovation: 'allocating public space for autonomous delivery robots',
  education: 'providing free university education', technology: 'automating public services',
  culture: 'making museum entry free', urbanization: 'building high-rise housing',
  government: 'funding public transport', environment: 'banning single-use plastics',
  media: 'limiting advertising to children', society: 'shortening the working week',
  abstract: 'measuring success in terms of happiness',
};

function sampleEssay(topic: string, type: string): Question {
  const issue = examples[topic] ?? topic;
  const prompts: Record<string, string> = {
    opinion_agree: 'Some believe that ' + issue + ' should be a national priority. To what extent do you agree or disagree?',
    opinion_discuss: 'Some people support ' + issue + ', while others say it would do more harm than good. Discuss both views and give your opinion.',
    opinion_advantages: 'What are the advantages and disadvantages of ' + issue + '?',
    report: 'Many countries have faced difficulties with ' + issue + '. Why is this the case and what could be done to overcome these difficulties?',
    mixed: 'Why is ' + issue + ' becoming more popular? Do you think this is a positive or negative development?',
    innovation: 'Imagine that your city is testing a new policy of ' + issue + '. How could its impact be assessed? Would you recommend adopting it permanently?',
  };
  return { prompt: prompts[type] + ' Give reasons and examples. Write at least 250 words.' };
}

export async function createWritingDraft(task: Task, topic: string, customInstructions: string, settings: Settings | null): Promise<WritingTaskDraft | null> {
  const kind = task.kind;
  const subType = task.kind === 'task1' ? chartType(task.subType) : essayType(task.subType);
  const topicCategory = kind === 'task2' ? category(topic) : undefined;
  if (kind === 'task2' && !settings && (topicCategory === 'all' || topicCategory === 'random')) topic = pick(drillTopics);
  let question: Question;
  if (settings) {
    if (subType === 'map') customInstructions = [customInstructions, mapFormat].filter(Boolean).join('\n');
    const result = await runDeterministicWorkflow({
      ...settings, endpoint: '/api/v1/workflows/generate', workflowId: 'generate:writing',
      input: { skill: 'writing', topic, config: {
        mode: 'exercise', kind, subType, topic, topicCategory, customInstructions,
        lang: language(), minWords: minimumWords(kind),
      } },
      validateInput: () => null, preparePayload: (input) => input,
      validateSchema: (raw) => parseQuestion(raw, kind, subType),
    });
    if (!result.ok || !result.data) return null;
    question = result.data;
  } else {
    question = kind === 'task1' ? sampleVisual(subType) : sampleEssay(topic, subType);
  }
  return {
    ...question, id: crypto.randomUUID(), taskKind: kind, subType, topic, topicCategory,
    response: '', updatedAt: Date.now(), submittedAt: null, feedback: '', source: settings ? 'workflow' : 'local',
  };
}

export const lessonChapters = {
  task1: ['analysis', 'structure', 'overview', 'arguments', 'template'],
  task2: ['analysis', 'structure', 'opening', 'arguments', 'closing', 'template'],
} as const;

export function generateLesson(lesson: Lesson, settings: Settings, stage:'outline'|'chapters'='chapters',outline?:string[]) {
  const { title, ...options } = lesson;
  const topic = 'lesson:' + lesson.kind + ':' + title.slice(0, 180);
  return runDeterministicWorkflow({
    ...settings, workflowId: 'generate:writing', endpoint: '/api/v1/workflows/generate',
    input: { skill: 'writing', topic, config: {
      mode: 'lesson', layout: stage === 'outline' ? 'outline' : 'legacy', outline, ...options, topic: title,
      lang: options.lang ?? language(), minWords: minimumWords(lesson.kind),
      viewpointEnabled: lesson.kind === 'task2' && !!lesson.viewpoint?.trim(),
    } },
    validateInput: () => string(title) ? null : 'Missing title',
    preparePayload: (input) => input,
    validateSchema(raw) {
      if (!record(raw) || !string(raw.prompt) || !string(raw.passage) || !strings(raw.outline)) return null;
      const chapters=strings(raw.lessonSections)&&raw.lessonSections.length===lessonChapters[lesson.kind].length?raw.lessonSections:undefined
 if(stage==='chapters'&&!chapters)return null
      const keyVocabulary: WritingLessonRecord['keyVocabulary'] = [];
      if (Array.isArray(raw.keyVocabulary)) {
        for (const entry of raw.keyVocabulary) {
          if (string(entry)) keyVocabulary.push({ term: entry, note: '' });
          else if (record(entry) && string(entry.term)) keyVocabulary.push({ term: entry.term, note: string(entry.note) ? entry.note : '' });
        }
      }
      if (!keyVocabulary.length) return null;
      return {
        introduction: raw.prompt, lessonSections: chapters, outline: raw.outline,
        keyVocabulary, sampleParagraph: raw.passage,
      };
    },
  });
}

export function assessEssay(draft: WritingTaskDraft, settings: Settings) {
  const { prompt, response, chartLabels, chartSeries, table, flowchartSteps, mapSvgNote, imageBase64, subType } = draft;
  const kind = ['task1', 'full_t1'].includes(draft.taskKind) ? 'task1' : 'task2';
  const passage = JSON.stringify({ kind, subType, chartLabels, chartSeries, flowchartSteps, mapSvgNote: mapSvgNote || (subType === 'map' ? mapNote : undefined) });
  return runDeterministicWorkflow({
    ...settings, workflowId: 'assess:writing', endpoint: '/api/v1/workflows/assess',
    input: {
      skill: 'writing', mode: 'essay', prompt: prompt || 'No prompt supplied. Assess language only.', passage, table, answer: response.trim(),
      config: {
        kind, subType, topicCategory: draft.topicCategory, lang: language(), wordCount: countWords(response),
        minWords: minimumWords(kind), imageBase64: kind === 'task1' ? imageBase64 : undefined,
      },
    },
    validateInput: (input) => input.answer ? null : 'Missing answer',
    preparePayload: (input) => input,
    validateSchema(raw) {
      if (!record(raw)) return null;
      if (string(raw.feedback)) return raw.feedback.trim();
      return record(raw.feedback) && Object.keys(raw.feedback).length ? JSON.stringify(raw.feedback) : null;
    },
  });
}

export async function generateDrill(questionCount: number, categories: string[], instructions: string, settings: Settings | null) {
  if (!Number.isInteger(questionCount) || questionCount < 1 || questionCount > 10) return null;
  if (!settings) {
    const pool = categories.length ? categories : topics.slice(1);
    return Array.from({ length: questionCount }, (_, index) => {
      const topic = pool[index % pool.length]!;
      const question = sampleEssay(topic, essays[index % essays.length]!).prompt.split(' Give reasons')[0]!;
      if (index >= essays.length) return question + ' Write a counterargument and a rebuttal.';
      return question + ' Write a short thesis and one supporting argument.';
    });
  }
  const result = await runDeterministicWorkflow({
    ...settings, workflowId: 'generate:opinion_drill', endpoint: '/api/v1/workflows/generate',
    input: { skill: 'writing', topic: 'Opinion drill', config: {
      mode: 'opinion_drill', kind: 'task2', categories, questionCount, customInstructions: instructions, lang: language(),
    } },
    validateInput: () => null,
    preparePayload: (input) => input,
    validateSchema(raw) {
      if (!record(raw) || !string(raw.passage)) return null;
      try {
        const questions: unknown = JSON.parse(raw.passage);
        return strings(questions) && questions.length === questionCount ? questions : null;
      } catch {
        return null;
      }
    },
  });
  return result.data ?? null;
}

export function assessDrill(prompt: string, answer: string, settings: Settings, questions?: string[]) {
  return runDeterministicWorkflow({
    ...settings, workflowId: 'assess:writing', endpoint: '/api/v1/workflows/assess',
    input: {
      skill: 'writing', prompt, answer: answer.trim(), passage: questions?.join('\n'),
      config: { mode: 'opinion_drill', lang: language(), wordCount: countWords(answer), summary: !!questions },
    },
    validateInput: (input) => input.answer && input.prompt.trim() ? null : 'Missing prompt or answer',
    preparePayload: (input) => input,
    validateSchema: (raw) => record(raw) && string(raw.feedback) ? raw.feedback.trim() : null,
  });
}

export function reviewChat(draft: WritingTaskDraft, summarize: boolean, settings: Settings) {
  const turns = draft.chatTurns ?? [];
  const dialogue = turns.map((turn) => turn.role + ': ' + turn.text);
  const answer = summarize ? dialogue.join('\n') : turns.at(-1)?.text || 'Review the attached image.';
  const prompt = summarize
    ? 'Summarize the student’s argument development, vocabulary use and grammar. Suggest next steps.'
    : 'Give short feedback on this point, correct errors and ask a follow-up question.';
  return runDeterministicWorkflow({
    ...settings, workflowId: 'assess:writing_chat', endpoint: '/api/v1/workflows/assess',
    input: {
      skill: 'writing', mode: 'writing_chat', prompt: prompt + ' Topic: ' + draft.prompt, answer,
      passage: summarize ? undefined : dialogue.slice(0, -1).join('\n'),
      config: { lang: language(), vocabulary: draft.chatVocabulary, imageBase64: summarize ? undefined : turns.at(-1)?.imageBase64 },
    },
    validateInput: () => null,
    preparePayload: (input) => input,
    validateSchema: (raw) => record(raw) && string(raw.feedback) ? raw.feedback.trim() : null,
  });
}

export function setLink(draft?: WritingTaskDraft | null) {
  return draft && /^ft[12]-.+/.test(draft.id) ? '/writing/full/' + encodeURIComponent(draft.id.slice(4)) : '';
}
