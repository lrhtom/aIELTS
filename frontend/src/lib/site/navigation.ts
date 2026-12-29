import type { Skill, Tool } from '../views/teacher/study';

export const tools: Tool[] = ['words', 'notes', 'tasks'];

export type SitePage =
  | Skill
  | Tool
  | 'dashboard'
  | 'hub'
  | 'collection'
  | 'mock'
  | 'insights'
  | 'books'
  | 'plans'
  | 'customCards'
  | 'workshop'
  | 'prompts'
  | 'assets'
  | 'store'
  | 'profile'
  | 'models'
  | 'feedback'
  | 'readingResult'
  | 'listeningResult'
  | 'writingCorrection'
  | 'writingFullHub'
  | 'speakingSummary'
  | 'customCardsResult'
  | 'workshopPreview'
  | 'workshopEdit'
  | 'classroom';

export const links: Record<SitePage, string> = {
  dashboard: '/',
  hub: '/practice/ai',
  collection: '/practice/ai/bank',
  mock: '/practice/ai/mock',
  listening: '/practice/ai/listening',
  speaking: '/practice/ai/speaking',
  reading: '/practice/ai/reading',
  writing: '/practice/ai/writing',
  words: '/vocabulary',
  books: '/vocabulary/books',
  plans: '/vocabulary/plans',
  customCards: '/vocabulary/custom-cards',
  notes: '/notebook',
  tasks: '/tasks',
  insights: '/learning',
  prompts: '/prompts',
  workshop: '/creative-workshop',
  assets: '/assets',
  store: '/store',
  profile: '/profile',
  models: '/models',
  feedback: '/feedback',
  readingResult: '/reading/result',
  listeningResult: '/listening/result',
  writingCorrection: '/writing/correction',
  writingFullHub: '/writing/full',
  speakingSummary: '/speaking/summary',
  customCardsResult: '/vocabulary/custom-cards/result',
  workshopPreview: '/creative-workshop/pages/:id',
  workshopEdit: '/creative-workshop/edit/:id',
  classroom: '/classroom',
};

export const legacyRedirects = new Map([
  ['/vocabulary/flashcard', links.plans],
  ['/writing/chart', '/writing/task1'],
  ['/practice/ai/others', links.hub],
]);

export const EXTRA_SITE_ALIASES = [
  ...legacyRedirects.keys(),
  '/practice',
  '/reading/analysis',
  '/listening/analysis',
  '/speaking/analysis',
  '/writing/analysis',
  '/writing/result',
  '/mock/:id',
  '/mock/:id/doing',
  '/mock/:id/result',
  '/mock/:id/analysis',
  '/vocabulary/notebook',
  '/vocabulary/notebook/:id',
  '/vocabulary/books/:id',
  '/vocabulary/plans/:id',
  '/vocabulary/plans/:id/article-copy',
  '/vocabulary/plans/:id/story',
  '/vocabulary/practice',
  '/vocabulary/practice/:mode/doing',
  '/vocabulary/flashcard/doing',
  '/vocabulary/custom-cards/study',
  '/reading',
  '/listening',
  '/speaking',
  '/speaking/chat',
  '/writing',
  '/writing/task1',
  '/writing/task2',
  '/writing/task2/opinion',
  '/writing/task2/opinion-drill',
  '/writing/task2/opinion-drill/generating',
  '/writing/task2/opinion-drill/doing',
  '/writing/task2/doing',
  '/writing/chart/doing',
  '/writing/full/:id',
  '/writing/chat-config',
  '/writing/chat',
  '/writing/ai-teachers',
  '/writing/task1-ai-teacher',
  '/writing/task1-ai-teacher/lesson',
  '/writing/ai-teacher',
  '/writing/ai-teacher/lesson',
  '/writing/ai-teachers/records',
  '/markdown-notes',
  '/creative-workshop/favorites',
] as const;

const standalone = new Set([
  '/reading', '/reading/result', '/reading/analysis',
  '/listening', '/listening/result', '/listening/analysis',
  '/speaking/chat', '/speaking/summary', '/speaking/analysis',
  '/writing/chart/doing', '/writing/task2/doing', '/writing/chat',
  '/writing/task2/opinion-drill/doing', '/writing/analysis', '/writing/result',
  '/writing/ai-teacher/lesson', '/writing/task1-ai-teacher/lesson',
]);

export function isPracticePage(path: string, query: Record<string, string> = {}): boolean {
  if (/^\/vocabulary\/practice\/[^/]+\/doing$/.test(path)) return true;
  if (path === '/vocabulary/custom-cards/study' || path === '/vocabulary/custom-cards/result') return true;
  if (/^\/vocabulary\/plans\/[^/]+\/(article-copy|story)$/.test(path)) return true;
  if (path === '/vocabulary/flashcard/doing' && query.planId) return true;
  if (path === '/practice/ai/bank' && query.history !== undefined) return true;
  if (path === '/writing/correction') return true;
  if (path === '/practice/ai/bank' || path === '/writing/ai-teachers/records') return query.legacy !== undefined;
  return standalone.has(path) || path.startsWith('/mock/') || path.startsWith('/writing/full/');
}

export function sitePage(path: string, legacy?: string): SitePage {
  if (legacy) {
    const match = (['listening', 'speaking', 'reading', 'writing', 'words', 'notes', 'tasks'] as SitePage[])
      .find((key) => key === legacy);
    if (match) return match;
  }
  if (path === '/') return 'dashboard';
  if (path.startsWith('/mock/')) return 'mock';
  if (path === '/practice' || path === '/practice/ai') return 'hub';
  if (path === '/reading/result' || path === '/reading/analysis') return 'readingResult';
  if (path === '/listening/result' || path === '/listening/analysis') return 'listeningResult';
  if (path === '/writing/correction' || path === '/writing/analysis' || path === '/writing/result') return 'writingCorrection';
  if (path === '/writing/full' || path.startsWith('/writing/full/')) return 'writingFullHub';
  if (path === '/speaking/summary' || path === '/speaking/analysis') return 'speakingSummary';
  if (path === '/vocabulary/custom-cards/result') return 'customCardsResult';
  if (path.startsWith('/creative-workshop/pages/')) return 'workshopPreview';
  if (path.startsWith('/creative-workshop/edit/')) return 'workshopEdit';
  if (path === '/reading') return 'reading';
  if (path === '/listening') return 'listening';
  if (path.startsWith('/speaking')) return 'speaking';
  if (path.startsWith('/writing')) return 'writing';
  if (path.startsWith('/vocabulary/books')) return 'books';
  if (path.startsWith('/vocabulary/plans')) return 'plans';
  if (path.startsWith('/vocabulary/custom-cards')) return 'customCards';
  if (path.startsWith('/vocabulary/notebook')) return 'words';
  if (path === '/vocabulary' || path.startsWith('/vocabulary/practice') || path.startsWith('/vocabulary/flashcard')) return 'words';
  if (path.startsWith('/markdown-notes') || path === '/notebook') return 'notes';
  if (path.startsWith('/creative-workshop')) return 'workshop';
  if (path.startsWith('/prompts')) return 'prompts';
  if (path.startsWith('/assets')) return 'assets';
  if (path.startsWith('/store')) return 'store';
  if (path.startsWith('/profile')) return 'profile';
  if (path.startsWith('/models')) return 'models';
  if (path.startsWith('/feedback')) return 'feedback';
  if (path.startsWith('/classroom')) return 'classroom';

  return (Object.keys(links) as SitePage[]).find((key) => links[key] === path) ?? 'dashboard';
}
