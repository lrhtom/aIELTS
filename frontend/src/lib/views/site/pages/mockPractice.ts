import type { ListeningSectionData, ReadingPassageData, SpeakingSessionRecord, WritingTaskDraft } from '../../../site/types';
import type { ExamPart } from '../../teacher/exams';

export type EndSection = (action: 'submit' | 'forfeit') => void;

export type MockPractice = {
  examId: string;
  part: ExamPart;
  listening: ListeningSectionData[];
  reading: ReadingPassageData[];
  answers: Record<string, string>;
  remaining: () => number | null;
  end: EndSection;
};

// A mock and an ordinary practice may have identical question IDs. Bind the
// shared controls to this attempt alone, including writes before an expiry.
export function bindMockPractice(
  examId: string, part: ExamPart, remaining: () => number | null, end: EndSection,
): MockPractice {
  const answers: Record<string, string> = Object.create(null);
  const listening: ListeningSectionData[] = [];
  const reading: ReadingPassageData[] = [];
  for (const material of part.paper ?? []) {
    if ('paragraphs' in material) reading.push(material);
    else listening.push(material);
  }

  // Older short exams store a choice index and have no paper object. Project
  // the prompt into the same components without changing their grading format.
  const short = !part.paper?.length;
  part.tasks.forEach((task, index) => {
    const options = short ? task.exercise.choices : undefined;
    Object.defineProperty(answers, task.id, {
      enumerable: true,
      get() {
        if (!options || task.response === '') return task.response;
        return options[Number(task.response)] ?? '';
      },
      set(value: string) {
        if (part.state !== 'running') return;
        if (!options || !value) task.response = value;
        else {
          const choice = options.indexOf(value);
          if (choice >= 0) task.response = String(choice);
        }
      },
    });
    if (!short) return;
    const question: ListeningSectionData['questions'][number] & ReadingPassageData['questions'][number] = {
      id: task.id, number: index + 1, prompt: task.exercise.prompt,
      type: options?.length ? 'multiple_choice' : 'short_answer', options,
    };
    const text = task.exercise.passage ?? '';
    if (part.skill === 'listening') {
      const number = ([1, 2, 3, 4] as const)[index] ?? 1;
      listening.push({ id: task.id, number, scenario: '', title: 'Section ' + number, transcript: text, questions: [question] });
    } else if (part.skill === 'reading') {
      const label = 'Passage ' + (index + 1);
      reading.push({ id: task.id, label, title: label, paragraphs: [{ key: 'A', text }], questions: [question] });
    }
  });
  return { examId, part, listening, reading, answers, remaining, end };
}

export function mockDraft(part: ExamPart, index: number): WritingTaskDraft | undefined {
  const task = part.tasks[index];
  if (!task) return;
  return part.drafts?.[index] ?? {
    id: task.id, taskKind: index === 0 ? 'task1' : 'task2', subType: 'Task ' + (index + 1),
    topic: task.topic, prompt: task.exercise.prompt, table: task.exercise.table, response: task.response,
    updatedAt: task.created, submittedAt: null, feedback: '', source: 'local',
  };
}

export function shortOralSession(part: ExamPart): SpeakingSessionRecord {
  const prompts = part.tasks.map((task) => task.exercise.prompt);
  const turns: SpeakingSessionRecord['turns'] = [];
  for (const [index, task] of part.tasks.entries()) {
    turns.push({ role: 'examiner', text: task.exercise.prompt, at: task.created, promptIndex: index });
    if (!task.response) break;
    turns.push({ role: 'candidate', text: task.response, at: task.created, promptIndex: index });
  }
  return {
    id: part.tasks[0]?.id ?? crypto.randomUUID(), mode: 'exam', part: 'full', scenario: '',
    prompts, turns, modifiers: {}, voiceOnly: false, showSubtitles: true, transcriptNotes: '',
    feedback: '', source: 'local', createdAt: part.tasks[0]?.created ?? Date.now(),
  };
}
