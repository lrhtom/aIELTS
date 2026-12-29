import { loadTopics, selectPrompts } from '../../../site/catalog';
import { estimatedBand, matchesAnswer } from '../../../site/examReview';
import { readReport } from '../../../site/writingReport';
import { oralReport } from './SpeakingSession';
import { generatePaper, generatePaperPair } from '../../../site/paperWorkflow';
import { papers } from '../../../site/papers';
import type { DifficultyBand, ExtendedSiteState, WritingTask1Type, WritingTask2Type } from '../../../site/types';
import {createWritingDraft,essays,visuals,topics as writingTopics} from '../../../site/writingWorkflow';
import { runSteps, type GenerationTask, type GenerationStep } from '../../../site/paperJobs';
import { createExam, type Exam, type ExamPart } from '../../teacher/exams';
import { attempt } from '../../teacher/study';

type Config = {
 readingOptions?:ExtendedSiteState['readingConfig']
 listeningOptions?:ExtendedSiteState['listeningConfig']
  difficulty: DifficultyBand;
  absurdMode: boolean;
  scenarios: Record<1 | 2 | 3 | 4, string>;
  readingTopic: string;
  task1Type: WritingTask1Type;
  task2Type: WritingTask2Type;
  task2Topic: string;
  topicId: number;
  showSubtitles: boolean;
};

type Settings = Parameters<typeof createWritingDraft>[3];

export const mockSlots = ['listening', 'reading', 'task1', 'task2', 'speaking'] as const;
export type MockSlot = typeof mockSlots[number];
export type PreparedExam = Exam & {
  generation?: {
    config: Config;
    workflow: boolean;
    tasks: Record<MockSlot, GenerationTask>;
  };
};

export function createMockRecord(name: string, config: Config, workflow: boolean): PreparedExam {
  const exam = createExam(name);
 const pick=<T>(items:readonly T[])=>items[Math.floor(Math.random()*items.length)]!
 config={...config}
 if(config.task1Type==='random')config.task1Type=pick(visuals)
 if(config.task2Type==='random')config.task2Type=pick(essays)
 if(config.task2Type==='opinion')config.task2Type=pick(essays.slice(0,3))
 if(config.task2Topic==='all')config.task2Topic=pick(writingTopics.slice(1))
 
  // Never show the short exercise fixtures while the actual paper is being assembled.
  for (const part of exam.parts) part.tasks = [];
  return {
    ...exam,
    generation: {
      config, workflow,
      tasks: {
        listening: { status: 'waiting' }, reading: { status: 'waiting' },
        task1: { status: 'waiting' }, task2: { status: 'waiting' }, speaking: { status: 'waiting' },
      },
    },
  };
}

export function readySkills(exam: PreparedExam) {
  const tasks = exam.generation?.tasks;
  if (!tasks) return 4;
  return [
    tasks.listening.status === 'ready',
    tasks.reading.status === 'ready',
    tasks.task1.status === 'ready' && tasks.task2.status === 'ready',
    tasks.speaking.status === 'ready',
  ].filter(Boolean).length;
}

