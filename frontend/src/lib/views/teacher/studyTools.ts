import {todayIsoDate} from '../../site/storage'
import {includesWord} from '../../site/vocabulary'
import {authStore} from '../../auth';
import { batch } from '@preact/signals-react';
import { snapshot } from '../../react/view';
import { importTutorLibrary } from '../../site/storage';
import { createExam } from './exams';
import { createNewFsrsState } from '../../site/fsrs';
import type { ExtendedSiteState } from '../../site/types';
import type { Study } from './study';

export const destinations = new Map([
  ['study.batch', '/teacher'],
  ['study.update_todo', '/tasks'],
  ['study.schedule_review', '/tasks'],
  ['study.generate_mock_sets', '/practice/ai/mock'],
  ['study.create_mock_exam', '/practice/ai/mock'],
  ['study.update_study_plan', '/vocabulary/plans'],
  ['study.add_vocabulary', '/vocabulary'],
  ['study.create_flashcards', '/vocabulary/custom-cards'],
  ['study.add_to_mistakes', '/vocabulary'],
  ['study.save_memory', '/teacher'],
  ['study.generate_paper', '/practice/ai/bank'],
  ['study.generate_practice', '/practice/ai/bank'],
  ['study.assess_writing', '/practice/ai/writing'],
  ['study.assess_speaking', '/practice/ai/speaking'],
  ['study.web_search', '/teacher'],

  ['study.draft_card', '/vocabulary/custom-cards'],
  ['study.draft_plan', '/vocabulary/plans'],
  ['study.save_note', '/notebook'],
  ['study.create_todo', '/tasks'],
  ['study.save_word', '/vocabulary'],
]);

const batchActions = new Set([
  'study.save_note', 'study.create_todo', 'study.update_todo', 'study.schedule_review',
  'study.draft_plan', 'study.update_study_plan', 'study.add_vocabulary',
  'study.add_to_mistakes', 'study.create_flashcards',
]);

export type StudyEdit = { action: string; text: string };

export function draftLimit(action: string) {
  if (action === 'study.batch') return 32768;
  if (['study.draft_plan', 'study.generate_practice', 'study.assess_writing', 'study.assess_speaking'].includes(action))
    return 12000;
  return 2048;
}

export function parseStudyEdits(text: string): StudyEdit[] | null {
  const encoder = new TextEncoder();
  if (encoder.encode(text).length > draftLimit('study.batch')) return null;
  try {
    const edits = JSON.parse(text);
    if (!Array.isArray(edits) || edits.length < 2 || edits.length > 10) return null;
    const seen = new Set<string>();
    for (const edit of edits) {
      if (!edit || Object.keys(edit).length !== 2 || !batchActions.has(edit.action) ||
          typeof edit.text !== 'string' || !edit.text.trim() ||
          encoder.encode(edit.text).length > draftLimit(edit.action)) return null;
      const key = JSON.stringify([edit.action, edit.text]);
      if (seen.has(key)) return null;
      seen.add(key);
    }
    return edits;
  } catch {
    return null;
  }
}

// Validate the whole preview on detached copies. Publish just the writable
// collections together, so a missing target cannot leave a partial edit.
function applyBatch(study: Study, ext: ExtendedSiteState, text: string, deckName: string) {
  const edits = parseStudyEdits(text);
  if (!edits) return false;
  const local = { ...study, notes: [...study.notes], tasks: snapshot(study.tasks), words: snapshot(study.words) };
  const site = {
    ...ext, plans: ext.plans.map((plan) => ({ ...plan })),
    notebooks: snapshot(ext.notebooks), customDecks: [...ext.customDecks],
    markdownNotes: [...ext.markdownNotes],
  };
  for (const edit of edits) {
    if (!applyStudyDraft(local, site, edit.action, edit.text, deckName)) return false;
  }
  if (edits.some((edit) => edit.action === 'study.save_note' || edit.action === 'study.add_vocabulary'))
    importTutorLibrary(site,local,deckName,authStore.value.user?.role==='admin');
  batch(() => {
    study.notes = local.notes;
    study.tasks = local.tasks;
    study.words = local.words;
    ext.plans = site.plans;
    ext.notebooks = site.notebooks;
    ext.customDecks = site.customDecks;
    ext.markdownNotes = site.markdownNotes;
    ext.importedLibrary = site.importedLibrary;
  });
  return true;
}

