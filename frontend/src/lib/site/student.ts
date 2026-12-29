import { mergeStudy, patchInPlace } from './mergeStudy';
import * as View from '../react/view';
import { getContext, setContext, onDestroy, untrack } from '../react/view';
import { get } from '../react/store';
import { authStore } from '../auth';
import { siteText } from '../i18n/site';
import { extendedStorageKey, importTutorLibrary, loadExtendedState, saveExtendedState } from './storage';
import { blankStudy, loadStudy } from '../views/teacher/study';
import { finishPart } from '../views/teacher/exams';

import { siteRequest, SiteError } from './backend';
import type { ExtendedSiteState } from './types';
import type { Study } from '../views/teacher/study';

const siteFields = [
  'goals',
  'dailyStudySeconds',
  'readingConfig',
  'readingUnderlines',
  'readingHighlights',
  'readingAnswers',
  'listeningConfig',
  'listeningAnswers',
  'historyState',
  'bankFavorites',
  'bankTemplates',
  'importedLibrary',
  'plans',
  'notebooks',
  'customDecks',
  'writingSets',
  'writingDrafts',
  'writingLessons',
  'speakingSessions',
  'listeningSections',
  'readingPassages',
  'markdownNotes',
  'shortcuts',
  'workshopProjects',
  'cart',
] as const satisfies readonly (keyof ExtendedSiteState)[];
const studyFields = [
  'memories',
  'practice',
  'threads',
  'words',
  'notes',
  'tasks',
  'archive',
  'exams',
  'paperJobs',
] as const;
type Snapshot = Partial<Study & ExtendedSiteState>;
type Remote = {
  serverTime?: number;
  data: Snapshot | null;
  revision: number;
  wallet: Pick<ExtendedSiteState, 'transactions' | 'atBalance' | 'backpack' | 'checkins'>;
};
const workspace = Symbol('student');

