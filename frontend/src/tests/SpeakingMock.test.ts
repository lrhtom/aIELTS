import { matchesAnswer } from '../lib/site/examReview';
import { describe, expect, it } from 'vitest';
import { createInitialExtendedState } from '../lib/site/seed';
import type { SpeakingSessionRecord } from '../lib/site/types';
import { currentPart, finishPart, startPart } from '../lib/views/teacher/exams';
import { correctCount, makeExam, overallBand, sectionBand, syncSpeakingAnswers } from '../lib/views/site/pages/MockPaper';
import { insertFollowUp, repeatSpeaking, oralConfig, appendAnswer, assessmentInput, currentPrompt, openPrompt, oralReport, targetList, usedTargets } from '../lib/views/site/pages/SpeakingSession';

const feedback = JSON.stringify({ grammar: 6, vocab: 7, relevance: 8, coherence: 7, depth: 7, advice: 'Give examples.' });

function session(): SpeakingSessionRecord {
  return {
    id: 'spoken', mode: 'exam', part: 'part1', prompts: ['Where?', 'Why?'], scenario: '',
    modifiers: {}, voiceOnly: false, showSubtitles: true, transcriptNotes: '',
    turns: [{ role: 'examiner', text: 'Where?', promptIndex: 0, at: 1 }],
    feedback: '', createdAt: 1, source: 'local',
  };
}

describe('Speaking', () => {
  it('shows only supported scores, leaving plain feedback and incomplete data unscored', () => {
    expect(oralReport(feedback).band).toBe(7);
    expect(oralReport('Legacy feedback').advice).toBe('Legacy feedback');
    expect(oralReport('{"grammar":9}').band).toBeNull();
    expect(oralReport(feedback.replace('"depth":7', '"depth":10')).band).toBeNull();
  });

  it('pairs each submitted answer with its question even after changing questions', () => {
    const interview = session();
    interview.transcriptNotes = 'At home';
    appendAnswer(interview);
    expect(currentPrompt(interview)).toBe(1);
    interview.transcriptNotes = 'It is quieter';
    appendAnswer(interview);
    openPrompt(interview, 0);
    interview.transcriptNotes = 'Also in a local library';
    appendAnswer(interview);
    expect(assessmentInput(interview).answer).toBe('#1 At home\n#2 It is quieter\n#1 Also in a local library');
    expect(currentPrompt(interview)).toBe(0);
    expect(interview.transcriptNotes).toBe('');
  });

  it('retains old transcripts without guessing question associations', () => {
    const interview = session();
    interview.turns = [
      { role: 'examiner', text: 'Where?', at: 1 }, { role: 'examiner', text: 'Why?', at: 1 },
      { role: 'candidate', text: 'Here.', at: 2 },
    ];
    expect(assessmentInput(interview)).toEqual({ prompt: '#1 Where?\n#2 Why?', answer: 'Here.' });
  });

  it('counts whole words or phrases, allowing punctuation without matching substrings', () => {
    const interview = session();
    interview.targetWords = targetList('art, ART；in fact, c++');
    interview.transcriptNotes = 'In fact, I learnt C++ in the park at a party.';
    appendAnswer(interview);
    expect(usedTargets(interview)).toEqual(['in fact', 'c++']);
  });
});

