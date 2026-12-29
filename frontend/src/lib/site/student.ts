import { batch } from '@preact/signals-react';
import { equal, mergeStudy, patchInPlace } from './mergeStudy';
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
  const baseKey = metaKey + ':base';
  const ready = View.state(!user);
  const issue = View.state<'offline' | 'rejected' | ''>('');
  const pending = View.state(false);
  const controller = new AbortController();
  let revision = 0;
  let baseline = '';
  const confirmedStarts = View.rawState(new Set<string>());
  function rememberExamStarts(exams: Study['exams'] = []) {
    const confirmed = new Set<string>();
    for (const exam of exams) {
      for (const part of exam.parts) {
        if (part.state === 'running') confirmed.add(JSON.stringify([exam.id, part.skill, part.deadline]));
      }
    }
    confirmedStarts.value = confirmed;
  }
  let latest = '';
  let dirty = false;
  let active = true;
  let clockOffset = 0;
  let retryDelay = 1500;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let request: Promise<boolean> | undefined;
  let pullRequested = false;
  let writing = false;
  let warning: ReturnType<typeof setTimeout> | undefined;

  function currentAccount() {
    return active && !!user && get(authStore).user?.id === user.id;
  }

  function snapshot() {
    const data: Record<string, unknown> = {};
    for (const field of siteFields) data[field] = ext.value[field];
    for (const field of studyFields) data[field] = study.value[field];
    return JSON.stringify(data);
  }

  function readCache(name: string) {
    try {
      return JSON.parse(localStorage.getItem(name) ?? 'null');
    } catch {
      return null;
    }
  }

  function rememberBase() {
    try {
      localStorage.setItem(baseKey, JSON.stringify({ revision, source: baseline }));
    } catch {
      // The in-memory baseline remains usable even if browser storage is full.
    }
  }

  function persistMeta() {
    try {
      localStorage.setItem(metaKey, JSON.stringify({ revision, dirty }));
    } catch {
      storageError.value = true;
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

  function restoreMeta() {
    const meta = readCache(metaKey);
    revision = Number.isSafeInteger(meta?.revision) ? meta.revision : 0;
    dirty = meta?.dirty ?? Boolean(readCache(key) || readCache(extKey));
    const saved = readCache(baseKey);
    if (dirty && saved?.revision === revision && typeof saved.source === 'string') {
      try {
        const parsed = JSON.parse(saved.source);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) baseline = saved.source;
      } catch {
        // A missing or damaged baseline cannot authorize an overwrite.
      }
    }
  }

  // The server owns conflicts. Never replace a divergent local draft until
  // its account-specific recovery copy has been written successfully.
  function reconcile(remote: Remote, rejected?: string[]) {
    const local = snapshot();
    const draft = JSON.parse(local);
    const previous = baseline ? JSON.parse(baseline) : undefined;
    const cloud = { ...(previous ?? draft), ...remote.data };
    // A draft with no cached baseline at the same revision must be sent once.
    // A newer server revision, however, cannot safely be overwritten.
    const initialUpload = dirty && !previous && !rejected && revision === remote.revision;
    let next = cloud;
    let backup = false;
    if (dirty && (previous || revision === remote.revision)) {
      if (previous && revision !== remote.revision) {
        const merged = mergeStudy(previous, draft, cloud, true);
        next = merged.data ?? cloud;
        backup = !!merged.conflict || !merged.data;
      } else {
        next = draft;
      }
    } else if (dirty) {
      backup = !equal(draft, cloud);
    }
    if (rejected) {
      // Older servers do not identify the failed policy group.
      const protectedFields = ['plans', 'notebooks', 'exams'] as const;
      for (const field of protectedFields) {
        if (rejected.length && !rejected.includes(field)) continue;
        const accepted = remote.data?.[field] ?? [];
        next[field] = accepted;
        cloud[field] = accepted;
      }
      backup = true;
    }
    if (backup) {
      try {
        localStorage.setItem(metaKey + ':backup:' + revision, local);
      } catch {
        storageError.value = true;
        throw new Error('Unable to preserve the local study draft');
      }
    }

    batch(() => {
      clockOffset = remote.serverTime ? remote.serverTime - Date.now() : 0;
      revision = remote.revision;
      Object.assign(ext.value, remote.wallet);
      rememberExamStarts(remote.data?.exams);
      applyDocument(next);
      baseline = initialUpload ? '' : equal(next, cloud) ? snapshot() : JSON.stringify(cloud);
      rememberBase();
      latest = '';
      if (study.value.words.length || study.value.notes.length)
        importTutorLibrary(ext.value, study.value, get(siteText).words, user?.role === 'admin');
      ready.value = true;
      save();
    });
    if (rejected) {
      issue.value = 'rejected';
      clearTimeout(warning);
      warning = setTimeout(() => {
        if (issue.value === 'rejected') issue.value = '';
      }, 6000);
    }
  }

  function schedule(delay: number) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void sync(pullRequested || issue.value === 'offline');
    }, delay);
  }

  async function pull(rejected?: string[]) {
    const remote = await siteRequest<Remote>('study', undefined, 'GET', controller.signal);
    if (!currentAccount()) return;
    if (!ready.value) restoreMeta();
    if (!ready.value || rejected || revision !== remote.revision) reconcile(remote, rejected);
    else {
      clockOffset = remote.serverTime ? remote.serverTime - Date.now() : 0;
      Object.assign(ext.value, remote.wallet);
    }
  }

  async function synchronize() {
    let conflicts = 0;
    let rejected = false;
    try {
      while (currentAccount()) {
        if (!ready.value || pullRequested) {
          pullRequested = false;
          await pull();
          if (!currentAccount()) break;
        }
        if (!dirty) {
          if (issue.value === 'offline') issue.value = '';
          retryDelay = 1500;
          return !rejected;
        }
        const data = latest;
        writing = true;
        try {
          const result = await siteRequest<{ revision: number }>(
            'study',
            { account: user!.id, revision, data: JSON.parse(data) },
            'PUT',
            controller.signal,
          );
          if (!currentAccount()) break;
          revision = result.revision;
          baseline = data;
          rememberExamStarts(JSON.parse(data).exams);
          rememberBase();
          dirty = latest !== data;
          pending.value = dirty;
          persistMeta();
        } catch (error) {
          writing = false;
          if (!currentAccount()) break;
          if (!(error instanceof SiteError) || ++conflicts > 2) throw error;
          if (error.status === 409) await pull();
          else if (error.status === 422 && !rejected) {
            rejected = true;
            await pull(error.rejected);
          } else throw error;
        } finally {
          writing = false;
        }
      }
    } catch {
      if (currentAccount()) {
        issue.value = 'offline';
        schedule(retryDelay);
        retryDelay = Math.min(30000, retryDelay * 2);
      }
    }
    return false;
  }

  function sync(refresh = false): Promise<boolean> {
    if (!currentAccount()) return Promise.resolve(!user);
    if (request) {
      if (refresh) pullRequested = true;
      return request;
    }
    clearTimeout(timer);
    timer = undefined;
    pullRequested = refresh;
    request = synchronize().finally(() => {
      request = undefined;
      if (currentAccount() && issue.value !== 'offline' && (dirty || pullRequested)) schedule(0);
    });
    return request;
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
    if (!currentAccount()) return;
    const next = snapshot();
    if (latest === next) return;
    latest = next;
    dirty = writing || latest !== baseline;
    pending.value = dirty;
    persistMeta();
    if (dirty && !timer && !request) schedule(800);
  }

  View.watch(save);
  View.onMount(() => {
    if (!user) return;
    const reconnect = () => void sync(true);
    const wake = () => {
      if (!document.hidden) reconnect();
    };
    const changed = (event: StorageEvent) => {
      if (event.key !== metaKey || !event.newValue) return;
      const meta = readCache(metaKey);
      if (!meta?.dirty && meta?.revision > revision) reconnect();
    };
    window.addEventListener('online', reconnect);
    window.addEventListener('focus', wake);
    window.addEventListener('storage', changed);
    document.addEventListener('visibilitychange', wake);
    return () => {
      window.removeEventListener('online', reconnect);
      window.removeEventListener('focus', wake);
      window.removeEventListener('storage', changed);
      document.removeEventListener('visibilitychange', wake);
    };
  });

  onDestroy(() => {
    active = false;
    controller.abort();
    clearTimeout(timer);
    clearTimeout(warning);
  });

  const value = {
    study: study.value,
    ext: ext.value,
    save,
    load: () => sync(true),
    flush: () => sync(),
    startConfirmed(examId: string, skill: string, deadline: number | null) {
      return !user || confirmedStarts.value.has(JSON.stringify([examId, skill, deadline]));
    },
    signal: controller.signal,
    serverNow: () => Date.now() + clockOffset,
    get pending() {
      return pending.value;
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
