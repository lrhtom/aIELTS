import { parsePaper, parsePaperPair } from '../../site/paperWorkflow';
import { recordAssessment } from '../../site/assessmentHistory';
import { readReport } from '../../site/writingReport';
import type { ExtendedSiteState, SpeakingSessionRecord, WritingTaskDraft } from '../../site/types';
import { oralReport } from '../site/pages/SpeakingSession';
import { attempt, skills, type Skill, type Study } from './study';
import type { PanelRequest } from './learnerPanel';

export type StudyResult = { kind: 'paper'; id: string; skill: 'listening'|'reading' } | { kind: 'mock'; id: string } | {
  kind: 'exercise' | 'essay' | 'oral';
  id: string;
  skill: Skill;
};

// Only a known destination can be restored from conversation history.
export function resultPath(result: StudyResult) {
  if (!result || typeof result.id !== 'string') return;
  if (result.kind === 'mock') return '/practice/ai/mock';
  if (!skills.includes(result.skill)) return;
  const id = encodeURIComponent(result.id);
  if (result.kind === 'paper' && (result.skill === 'reading' || result.skill === 'listening')) return '/' + result.skill + '?bankId=' + id;
  if (result.kind === 'essay') return '/writing/correction?id=' + id;
  if (result.kind === 'oral') return '/speaking/summary?id=' + id;
  if (result.kind === 'exercise') return '/practice/ai/bank?skill=' + result.skill + '&legacy=' + id;
  return undefined;
}

function savePaper(input: string, output: Record<string, unknown>, site: ExtendedSiteState) {
  const scope = input.split('\n')[0]!;
  if (!/^(both|reading(:[1-3])?|listening(:[1-4])?)$/.test(scope)) throw Error('Invalid scope');
  const [subject, position] = scope.split(':');
  if (output.skill !== (subject === 'both' ? 'papers' : subject)) throw Error('Wrong subject');
  const shared = {
    mode: 'full' as const, fullScope: position ? 'single' as const : 'all' as const,
    customName: '', customDescription: '', customPrompt: '', customVocab: '',
  };
  const listening = { ...site.listeningConfig, ...shared, sectionNum: Number(position ?? 1) as 1|2|3|4 };
  const reading = { ...site.readingConfig, ...shared, passageNum: Number(position ?? 1) as 1|2|3, questionTypes: undefined };
  const pair = subject === 'both' ? parsePaperPair(output, listening, reading) : undefined;
  const audio = subject === 'listening' ? parsePaper(output, listening) : pair?.listening;
  const passages = subject === 'reading' ? parsePaper(output, reading) : pair?.reading;
  if ((!audio && !passages) || pair === null) throw Error('Invalid paper');
  const refs: StudyResult[] = [];
  if (audio?.[0]?.paperId) {
    site.listeningSections.unshift(...audio);
    refs.push({ kind: 'paper', id: audio[0].paperId, skill: 'listening' });
  }
  if (passages?.[0]?.paperId) {
    site.readingPassages.unshift(...passages);
    refs.push({ kind: 'paper', id: passages[0].paperId, skill: 'reading' });
  }
  return { ref: refs[0]!, extra: refs.slice(1), summary: (audio?.[0]?.title ?? passages?.[0]?.title)! };
}

// Reuse the confirmed material. Never use an answer, record ID or URL supplied
// by the model as the destination of an assessment.
export function saveWorkflowResult(request: PanelRequest, study: Study, site: ExtendedSiteState) {
  const output = request.result;
  const input = request.text ?? '';
  if (request.approved && output && request.operation === 'generate_paper') return savePaper(input, output, site);
  const split = input.indexOf('\n');
  const prompt = input.slice(0, split).trim();
  const response = input.slice(split + 1).trim();
  if (!request.approved || !output || split < 1 || !prompt || !response) throw Error('Missing approved input');
  const skill = skills.find((value) => value === output.skill);
  if (!skill) throw Error('Invalid practice skill');
  if (request.operation === 'generate_practice') {
    if (skill !== prompt || typeof output.prompt !== 'string' || !output.prompt.trim()) throw Error('Invalid practice');
    const exercise = attempt({
      prompt: output.prompt,
      passage: typeof output.passage === 'string' ? output.passage : undefined,
      choices: Array.isArray(output.choices) && output.choices.every((v) => typeof v === 'string') ? output.choices : undefined,
      correct: typeof output.correct === 'number' ? output.correct : undefined,
      explanation: typeof output.explanation === 'string' ? output.explanation : undefined,
    });
    exercise.generated = true;
    exercise.topic = response;
    study.archive.unshift({ skill, attempt: exercise });
    return { ref: { kind: 'exercise', id: exercise.id, skill } as const, summary: output.prompt };
  }
  const feedback = output.feedback;
  if (typeof feedback !== 'string' || !feedback.trim()) throw Error('Missing report');
  const now = Date.now();
  const id = crypto.randomUUID();
  if (request.operation === 'assess_writing' && skill === 'writing') {
    const task1 = /\btask\s*1\b|小作文|\b(chart|graph|diagram|table) (below |above )?(shows|illustrates|compares)\b/i.test(prompt);
    const report = readReport(feedback, task1);
    if (!report.overall) throw Error('Missing writing score');
    const draft: WritingTaskDraft = {
      id, taskKind: task1 ? 'task1' : 'task2', subType: 'custom', topic: '', prompt, response,
      submittedAt: now, updatedAt: now, feedback: '', source: 'workflow',
    };
    recordAssessment(draft, response, feedback);
    site.writingDrafts.unshift(draft);
    return { ref: { kind: 'essay', id, skill } as const, summary: 'IELTS Writing · ' + report.overall };
  }
  if (request.operation === 'assess_speaking' && skill === 'speaking') {
    const report = oralReport(feedback);
    if (report.band === null) throw Error('Missing speaking score');
    const part = /\bpart\s*([123])\b/i.exec(prompt)?.[1];
    const session: SpeakingSessionRecord = {
      id, source: 'workflow', mode: part ? 'exam' : 'chat', part: part === '2' ? 'part2' : part === '3' ? 'part3' : 'part1',
      createdAt: now, submittedAt: now, scenario: '', modifiers: {}, prompts: [prompt], showSubtitles: true,
      voiceOnly: false, transcriptNotes: '', feedback: '',
      turns: [{ role: 'examiner', text: prompt, promptIndex: 0, at: now },
              { role: 'candidate', text: response, promptIndex: 0, at: now }],
    };
    recordAssessment(session, response, feedback);
    site.speakingSessions.unshift(session);
    return { ref: { kind: 'oral', id, skill } as const, summary: 'IELTS Speaking · ' + report.band.toFixed(1) };
  }
  throw Error('Unexpected assessment');
}
