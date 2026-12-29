import { describe, expect, it } from 'vitest';
import { createInitialExtendedState } from '../lib/site/seed';
import { canRepeatPaper, repeatPaper } from '../lib/site/legacyPaper';
import { matchesAnswer } from '../lib/site/examReview';
import { practiceParts } from '../lib/site/bank';

const reading = {
  id: 20,
  title: 'My saved paper',
  skill: 'reading',
  content: {
    questionType: 'full',
    title: 'A collection',
    passages: [{
      passageNum: 1,
      title: 'First text',
      passage: 'A. The park is open.\n\nB. Birds nest there.',
      sections: [
        {
          questionType: 'matching_headings', instructions: 'Choose a heading.',
          headings_bank: { i: 'Wildlife', ii: 'Visiting hours' },
          questions: [{ id: 1, paragraph: 'B', answer: 'i' }],
        },
        {
          questionType: 'summary_completion', summary_text: 'The (1) ___ is open.',
          word_bank: { A: 'garden', B: 'park' }, startId: 2,
          questions: [{ id: 2, answer: 'B', explanation: 'See A.' }],
        },
      ],
    }, {
      passageNum: 2,
      title: 'Second text',
      passage: 'The forecast was for rain.',
      sections: [{
        questionType: 'note_completion', startId: 14, note_content: 'Expect (1) ____.',
        questions: [{ id: 14, answers: ['rain', 'showers'] }],
      }],
    }],
  },
  answer: { 1: 'ii' },
  feedback: 'Previous result',
};

const map = {
  type: 'map',
  options: ['A', 'B'],
  questions: [{ id: 16, question: 'Find the cafe.', answer: 'B' }],
  map: {
    width: 600, height: 400, imagePath: 'private/unavailable.png',
    landmarks: [{ label: 'A', x: 180, y: 100 }, { label: 'B', x: 480, y: 200 }, { label: 'Entrance', x: 240, y: 320 }],
  },
};

