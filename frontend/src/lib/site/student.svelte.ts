import { getContext, setContext, onDestroy, untrack } from 'svelte';
import { get } from 'svelte/store';
import { authStore } from '../auth';
import { siteText } from '../i18n/site';
import { extendedStorageKey, importTutorLibrary, loadExtendedState, saveExtendedState } from './storage';
import { blankStudy, loadStudy } from '../views/teacher/study';
import { finishPart } from '../views/teacher/exams';

import { siteRequest, SiteError } from './backend';
import type { ExtendedSiteState } from './types';
import type { Study } from '../views/teacher/study';

const siteFields = [
  'goals','dailyStudySeconds','readingConfig','readingHighlights','readingAnswers',
  'listeningConfig','listeningAnswers','bankFavorites','bankTemplates','importedLibrary',
  'plans','notebooks','customDecks','writingDrafts','writingLessons','speakingSessions',
  'listeningSections','readingPassages','markdownNotes','shortcuts','workshopProjects','cart',
] as const satisfies readonly (keyof ExtendedSiteState)[];
const studyFields = ['practice','threads','words','notes','tasks','archive','exams'] as const;
type Snapshot = Partial<Study & ExtendedSiteState>;
type Remote = { data: Snapshot | null; revision: number; wallet: Pick<ExtendedSiteState,'transactions'|'atBalance'|'backpack'|'checkins'> };
const workspace = Symbol('student');

export function studentData() {
  const instance = getContext<ReturnType<typeof createWorkspace>>(workspace);
  if (instance) {
    untrack(() => {
      if (instance.study.words.length || instance.study.notes.length) {
        importTutorLibrary(instance.ext, instance.study, get(siteText).words);
      }
    });
    return instance;
  }
  return createWorkspace();
}

// AppShell remounts the student workspace on a change of account.
export function createWorkspace() {
  const user = untrack(() => get(authStore).user);
  const key = 'aielts:study:1:' + (user ? 'account:' + user.id : 'guest');
  const extKey = extendedStorageKey(user?.id);
  let storageError = $state(false);
  function readStudy() {
    try {
      const data = loadStudy(key);
      for (const exam of data.exams) finishPart(exam, 'tick');
      return data;
    } catch {
      storageError = true;
      return blankStudy();
    }
  }

  const study = $state(readStudy());
  function readSite() {
    const state = loadExtendedState(extKey, () => { storageError = true; });
    if (user && !storageError && !localStorage.getItem(extKey)) {
      // Public practice samples remain accessible. Account history starts empty.
      state.plans = [];
      state.notebooks = [];
      state.customDecks = [];
      state.markdownNotes = [];
      state.workshopProjects = [];
      state.writingLessons = [];
      state.writingDrafts = [];
      state.classrooms = [];
      state.surveys = [];
      state.feedbacks = [];
      state.adminUsers = [];
      state.prompts = [];
    }
    if (!storageError && !user) importTutorLibrary(state, study, get(siteText).words);
    return state;
  }
  const ext = $state(readSite());

  const metaKey = key + ':sync';
  let ready = $state(!user);
  let issue = $state<'offline' | 'conflict' | ''>('');
  let revision = 0;
  let baseline = '';
  let latest = '';
  let dirty = false;
  let writing = false;
  let active = true;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();

  function snapshot() {
    const data: Record<string, unknown> = {};
    for (const key of siteFields) data[key] = ext[key];
    for (const key of studyFields) data[key] = study[key];
    return JSON.stringify(data);
  }

  function persistMeta() {
    try { localStorage.setItem(metaKey, JSON.stringify({ revision, dirty })); }
    catch { storageError = true; }
  }

  async function load() {
    if (!user) return;
    issue = '';
    try {
      const remote = await siteRequest<Remote>('study', undefined, 'GET', controller.signal);
      if (!active) return;
      const previous = JSON.parse(localStorage.getItem(metaKey) || 'null');
      revision = previous?.revision ?? 0;
      dirty = previous?.dirty ?? (!!localStorage.getItem(key) || !!localStorage.getItem(extKey));
      Object.assign(ext, remote.wallet);
      if (revision !== remote.revision && dirty) {
        issue = 'conflict';
      } else if (!dirty && remote.data) {
        for (const field of siteFields) {
          if (Object.hasOwn(remote.data, field)) {
            const value = remote.data[field];
            if (field === 'goals') Object.assign(ext.goals, value);
            else Object.assign(ext, { [field]: value });
          }
        }
        for (const field of studyFields) {
          if (Object.hasOwn(remote.data, field)) Object.assign(study, { [field]: remote.data[field] });
        }
        revision = remote.revision;
      }
      baseline = dirty ? '' : snapshot();
      if (study.words.length || study.notes.length) importTutorLibrary(ext, study, get(siteText).words);
      for (const exam of study.exams) finishPart(exam, 'tick');
      ready = true;
    } catch {
      if (active) issue = 'offline';
    }
  }

  async function flush() {
    if (!user || !dirty || writing || issue === 'conflict' || !active || get(authStore).user?.id !== user.id) return;
    writing = true;
    const data = latest;
    try {
      const result = await siteRequest<{revision:number}>('study', {
        account: user.id, revision, data: JSON.parse(data),
      }, 'PUT', controller.signal);
      if (!active) return;
      revision = result.revision;
      baseline = data;
      dirty = latest !== data;
      persistMeta();
      issue = '';
    } catch (error) {
      if (active) issue = error instanceof SiteError && error.status === 409 ? 'conflict' : 'offline';
    } finally {
      writing = false;
      if (active && dirty && !issue) void flush();
    }
  }

  function save() {
    if (!ready) return;
    if (!storageError) {
      try { localStorage.setItem(key, JSON.stringify(study)); }
      catch { storageError = true; }
      if (!saveExtendedState(extKey, ext)) storageError = true;
    }
    if (!user) return;
    const next = snapshot();
    if (latest === next) return;
    latest = next;
    dirty = writing || latest !== baseline;
    persistMeta();
    if (!dirty || timer) return;
    timer = setTimeout(() => { timer = undefined; void flush(); }, 800);
  }

  $effect(save);
  onDestroy(() => {
    active = false;
    controller.abort();
    clearTimeout(timer);
  });

  const value = { study, ext, save, load, flush, snapshot,
    get ready() { return ready; }, get issue() { return issue; },
    get storageError() { return storageError; } };
  setContext(workspace, value);
  return value;
}