// The confirmed preview is the complete payload. There is no endpoint, user ID,
// price, script or model-selected identifier in a study action.
export function applyStudyDraft(study: Study, ext: ExtendedSiteState, action: string, text: string, deckName: string) {
  if (!destinations.has(action) || !text.trim() || new TextEncoder().encode(text).length > draftLimit(action)) return false;
  if (action === 'study.batch') return applyBatch(study, ext, text, deckName);
  if (action === 'study.save_note') {
    if (!study.notes.includes(text)) study.notes.unshift(text);
    return true;
  }
  if (action === 'study.create_todo') {
    if (!study.tasks.some((item) => !item.done && item.text === text)) study.tasks.unshift({ text, done: false });
    return true;
  }
  if (action === 'study.draft_plan') {
 if(ext.plans.length>=3 && authStore.value.user?.role!=='admin') return false;
    const [title, ...lines] = text.trim().split('\n');
    if (!title?.trim() || !lines.length || lines.length > 20 || ext.plans.some((p) => p.name === title.trim())) return false;
    const words: ExtendedSiteState['plans'][number]['words'] = [];
    for (const line of lines) {
      const [word, meaning, ...extra] = line.split('|').map((part) => part.trim());
      if (!word || !meaning || extra.length || words.some((w) => w.word.toLowerCase() === word.toLowerCase()))
        return false;
      const id = crypto.randomUUID();
      words.push({ id, word, meaning, phonetic: '', example: '', fsrs: createNewFsrsState(id) });
    }
    ext.plans.unshift({
      id: crypto.randomUUID(),
      name: title.trim(),
      dailyCount: words.length,
      lockedDay: null,
      studiedTodayIds: [],
      favorite: false,
      createdAt: Date.now(),
      words,
      articleCopyDraft: '',
      articleCopyDone: false,
      storyModeStage: 0,
      storyModeDone: false,
    });
    return true;
  }
  const op = action.slice('study.'.length);
  if (op === 'save_memory') {
    study.memories ??= [];
    if (!study.memories.includes(text)) study.memories.unshift(text);
    return true;
  }
  if (op === 'create_mock_exam') {
    study.exams.unshift(createExam(text));
    return true;
  }
  const pairs = text.split('\n').map((line) => line.split('|').map((s) => s.trim()));
  if (
    [
      'update_todo',
      'schedule_review',
      'update_study_plan',
      'add_vocabulary',
      'create_flashcards',
      'add_to_mistakes',
    ].includes(op)
  ) {
    if (pairs.length > 20 || pairs.some((row) => row.length !== 2 || !row[0] || !row[1])) return false;
    const [key, value] = pairs[0] as [string, string];
    if (op === 'update_todo') {
      const targets = study.tasks.filter((task) => task.text === key);
      if (targets.length !== 1 || pairs.length !== 1) return false;
      const item = targets[0]!;
      if (value === 'done') item.done = true;
      else item.text = value;
      return true;
    }
    if (op === 'update_study_plan') {
      const targets = ext.plans.filter((plan) => plan.name === key);
      if (targets.length !== 1 || pairs.length !== 1 || !/^\d{1,3}$/.test(value) || +value < 1 || +value > 200)
        return false;
      if(targets[0]!.lockedDay===todayIsoDate())return false
 targets[0]!.dailyCount = Number(value);
      return true;
    }
    if (op === 'schedule_review') {
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(key) ||
        !Number.isFinite(Date.parse(key)) ||
        new Date(key).toISOString().slice(0, 10) !== key
      )
        return false;
      const label = key + ' · ' + value;
      if (!study.tasks.some((t) => t.text === label && !t.done))
        study.tasks.unshift({ text: label, done: false, dueDate: key });
      return true;
    }
    if (op === 'create_flashcards') {
      const cards = pairs.map(([front, back]) => {
        const id = crypto.randomUUID();
        return { id, front: front!, back: back!, hint: '', fsrs: createNewFsrsState(id) };
      });
      ext.customDecks.unshift({
        id: crypto.randomUUID(),
        title: cards[0]!.front,
        description: deckName,
        dailyCount: Math.min(10, cards.length),
        favorite: false,
        createdAt: Date.now(),
        cards,
      });
      return true;
    }
    if (op === 'add_vocabulary') {
      for (const [term, meaning] of pairs) {
        if (!study.words.some((w) => w.term.toLowerCase() === term!.toLowerCase()))
          study.words.push({ term: term!, meaning: meaning! });
      }
      return true;
    }
    let nb = ext.notebooks.find((book) => !book.isPublic && book.description === deckName);
    if (!nb) {
      if (ext.notebooks.length >= 10 && authStore.value.user?.role!=='admin') return false;
      nb = {
        id: crypto.randomUUID(),
        title: deckName,
        description: deckName,
        color: 'blue',
        isPublic: false,
        createdAt: Date.now(),
        entries: [],
      };
      ext.notebooks.unshift(nb);
      nb = ext.notebooks[0]!;
    }
    for (const [term, meaning] of pairs) {
      if (term?.trim()&&!includesWord(nb.entries,term))
        nb.entries.unshift({
          id: crypto.randomUUID(),
          word: term!.trim(),
          customMeaning: meaning!,
          tags: ['mistake'],
          notes: deckName,
          phonetic: '',
          masteryLevel: 0,
          addedAt: Date.now(),
          lastReviewed: null,
        });
    }
    return true;
  }
  if (op !== 'draft_card' && op !== 'save_word') return false;
  const [term, meaning, ...extra] = text.split('\t');
  if (!term || !meaning || extra.length) return false;
  if (action === 'study.save_word') {
    if (!study.words.some((item) => item.term.toLowerCase() === term.toLowerCase()))
      study.words.push({ term, meaning });
    return true;
  }
  const id = crypto.randomUUID();
  ext.customDecks.unshift({
    id: crypto.randomUUID(),
    title: term,
    description: deckName,
    dailyCount: 1,
    favorite: false,
    createdAt: Date.now(),
    cards: [{ id, front: term, back: meaning, hint: '', fsrs: createNewFsrsState(id) }],
  });
  return true;
}
