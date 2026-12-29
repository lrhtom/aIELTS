import { createInitialExtendedState } from './seed';
import { normalizePractice } from './bank';
import type { Study } from '../views/teacher/study';
import type { ExtendedSiteState } from './types';

export function extendedStorageKey(userId?: string | number | null): string {
  return 'aielts:site:1:' + (userId != null ? `account:${userId}` : 'guest');
}

export function loadExtendedState(key: string, onError?: () => void): ExtendedSiteState {
  const base = createInitialExtendedState();
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return base;
    const saved = JSON.parse(raw) as Partial<ExtendedSiteState>;
    if (!saved || typeof saved !== 'object' || Array.isArray(saved)) throw new Error('Invalid site data');
    const state: ExtendedSiteState = {
      ...base,
      ...saved,
      bankFavorites: { ...saved.bankFavorites },
      bankTemplates: { ...saved.bankTemplates },
      goals: { ...base.goals, ...(saved.goals ?? {}) },
      readingConfig: { ...base.readingConfig, ...(saved.readingConfig ?? {}) },
      listeningConfig: { ...base.listeningConfig, ...(saved.listeningConfig ?? {}) },
      checkins: Array.isArray(saved.checkins) ? saved.checkins : base.checkins,
      dailyStudySeconds:
        saved.dailyStudySeconds && typeof saved.dailyStudySeconds === 'object'
          ? saved.dailyStudySeconds
          : base.dailyStudySeconds,
      transactions: Array.isArray(saved.transactions) ? saved.transactions : base.transactions,
      backpack: Array.isArray(saved.backpack) ? saved.backpack : base.backpack,
      cart: Array.isArray(saved.cart) ? saved.cart : base.cart,
      notebooks: Array.isArray(saved.notebooks) ? saved.notebooks : base.notebooks,
      plans: Array.isArray(saved.plans) ? saved.plans : base.plans,
      customDecks: Array.isArray(saved.customDecks) ? saved.customDecks : base.customDecks,
      readingPassages: Array.isArray(saved.readingPassages) && saved.readingPassages.length
        ? saved.readingPassages
        : base.readingPassages,
      listeningSections: Array.isArray(saved.listeningSections) && saved.listeningSections.length
        ? saved.listeningSections
        : base.listeningSections,
      writingSets:Array.isArray(saved.writingSets)?saved.writingSets:[],
      writingDrafts: Array.isArray(saved.writingDrafts) ? saved.writingDrafts : base.writingDrafts,
      writingLessons: Array.isArray(saved.writingLessons) ? saved.writingLessons : base.writingLessons,
      speakingSessions: Array.isArray(saved.speakingSessions) ? saved.speakingSessions : base.speakingSessions,
      prompts: Array.isArray(saved.prompts) ? saved.prompts : base.prompts,
      workshopProjects: Array.isArray(saved.workshopProjects) ? saved.workshopProjects : base.workshopProjects,
      markdownNotes: Array.isArray(saved.markdownNotes) ? saved.markdownNotes : base.markdownNotes,
      shortcuts: Array.isArray(saved.shortcuts) ? saved.shortcuts : base.shortcuts,
      modelConfigs: Array.isArray(saved.modelConfigs) && saved.modelConfigs.length
        ? saved.modelConfigs.map((m) => ({ ...m, keyConfiguredOnServer: Boolean(m.keyConfiguredOnServer) }))
        : base.modelConfigs,
      feedbacks: Array.isArray(saved.feedbacks) ? saved.feedbacks : base.feedbacks,
      surveys: Array.isArray(saved.surveys) ? saved.surveys : base.surveys,
      adminUsers: Array.isArray(saved.adminUsers) && saved.adminUsers.length ? saved.adminUsers : base.adminUsers,
      bannedIps: Array.isArray(saved.bannedIps) ? saved.bannedIps : base.bannedIps,
      classrooms: Array.isArray(saved.classrooms) && saved.classrooms.length ? saved.classrooms : base.classrooms,
      lastSubmittedKeys: Array.isArray(saved.lastSubmittedKeys) ? saved.lastSubmittedKeys.slice(-200) : [],
    };
    normalizePractice(state);
    return state;
  } catch {
    onError?.();
    return base;
  }
}

// Both stores are scoped to the same account by the caller. Keep edits and deletions
// in the newer library even when the original tutor history is still present.
export function importTutorLibrary(state: ExtendedSiteState, study: Study, title: string,admin=false) {
  const imported = new Set(state.importedLibrary?.words);
  const existing = new Set(state.notebooks.flatMap((book) => book.entries.map((e) => e.word.trim().toLowerCase())));
  for (const { term, meaning } of study.words) {
    const word = term.trim();
    const key = word.toLowerCase();
    if (!word || imported.has(key)) continue;
    if (!existing.has(key)) {
      let target = state.notebooks.find((book) => !book.isPublic);
      if (!target) {
        if (!admin && state.notebooks.length >= 10) continue;
        target = {
          id: crypto.randomUUID(), title, description: '', color: 'blue',
          isPublic: false, createdAt: Date.now(), entries: [],
        };
        state.notebooks.unshift(target);
      }
      target.entries.unshift({
        id: crypto.randomUUID(), word, phonetic: '', customMeaning: meaning, notes: '',
        tags: ['tutor'], masteryLevel: 0, addedAt: Date.now(), lastReviewed: null,
      });
    }
    imported.add(key);
  }
  // Tutor notes are prepended. Consume only the new prefix, oldest first.
  const count = Math.max(0, study.notes.length - (state.importedLibrary?.noteCount ?? 0));
  for (const content of study.notes.slice(0, count).reverse()) {
    if (!content.trim() || state.markdownNotes.some((n) => n.content === content)) continue;
    state.markdownNotes.unshift({
      id: crypto.randomUUID(), content, tags: ['tutor'], updatedAt: Date.now(),
      title: content.trim().split('\n')[0]!.slice(0, 36),
    });
  }
  state.importedLibrary = { words: [...imported], noteCount: study.notes.length };
}

export function saveExtendedState(key: string, state: ExtendedSiteState): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function todayIsoDate(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function computeStreak(dates: Set<string>, today = todayIsoDate()): number {
  let count = 0;
  const cursor = new Date(`${today}T00:00:00`);
  // Allow streak ending today or yesterday if today is not yet checked in.
  if (!dates.has(todayIsoDate(cursor))) {
    cursor.setDate(cursor.getDate() - 1);
  }
  while (dates.has(todayIsoDate(cursor))) {
    count += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return count;
}

export function computeCheckinBonus(streak: number): number {
  let bonus = 1000;
  if (streak % 7 === 0) bonus += 10_000;
  if (streak % 30 === 0) bonus += 30_000;
  if (streak % 100 === 0) bonus += 100_000;
  if (streak % 365 === 0) bonus += 1_000_000;
  if (streak % 1000 === 0) bonus += 10_000_000;
  return bonus;
}

export function claimIdempotencyKey(state: ExtendedSiteState, key: string): boolean {
  if (state.lastSubmittedKeys.includes(key)) return false;
  state.lastSubmittedKeys.push(key);
  if (state.lastSubmittedKeys.length > 200) {
    state.lastSubmittedKeys.splice(0, state.lastSubmittedKeys.length - 200);
  }
  return true;
}

export function daysUntilDate(target: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(target)) return null;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const end = new Date(`${target}T00:00:00`).getTime();
  return Math.ceil((end - startToday) / 86_400_000);
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}