describe('Four-skill mock', () => {
  it('isolates full papers, grades local answers and keeps the section sequence after expiry', async () => {
    const ext = createInitialExtendedState();
    const drafts = structuredClone(ext.writingDrafts);
    const exam = await makeExam('Mock', ext, {
      difficulty: '7.0', absurdMode: false,
      scenarios: { 1: 'random', 2: 'random', 3: 'random', 4: 'random' },
      readingTopic: 'random', task1Type: 'table', task2Type: 'report', task2Topic: 'technology',
      topicId: 0, showSubtitles: true,
    }, null);
    const listening = currentPart(exam)!;
    expect(listening.tasks).toHaveLength(40);
    expect(listening.paper).toHaveLength(4);
    expect(exam.parts[1]?.tasks).toHaveLength(40);
    expect(exam.parts[1]?.paper).toHaveLength(3);
    expect(exam.parts[2]?.drafts).toHaveLength(2);
    startPart(exam, 0);
    listening.tasks[0]!.response = listening.paper![0]!.questions[0]!.answer!;
    finishPart(exam, 'tick', 32 * 60000 - 1);
    expect(listening.state).toBe('running');
    finishPart(exam, 'tick', 32 * 60000);
    expect(listening.state).toBe('submitted');
    expect(correctCount(listening)).toBe(1);
    expect(currentPart(exam)?.skill).toBe('reading');
    expect(Object.keys(ext.listeningAnswers)).toHaveLength(0);
    expect(ext.writingDrafts).toEqual(drafts);
    const speaking = exam.parts[3]!;
    expect(speaking.oral?.prompts.some((prompt) => prompt.startsWith('Part 2'))).toBe(true);
    speaking.oral!.transcriptNotes = 'This is my first response.';
    appendAnswer(speaking.oral!);
    syncSpeakingAnswers(speaking);
    expect(speaking.tasks[0]?.response).toBe('This is my first response.');
    expect(speaking.tasks[1]?.response).toBe('');
    expect(overallBand(exam.parts)).toBeNull();
    for (const part of exam.parts.slice(1)) {
      startPart(exam);
      finishPart(exam, 'submit');
      expect(part.state).toBe('submitted');
    }
    expect(overallBand(exam.parts)).toBeNull();
    const writing = exam.parts[2]!;
    writing.tasks[0]!.feedback = '{"Overall_Band":6}';
    writing.tasks[1]!.feedback = '{"Overall_Band":7}';
    expect(sectionBand(writing)).toBe(6.7);
    speaking.oral!.feedback = feedback;
    expect(sectionBand(speaking)).toBe(7);
    expect(overallBand(exam.parts)).toBe(3.5);
  });
});

it('matches number words only for listening fill-in answers', () => {
  const question = { id: 'q', type: 'short_answer' as const, prompt: 'How many?', answer: '15 | 15 minutes' };
  expect(matchesAnswer(question,'fifteen','listening')).toBe(true);
  expect(matchesAnswer(question,'fifteen minutes','listening')).toBe(true);
  expect(matchesAnswer(question,'fifteen','reading')).toBe(false);
  expect(matchesAnswer({...question, type: 'map'},'fifteen','listening')).toBe(false);
});

it('never carries scores, submission flags or answers into a fresh speaking session', () => {
  const old = session();
  old.transcriptNotes = 'At home';
  appendAnswer(old, 4300);
  old.submittedAt = 42;
  old.feedback = feedback;
  old.partFeedback = {part1:feedback};
  const copy = repeatSpeaking(old);
  expect(copy.id).not.toBe(old.id);
  expect(copy.turns).toHaveLength(1);
  expect(copy.turns[0]?.promptIndex).toBe(0);
  expect(copy.submittedAt).toBeUndefined();
  expect(copy.partFeedback).toBeUndefined();
  expect(copy.feedback).toBe('');
  expect(old.submittedAt).toBe(42);
  expect(oralConfig(old)).toMatchObject({part:'part1', recordedSeconds:[{question:1,seconds:4}], unanswered:[2]});
});

it('keeps existing answer associations while inserting an immediate follow-up', () => {
  const old = session();
  openPrompt(old,1);
  old.transcriptNotes = 'It is quieter.';
  appendAnswer(old);
  openPrompt(old,0);
  insertFollowUp(old,0,'When?');
  expect(old.prompts).toEqual(['Where?', 'When?', 'Why?']);
  expect(currentPrompt(old)).toBe(1);
  expect(assessmentInput(old).answer).toBe('#3 It is quieter.');
});