// Each task returns a single commit. Cancellation and account checks run before the workspace is changed.
function prepareSlot(exam: PreparedExam, ext: ExtendedSiteState, slot: MockSlot): GenerationStep {
  const { config, tasks, workflow } = exam.generation!;
  const { difficulty, absurdMode, scenarios, readingTopic, task1Type, task2Type, task2Topic } = config;
  const skill = slot === 'task1' || slot === 'task2' ? 'writing' : slot;
  const part = exam.parts.find((item) => item.skill === skill)!;
  return {
    task: tasks[slot],
    remote: workflow && slot !== 'speaking',
    async prepare(settings) {
 if(settings)settings.jobId=exam.id+'-'+slot;
      if (slot === 'listening' || slot === 'reading') {
        let paper: NonNullable<ExamPart['paper']>;
        if (settings) {
          const paperConfig = slot === 'listening' ? {
            ...(config.listeningOptions??ext.listeningConfig), scenario: 'random', scenarioS1: scenarios[1], scenarioS2: scenarios[2],
            scenarioS3: scenarios[3], scenarioS4: scenarios[4],
          } : { ...(config.readingOptions??ext.readingConfig), topic: readingTopic, questionTypes: undefined };
          const result = await generatePaper({
            ...paperConfig, mode: 'full', fullScope: 'all', difficulty, absurdMode, customName: '',
            customPrompt: '', customVocab: '', customDescription: '', useCustomVocab: false, wordCountMin: 1, wordCountMax: 3,
          }, settings.csrfToken, settings.signal, settings.onUpdate, settings.maxRetries,settings.jobId);
          if (!result.ok || !result.data?.[0]?.paperId) throw new Error('No complete exam paper');
          paper = result.data;
        } else {
          paper = structuredClone(papers[slot].parts);
        }
        return () => {
          part.paper = paper;
          part.tasks = paper.flatMap((material) => material.questions.map((q) => ({
            ...attempt({ prompt: q.prompt }), id: q.id, generated: Boolean(settings),
          })));
        };
      }
      if (slot === 'task1' || slot === 'task2') {
        const instructions = 'IELTS Academic, target band ' + difficulty;
        const draft = slot === 'task1'
          ? await createWritingDraft({ kind: slot, subType: task1Type }, '', instructions, settings)
          : await createWritingDraft({ kind: slot, subType: task2Type }, task2Topic, instructions, settings);
        if (!draft) throw new Error('Missing writing draft');
        return () => {
          const retained = (part.drafts ?? []).filter((item) => item.taskKind !== slot);
          part.drafts = slot === 'task1' ? [draft, ...retained] : [...retained, draft];
          part.tasks = part.drafts.map((item) => ({
            ...attempt({ prompt: item.prompt, table: item.table }), id: item.id, generated: Boolean(settings),
          }));
        };
      }
      const prompts = selectPrompts(await loadTopics(), 'full', config.topicId);
      if (!prompts.length) throw new Error('No speaking topics');
      return () => {
        part.oral = {
          id: crypto.randomUUID(), mode: 'exam', part: 'full', scenario: '', prompts, modifiers: {},
          voiceOnly: false, showSubtitles: config.showSubtitles, transcriptNotes: '', feedback: '',
          turns: [{ role: 'examiner', text: prompts[0]!, at: Date.now(), promptIndex: 0 }],
          source: 'local', createdAt: Date.now(),
        };
        part.tasks = prompts.map((prompt) => attempt({ prompt }));
      };
    },
  };
}

// Pair listening and reading in one workflow. The server launches all seven
// units together, then returns one validated sequence in paper order.
function mockSteps(exam: PreparedExam, ext: ExtendedSiteState, retry?: MockSlot) {
  const { config, tasks, workflow } = exam.generation!;
  const slots = retry ? [retry] : mockSlots;
  const paired = workflow && tasks.listening.status !== 'ready' && tasks.reading.status !== 'ready' &&
    (!retry || retry === 'listening' || retry === 'reading');
  const steps = slots.filter((slot) => tasks[slot].status !== 'ready' &&
    !(paired && (slot === 'listening' || slot === 'reading'))).map((slot) => prepareSlot(exam, ext, slot));
  if (paired) {
    steps.unshift({
      remote: true, task: tasks.listening, companion: tasks.reading,
      async prepare(settings) {
        if (!settings) throw Error('Missing workflow settings');
        const shared = {
          mode: 'full' as const, fullScope: 'all' as const,
          difficulty: config.difficulty, absurdMode: config.absurdMode, customName: '',
          customPrompt: '', customVocab: '', customDescription: '', useCustomVocab: false, wordCountMin: 1, wordCountMax: 3,
        };
        const result = await generatePaperPair({
          ...(config.listeningOptions ?? ext.listeningConfig), ...shared, scenario: 'random', sectionNum: undefined,
          scenarioS1: config.scenarios[1], scenarioS2: config.scenarios[2],
          scenarioS3: config.scenarios[3], scenarioS4: config.scenarios[4],
        }, {
          ...(config.readingOptions ?? ext.readingConfig), ...shared, topic: config.readingTopic, questionTypes: undefined,
        }, settings, exam.id + '-papers');
        const pair = result.data;
        if (!result.ok || !pair) throw Error('Incomplete mock papers');
        return () => {
          for (const skill of ['listening', 'reading'] as const) {
            const part = exam.parts.find((item) => item.skill === skill)!;
            part.paper = pair[skill];
            part.tasks = part.paper.flatMap((page) => page.questions.map((q) => ({
              ...attempt({ prompt: q.prompt }), id: q.id, generated: true,
            })));
          }
        };
      },
    });
  }
  return steps;
}

