import type { StudyResult } from './tutorWorkflowResult';
import type { Step } from '../../site/tutorProgress';
import type { Labels } from '../../i18n/teacher';
import type { Exam } from './exams';
import type { PaperJob } from '../../site/paperJobs';

export const skills = ['listening', 'speaking', 'reading', 'writing'] as const;
export type Skill = typeof skills[number];
export type Tool = 'words' | 'tasks' | 'notes';
export type Word = { term: string; meaning: string };
export type Message = { studyResult?: StudyResult; studyResults?: StudyResult[]; steps?: Step[]; taskId?:string; role: 'user' | 'assistant'; content: string };
export type TutorContext = { compacted?: number; messages: number; limit: number; totalTokens: number; estimated?: boolean; truncated?: boolean };
export type Thread = { id: string; title?: string; messages: Message[]; sample?: number; remoteId?: string; context?: TutorContext };
export type Exercise = {
  table?: string[][];
  prompt: string;
  passage?: string;
  choices?: string[];
  correct?: number;
  explanation?: string;
};
export type Attempt = {
  id: string;
  created: number;
  favorite: number;
  template: boolean;
  exercise: Exercise;
  response: string;
  feedback: string;
  generated: boolean;
  topic: string;
};

export function examples(t: Labels) {
  return [
    {
      title: t.sample1, skill: 'writing', question: t.question1,
      quote: 'Cars are bad for the environment, so the government should tell people to drive less.',
      intro: t.intro1, translation: t.trans1,
      answer: 'Excessive reliance on private cars worsens air pollution. Governments should therefore encourage the use of public transport.',
      words: [
        { term: 'excessive reliance on', meaning: t.point11 },
        { term: 'worsens air pollution', meaning: t.point12 },
        { term: 'encourage the use of', meaning: t.point13 }
      ]
    },
    {
      title: t.sample2, skill: 'speaking', question: t.question2, quote: 'What do you like most about your hometown?',
      intro: t.intro2, translation: t.trans2,
      answer: 'What I like most is how easy it is to get around. I live within walking distance of the river, so I often take a stroll along the bank after dinner.',
      words: [
        { term: 'what I like most', meaning: t.point21 },
        { term: 'get around', meaning: t.point22 },
        { term: 'within walking distance of', meaning: t.point23 }
      ]
    },
    {
      title: t.sample3, skill: 'reading', question: t.question3, quote: 'The new lights helped the library reduce its energy use.',
      intro: t.intro3, translation: t.trans3,
      answer: 'The library replaced its old lights. As a result, annual electricity consumption fell by nearly a fifth.',
      words: [
        { term: 'as a result', meaning: t.point31 },
        { term: 'electricity consumption', meaning: t.point32 },
        { term: 'fell by', meaning: t.point33 }
      ]
    }
  ] as const;
}

export function attempt(exercise: Exercise): Attempt {
  return {
    id: crypto.randomUUID(), created: Date.now(), favorite: 0, template: false,
    exercise, response: '', feedback: '', topic: '', generated: false
  };
}

export type Entry = { skill: Skill; attempt: Attempt };

export function bankEntries(study: Study): Entry[] {
  const active = skills.map(skill => ({ skill, attempt: study.practice[skill] }));
  return [...active, ...study.archive].sort((a, b) =>
    Number(b.attempt.template) - Number(a.attempt.template) ||
    b.attempt.favorite - a.attempt.favorite || b.attempt.created - a.attempt.created);
}

// Each skill has one active draft. Moving it to the archive preserves previous attempts.
export function openAttempt(study: Study, skill: Skill, next: Attempt) {
  const current = study.practice[skill];
  if (current.id === next.id) return;
  study.archive = study.archive.filter(entry => entry.attempt.id !== next.id);
  study.archive.unshift({ skill, attempt: current });
  study.practice[skill] = next;
}

export function repeatAttempt(source: Attempt) {
  const exercise = { ...source.exercise };
  if (exercise.choices) exercise.choices = [...exercise.choices];
  if (exercise.table) exercise.table = exercise.table.map(row => [...row]);
  return { ...attempt(exercise), generated: source.generated };
}

export function blankStudy() {
  return {
    memories: [] as string[], threads: [] as Thread[], words: [] as Word[], notes: [] as string[],
    tasks: [] as { text: string; done: boolean; dueDate?:string }[],
    archive: [] as Entry[],
    exams: [] as Exam[],
    paperJobs: [] as PaperJob[],
    practice: {
      listening: attempt({
        passage: 'This is a reminder about Saturday’s walking tour. We originally planned to meet at the station at nine, but the first train arrives at nine fifteen. Please meet outside the museum at half past nine instead.',
        prompt: 'Where will the group meet on Saturday?',
        choices: ['At the station', 'Outside the museum', 'Inside the museum'], correct: 1,
        explanation: 'The speaker changes the plan: “Please meet outside the museum at half past nine instead.”'
      }),
      reading: attempt({
        passage: 'A library replaced the lights in its reading rooms last spring. Its annual electricity use fell by 18 per cent, even though it stayed open two hours longer each weekday. The library did not publish the cost of the new equipment.',
        prompt: 'The library recovered the cost of the new lights within a year.',
        choices: ['True', 'False', 'Not given'], correct: 2,
        explanation: 'The text gives a reduction in energy use but no purchase cost or payback period.'
      }),
      writing: attempt({ prompt: 'Some people believe governments should invest more in public transport than in new roads. To what extent do you agree or disagree? Give reasons and examples. Write at least 250 words.' }),
      speaking: attempt({ prompt: 'What do you like most about the area where you live? Give an example from your everyday life.' })
    }
  };
}

export type Study = ReturnType<typeof blankStudy>;

export function loadStudy(key: string): Study {
  const raw = localStorage.getItem(key);
  if (!raw) return blankStudy();
  const saved = JSON.parse(raw);
  if (![saved.words, saved.notes, saved.threads, saved.tasks].every(Array.isArray) ||
      !skills.every(skill => typeof saved.practice?.[skill]?.exercise?.prompt === 'string')) {
    throw new Error('Invalid study data');
  }
  // Keep drafts written before the question bank was introduced.
  saved.memories ??= [];
  saved.archive ??= [];
  saved.exams ??= [];
  saved.paperJobs ??= [];
  if (!Array.isArray(saved.paperJobs)) throw new Error('Invalid paper jobs');
  if (!Array.isArray(saved.archive) || !Array.isArray(saved.exams)) throw new Error('Invalid history');
  for (const skill of skills) {
    const previous = saved.practice[skill];
    if (!previous.id) saved.practice[skill] = { ...attempt(previous.exercise), ...previous };
  }
  return saved;
}