export function studentData() {
  const instance = getContext<ReturnType<typeof createWorkspace>>(workspace);
  if (instance) {
    untrack(() => {
      if (instance.study.words.length || instance.study.notes.length) {
        importTutorLibrary(
          instance.ext,
          instance.study,
          get(siteText).words,
          get(authStore).user?.role === 'admin',
        );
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
  let storageError = View.state(false);
  function readStudy() {
    try {
      const data = loadStudy(key);
      if (!user) for (const exam of data.exams) finishPart(exam, 'tick');
      return data;
    } catch {
      storageError.value = true;
      return blankStudy();
    }
  }

  const study = View.state(readStudy());
  function readSite() {
    const state = loadExtendedState(extKey, () => {
      storageError.value = true;
    });
    if (user && !storageError.value && !localStorage.getItem(extKey)) {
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
    if (!storageError.value && !user)
      importTutorLibrary(state, study.value, get(siteText).words, get(authStore).user?.role === 'admin');
    return state;
  }
  const ext = View.state(readSite());

  const metaKey = key + ':sync';
  let ready = View.state(!user);
  let issue = View.state<'offline' | 'conflict' | ''>('');
  let revision = 0;
  let baseline = '';
  let latest = '';
  let dirty = false;
  const pending = View.state(false);
  const conflictPath = View.state('');
  let retried = false;
  const baseKey = metaKey + ':base';
  function rememberBase() {
    if (!baseline) return;
    try {
      localStorage.setItem(baseKey, JSON.stringify({ revision, source: baseline }));
    } catch {
      /* In-memory merge is still safe. */
    }
  }
  function applyDocument(document: Snapshot) {
    for (const field of siteFields)
      if (Object.hasOwn(document, field)) {
        if (field === 'goals') Object.assign(ext.value.goals, document.goals);
        else Object.assign(ext.value, { [field]: patchInPlace(ext.value[field], document[field]) });
      }
    for (const field of studyFields)
      if (Object.hasOwn(document, field))
        Object.assign(study.value, { [field]: patchInPlace(study.value[field], document[field]) });
  }
  function reconcile(remote: Remote) {
    if (!baseline || !remote.data) return false;
    const next = mergeStudy(JSON.parse(baseline), JSON.parse(snapshot()), remote.data);
    if (!next.data) {
      conflictPath.value = next.conflict ?? '';
      return false;
    }
    revision = remote.revision;
    baseline = JSON.stringify(remote.data);
    rememberBase();
    applyDocument(next.data);
    latest = '';
    return true;
  }
  async function recover() {
    if (!user) return;
    const remote = await siteRequest<Remote>('study', undefined, 'GET', controller.signal);
    if (!active || !remote.data) return;
    try {
      localStorage.setItem(metaKey + ':backup:' + Date.now(), snapshot());
    } catch {
      storageError.value = true;
      return;
    }
    revision = remote.revision;
    applyDocument(remote.data);
    baseline = snapshot();
    rememberBase();
    dirty = false;
    pending.value = false;
    latest = '';
    issue.value = '';
    conflictPath.value = '';
    retried = false;
    save();
    persistMeta();
    window.location.reload();
  }

  let writing = false;
  let active = true;
  let clockOffset = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();

  function snapshot() {
    const data: Record<string, unknown> = {};
    for (const key of siteFields) data[key] = ext.value[key];
    for (const key of studyFields) data[key] = study.value[key];
    return JSON.stringify(data);
  }

  function persistMeta() {
    try {
      localStorage.setItem(metaKey, JSON.stringify({ revision, dirty }));
    } catch {
      storageError.value = true;
    }
  }

  async function load() {
    if (!user) return;
    issue.value = '';
    try {
      const remote = await siteRequest<Remote>('study', undefined, 'GET', controller.signal);
      if (!active) return;
      clockOffset = remote.serverTime ? remote.serverTime - Date.now() : 0;
      const previous = JSON.parse(localStorage.getItem(metaKey) || 'null');
      revision = previous?.revision ?? 0;
      dirty = previous?.dirty ?? (!!localStorage.getItem(key) || !!localStorage.getItem(extKey));
      Object.assign(ext.value, remote.wallet);
      if (dirty) {
        const cached = JSON.parse(localStorage.getItem(baseKey) || 'null');
        baseline = cached?.revision === revision ? cached.source : '';
      }
      if (revision !== remote.revision && dirty) {
        if (!reconcile(remote)) issue.value = 'conflict';
      } else if (!dirty && remote.data) {
        for (const field of siteFields) {
          if (Object.hasOwn(remote.data, field)) {
            const value = remote.data[field];
            if (field === 'goals') Object.assign(ext.value.goals, value);
            else Object.assign(ext.value, { [field]: value });
          }
        }
        for (const field of studyFields) {
          if (Object.hasOwn(remote.data, field)) Object.assign(study.value, { [field]: remote.data[field] });
        }
        revision = remote.revision;
      }
      if (!dirty) {
        baseline = snapshot();
        rememberBase();
      }
      pending.value = dirty;
      if (study.value.words.length || study.value.notes.length)
        importTutorLibrary(
          ext.value,
          study.value,
          get(siteText).words,
          get(authStore).user?.role === 'admin',
        );
      for (const exam of study.value.exams) finishPart(exam, 'tick', Date.now() + clockOffset);
      ready.value = true;
    } catch {
      if (active) issue.value = 'offline';
    }
  }

  async function flush() {
    if (
      !user ||
      !dirty ||
      writing ||
      issue.value === 'conflict' ||
      !active ||
      get(authStore).user?.id !== user.id
    )
      return;
    writing = true;
    const data = latest;
    try {
      const result = await siteRequest<{ revision: number }>(
        'study',
        {
          account: user.id,
          revision,
          data: JSON.parse(data),
        },
        'PUT',
        controller.signal,
      );
      if (!active) return;
      revision = result.revision;
      baseline = data;
      rememberBase();
      retried = false;
      dirty = latest !== data;
      persistMeta();
      issue.value = '';
    } catch (error) {
      if (!active) return;
      if (error instanceof SiteError && error.status === 409) {
        issue.value = 'conflict';
        if (!retried && baseline) {
          retried = true;
          try {
            const remote = await siteRequest<Remote>('study', undefined, 'GET', controller.signal);
            if (active && reconcile(remote)) {
              issue.value = '';
              save();
            }
          } catch {
            /* Preserve the draft until the cloud can be read. */
          }
        }
      } else issue.value = error instanceof SiteError && error.status === 422 ? 'conflict' : 'offline';
    } finally {
      writing = false;
      pending.value = dirty;
      if (active && dirty && !issue.value) void flush();
    }
  }

  function save() {
    if (!ready.value) return;
    for (const exam of study.value.exams) finishPart(exam, 'tick', Date.now() + clockOffset);
    if (!storageError.value) {
      try {
        localStorage.setItem(key, JSON.stringify(study.value));
      } catch {
        storageError.value = true;
      }
      if (!saveExtendedState(extKey, ext.value)) storageError.value = true;
    }
    if (!user) return;
    const next = snapshot();
    if (latest === next) return;
    latest = next;
    dirty = writing || latest !== baseline;
    pending.value = dirty;
    persistMeta();
    if (!dirty || timer) return;
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, 800);
  }

  View.watch(save);
  onDestroy(() => {
    active = false;
    controller.abort();
    clearTimeout(timer);
  });

  const value = {
    study: study.value,
    ext: ext.value,
    save,
    load,
    flush,
    snapshot,
    recover,
    serverNow: () => Date.now() + clockOffset,
    get pending() {
      return pending.value;
    },
    get conflictPath() {
      return conflictPath.value;
    },
    get ready() {
      return ready.value;
    },
    get issue() {
      return issue.value;
    },
    get storageError() {
      return storageError.value;
    },
  };
  setContext(workspace, value);
  return value;
}
