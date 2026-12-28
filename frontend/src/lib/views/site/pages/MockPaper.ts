import { loadTopics, selectPrompts } from '../../../site/catalog';
import { estimatedBand, matchesAnswer } from '../../../site/examReview';
import { readReport } from '../../../site/writingReport';
import { oralReport } from './SpeakingSession';
import { generatePaper } from '../../../site/paperWorkflow';
import { papers } from '../../../site/papers';
import type { DifficultyBand, ExtendedSiteState, WritingTask1Type, WritingTask2Type } from '../../../site/types';
import { createWritingDraft } from '../../../site/writingWorkflow';
import { createExam, type ExamPart } from '../../teacher/exams';
import { attempt } from '../../teacher/study';

type Config = {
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

// Keep generated materials inside the exam. The practice bank must not reveal answers mid-exam.
export async function makeExam(name: string, ext: ExtendedSiteState, config: Config, settings: Settings) {
  const exam = createExam(name);
  const topics = await loadTopics();
  const prompts = selectPrompts(topics, 'full', config.topicId);
  if (!prompts.length) throw new Error('No speaking topics');
  const { difficulty, absurdMode, scenarios, readingTopic, task1Type, task2Type, task2Topic } = config;
  for (const part of exam.parts) {
    settings?.signal.throwIfAborted();
    if (part.skill === 'listening' || part.skill === 'reading') {
      if (settings) {
        const paperConfig = part.skill === 'listening' ? {
          ...ext.listeningConfig, scenario: 'random', scenarioS1: scenarios[1], scenarioS2: scenarios[2],
          scenarioS3: scenarios[3], scenarioS4: scenarios[4],
        } : { ...ext.readingConfig, topic: readingTopic };
        const result = await generatePaper({
          ...paperConfig, mode: 'full', fullScope: 'all', difficulty, absurdMode,
          customPrompt: '', customVocab: '', wordCountMin: 1, wordCountMax: 3,
        }, settings.csrfToken, settings.signal, settings.onUpdate, settings.maxRetries);
        if (!result.ok || !result.data?.[0]?.paperId) throw new Error('No complete exam paper');
        part.paper = result.data;
      } else {
        part.paper = structuredClone(papers[part.skill].parts);
      }
      part.tasks = part.paper.flatMap((material) => material.questions.map((q) => ({
        ...attempt({ prompt: q.prompt }), id: q.id, generated: Boolean(settings),
      })));
    } else if (part.skill === 'writing') {
      const instructions = 'IELTS Academic, target band ' + difficulty;
      const first = await createWritingDraft({ kind: 'task1', subType: task1Type }, '', instructions, settings);
      if (!first) throw new Error('Missing Task 1');
      const second = await createWritingDraft({ kind: 'task2', subType: task2Type }, task2Topic, instructions, settings);
      if (!second) throw new Error('Missing Task 2');
      part.drafts = [first, second];
      part.tasks = part.drafts.map((draft) => ({
        ...attempt({ prompt: draft.prompt, table: draft.table }), id: draft.id, generated: Boolean(settings),
      }));
    } else {
      part.oral = {
        id: crypto.randomUUID(), mode: 'exam', part: 'full', scenario: '', prompts, modifiers: {},
        voiceOnly: false, showSubtitles: config.showSubtitles, transcriptNotes: '', feedback: '',
        turns: [{ role: 'examiner', text: prompts[0]!, at: Date.now(), promptIndex: 0 }],
        source: 'local', createdAt: Date.now(),
      };
      part.tasks = prompts.map((prompt) => attempt({ prompt }));
    }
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
    matchesAnswer(question, responses.get(question.id))).length, 0);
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
    if (!first || !second) return null;
    const weighted = (Number(first) + 2 * Number(second)) / 3;
    return Math.round(weighted * 10) / 10;
  }
  const answered = part.tasks.filter((task) => task.response.trim());
  if (!answered.length) return null;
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