export async function prepareMock(exam: PreparedExam, ext: ExtendedSiteState, retry?: MockSlot) {
  if (!exam.generation || exam.parts.some((part) => part.state !== 'ready')) return;
  const steps = mockSteps(exam, ext, retry);
  await runSteps(exam.id, steps, ext.aiRetryLimit);
}

// Standalone callers can also request a complete exam without attaching it to a workspace.
export async function makeExam(name: string, ext: ExtendedSiteState, config: Config, settings: Settings) {
  const exam = createMockRecord(name, config, Boolean(settings));
  for (const step of mockSteps(exam, ext)) {
    settings?.signal.throwIfAborted();
    const commit = await step.prepare(step.remote ? settings : null);
    settings?.signal.throwIfAborted();
    commit();
    step.task.status = 'ready';
    if (step.companion) step.companion.status = 'ready';
  }
  return exam;
}

export function syncSpeakingAnswers(part: ExamPart) {
  if (!part.oral) return;
  const turns = part.oral.turns;
  part.tasks.forEach((task, index) => {
    task.response = turns.filter((turn) => turn.role === 'candidate' && turn.promptIndex === index)
      .map((turn) => turn.text).join('\n');
  });
}

export function correctCount(part: ExamPart) {
  if (part.state === 'forfeited') return 0;
  if (!part.paper) return part.tasks.filter((task) => task.feedback === 'correct').length;
  const responses = new Map(part.tasks.map((task) => [task.id, task.response]));
  return part.paper.reduce((sum, page) => sum + page.questions.filter((question) =>
    matchesAnswer(question, responses.get(question.id), part.skill)).length, 0);
}

// Only report a band for a complete paper or a genuinely assessed response.
export function sectionBand(part: ExamPart) {
  if (part.state === 'forfeited' || part.state === 'expired') return 0;
  if (part.state !== 'submitted') return null;
  if (part.skill === 'reading' || part.skill === 'listening') {
    return estimatedBand(part.skill, correctCount(part), part.tasks.length);
  }
  if (part.skill === 'writing') {
    const first = readReport(part.tasks[0]?.feedback ?? '', true).overall;
    const second = readReport(part.tasks[1]?.feedback ?? '', false).overall;
    if ((!first && part.tasks[0]?.response.trim()) || (!second && part.tasks[1]?.response.trim())) return null;
    const weighted = (Number(first||0) + 2 * Number(second||0)) / 3;
    return Math.round(weighted * 10) / 10;
  }
  const answered = part.tasks.filter((task) => task.response.trim());
  if (!answered.length) return 0;
  if (part.oral?.feedback) {
    const whole = oralReport(part.oral.feedback);
    if (whole.band !== null) return whole.band;
  }
  let sum = 0;
  for (const task of answered) {
    const { band } = oralReport(task.feedback);
    if (band === null) return null;
    sum += band;
  }
  return Math.round(2 * sum / answered.length) / 2;
}

export function overallBand(parts: ExamPart[]) {
  if (parts.length !== 4) return null;
  let sum = 0;
  for (const part of parts) {
    const score = sectionBand(part);
    if (score === null) return null;
    sum += score;
  }
  return Math.round(sum / 2) / 2;
}
