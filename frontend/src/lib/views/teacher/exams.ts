import { attempt, type Attempt, type Exercise, type Skill } from './study';
import { checkLocalAnswer } from './transport';
import type { ListeningSectionData, ReadingPassageData, SpeakingSessionRecord, WritingTaskDraft } from '../../site/types';

export const sectionOrder: Skill[] = ['listening', 'reading', 'writing', 'speaking'];
export const minutes = { listening: 32, reading: 60, writing: 60, speaking: 0 };

type SectionState = 'ready' | 'running' | 'submitted' | 'expired' | 'forfeited';
export type ExamPart = {
  skill: Skill;
  tasks: Attempt[];
  paper?: (ListeningSectionData | ReadingPassageData)[];
  drafts?: WritingTaskDraft[];
  oral?: SpeakingSessionRecord;
  marked?: string[];
  selected?: number;
  state: SectionState;
  deadline: number | null;
};

export type Exam = {
  id: string;
  name: string;
  created: number;
  parts: ExamPart[];
};

// Original short exercises for the browser-only exam. No external service is required.
const material: Record<Skill, Exercise[]> = {
  listening: [{
    passage: 'Welcome to the community garden. The entrance fee used to be five pounds. Thanks to our sponsors, entry is now free. A guided walk costs three pounds, and you can hire a pair of gardening gloves for two pounds.',
    prompt: 'How much will a visitor pay for entry and a guided walk without gloves?',
    choices: ['£2', '£3', '£5'], correct: 1,
    explanation: 'Entry is free. Only the guided walk costs £3.'
  }],
  reading: [{
    passage: 'In 2021 a team installed sensors on two roofs of a city hospital. One roof had been planted with wildflowers, while the other was covered with gravel. On hot afternoons the planted surface was cooler. The team measured surface temperatures only and collected no data on electricity bills.',
    prompt: 'The hospital spent less on electricity after planting the roof.',
    choices: ['True', 'False', 'Not given'], correct: 2,
    explanation: 'Only surface temperatures were measured. There is no information about electricity costs.'
  }],
  writing: [{
    prompt: 'The table shows the percentage of commuters using three modes of transport in a town. Summarise the main features and make comparisons where relevant. Write at least 150 words.',
    table: [['Transport', '2010', '2020'], ['Car', '60%', '45%'], ['Bus', '30%', '35%'], ['Bicycle', '10%', '20%']]
  }, {
    prompt: 'Some cities have made public transport free to reduce car use. Do the advantages of this policy outweigh the disadvantages? Give reasons and examples. Write at least 250 words.'
  }],
  speaking: [{
    prompt: 'Describe a public space you enjoy visiting. Say where it is, how often you visit, what you do there and why you like it.'
  }]
};

export function createExam(name: string, now = Date.now()): Exam {
  return {
    id: crypto.randomUUID(), name, created: now,
    parts: sectionOrder.map(skill => ({
      skill, state: 'ready', deadline: null, tasks: material[skill].map(item => attempt(structuredClone(item)))
    }))
  };
}

export function currentPart(exam: Exam) {
  return exam.parts.find(part => part.state === 'ready' || part.state === 'running');
}

export function startPart(exam: Exam, now = Date.now()) {
  const part = currentPart(exam);
  if (!part || part.state !== 'ready') return;
  const duration = minutes[part.skill];
  part.state = 'running';
  part.deadline = duration ? now + duration * 60000 : null;
}

export function finishPart(exam: Exam, action: 'submit' | 'forfeit' | 'tick', now = Date.now()) {
  const part = currentPart(exam);
  if (!part || part.state !== 'running') return;
  const expired = part.deadline !== null && now >= part.deadline;
  if (!expired && action === 'tick') return;
  if (expired) {
    const answered = part.tasks.filter(task => task.response.trim()).length;
    const complete = answered > 0 && answered === part.tasks.length;
    if (action === 'tick' && !complete && now <= part.deadline! + 60000) return;
    part.state = answered ? 'submitted' : 'expired';
  }
  else part.state = action === 'forfeit' ? 'forfeited' : 'submitted';
  for (const task of part.tasks) {
    if (part.state === 'forfeited' || !task.response.trim()) continue;
    if (task.exercise.choices) {
      task.feedback = checkLocalAnswer(task.exercise, task.response);
    }
  }
}

export function clockText(milliseconds: number) {
  const seconds = Math.max(0, Math.ceil(milliseconds / 1000));
  const mm = Math.floor(seconds / 60).toString().padStart(2, '0');
  const ss = (seconds % 60).toString().padStart(2, '0');
  return mm + ':' + ss;
}