describe('Historical listening and reading exercises', () => {
  it('preserves grouped material and options while isolating both replays from the source and its answers', () => {
    const ext = createInitialExtendedState();
    const original = structuredClone(reading);
    const answers = structuredClone(ext.readingAnswers);
    const path = repeatPaper(ext, 'reading', reading)!;
    const bankId = path.split('bankId=')[1]!;
    expect(path).toBe('/reading?bankId=' + bankId);
    const parts = practiceParts(ext.readingPassages, { bankId });
    expect(parts).toHaveLength(2);
    expect(parts[0]!.customName).toBe('My saved paper');
    expect(parts[0]!.title).toBe('First text');
    expect(parts[0]!.paragraphs[1]).toEqual({ key: 'B', text: 'Birds nest there.' });
    const [heading, summary] = parts[0]!.questions;
    expect(heading!.prompt).toBe('Paragraph B');
    expect(heading!.options).toEqual(['i. Wildlife', 'ii. Visiting hours']);
    expect(matchesAnswer(heading!, heading!.options![0])).toBe(true);
    expect(summary!.prompt).toBe('The _____ is open.');
    expect(matchesAnswer(summary!, summary!.options![1])).toBe(true);
    const note = parts[1]!.questions[0]!;
    expect(note.number).toBe(14);
    expect(matchesAnswer(note, 'SHOWERS')).toBe(true);
    expect(repeatPaper(ext, 'reading', reading)).not.toBe(path);
    expect(ext.readingPassages[0]!.questions[0]!.id).not.toBe(heading!.id);
    expect(ext.readingAnswers).toEqual(answers);
    expect(reading).toEqual(original);
  });

  it.each([
    ['true_false', 'easy', 'T', ['True', 'False'], 'True'],
    ['true_false', 'normal', 'NG', ['True', 'False', 'Not Given'], 'Not Given'],
    ['yes_no', 'normal', 'no', ['Yes', 'No', 'Not Given'], 'No'],
  ] as const)('uses the original judgement options for %s / %s', (questionType, judgementMode, answer, options, expected) => {
    const ext = createInitialExtendedState();
    const data = { questionType, judgementMode, passage: 'City parks.', questions: [{ question: 'Open?', answer }] };
    expect(repeatPaper(ext, 'reading', JSON.stringify(data))).toBeTruthy();
    expect(ext.readingPassages[0]!.questions[0]).toMatchObject({ answer: expected, options: [...options] });
  });

  it('supports nested legacy option banks, single underscores and explicit binary choices', () => {
    const site = createInitialExtendedState();
    const paper = {
      passage: 'A brief visit.',
      sections: [
        { questionType: 'summary_completion', summary_text: 'A (1) _ visit.',
          word_bank: [{ letter: 'A', text: 'long' }, { letter: 'B', text: 'brief' }], questions: [{ answer: 'B' }] },
        { questionType: 'true_false', questions: [{ question: 'Short?', options: { True: '', False: '' }, answer: 'True' }] },
      ],
    };
    expect(repeatPaper(site, 'reading', { content_json: JSON.stringify(paper) })).toBeTruthy();
    const [summary, choice] = site.readingPassages[0]!.questions;
    expect(summary).toMatchObject({ answer: 'B. brief', prompt: 'A _____ visit.' });
    expect(choice!.options).toEqual(['True', 'False']);
  });

  it('binds form slots, skips the duplicate flattened list, and uses only genuine map coordinates', () => {
    const ext = createInitialExtendedState();
    const source = { type: 'full', title: 'An outing', sections: [
      { sectionNum: 1, sectionType: 'form', passage: 'The date is Friday.', form_content: 'Date: (1) ___ / (2) ___',
        questions: [{ id: 1, answers: ['Friday'] }, { id: 2, answers: ['May'] }] },
      { sectionNum: 2, sectionType: 'mixed', passage: 'Turn left.', subsections: [
        { type: 'multiple_choice', questions: [{ id: 11, question: 'Where?', options: { A: 'Here', B: 'There' }, answer: 'B' }] },
        map,
      ], questions: map.questions },
      { sectionNum: 4, sectionType: 'note', passage: 'Study design.', note_content: 'Method: (1) ____',
        questions: [{ id: 31, answers: ['survey'] }] },
    ] };
    const path = repeatPaper(ext, 'listening', source)!;
    const sections = practiceParts(ext.listeningSections, { bankId: path.split('bankId=')[1]! });
    expect(sections).toHaveLength(3);
    expect(sections[0]!.formRows).toEqual([{ label: 'Date', value: '[Q1] / [Q2]' }]);
    expect(sections[1]!.questions.map((q) => q.number)).toEqual([11, 16]);
    expect(sections[1]!.mapFeatures).toEqual([{ label: 'Entrance', x: 40, y: 80 }]);
    expect(sections[1]!.mapLabels?.[1]).toEqual({ key: 'B', label: 'B', x: 80, y: 50 });
    expect(JSON.stringify(sections)).not.toContain('private/');
    expect(sections[2]!.questions[0]).toMatchObject({ type: 'article', number: 31, prompt: 'Method: _____' });
  });

  it('keeps other gaps blank and never turns a missing map into invented material', () => {
    const site = createInitialExtendedState();
    const article = { type: 'article', title: 'Names', passage: 'Sam and Mia.', blanked_passage: '_____ and _____.',
      questions: [{ answers: ['Sam'] }, { answers: ['Mia'] }] };
    expect(repeatPaper(site, 'listening', article)).toBeTruthy();
    expect(site.listeningSections[0]!.questions.map((q) => q.prompt)).toEqual(['_____ and [Q2].', '[Q1] and _____.']);
    const snapshot = structuredClone(site);
    for (const invalid of [null, '{}', { type: 'full', sections: [] },
      { ...map, passage: 'Tour', map: { imageUrl: 'https://example.com/missing.png' } },
      { type: 'full', sections: [article, { ...map, passage: 'Tour', map: null }] },
      { ...article, questions: [{ answers: [] }] }]) {
      expect(canRepeatPaper('listening', invalid)).toBe(false);
      expect(repeatPaper(site, 'listening', invalid)).toBeNull();
    }
    expect(canRepeatPaper('writing', reading)).toBe(false);
    expect(canRepeatPaper(undefined, reading)).toBe(false);
    expect(site).toEqual(snapshot);
  });
});
