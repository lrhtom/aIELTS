import { sessionFetch } from '../api/session-fetch';
// Centralized frontend-to-backend contract definitions for upcoming Go/Gin/GORM APIs.
// All endpoints are same-origin; provider credentials never leave the server.

export const API_ENDPOINTS = {
  agentWs: '/api/v1/agent/ws',
  workflowGenerate: '/api/v1/workflows/generate',
  workflowAssess: '/api/v1/workflows/assess',
  goals: '/api/v1/profile/goals',
  checkin: '/api/v1/checkin',
  checkinMakeup: '/api/v1/checkin/makeup',
  assets: '/api/v1/assets/transactions',
  storeProducts: '/api/v1/store/products',
  storeCheckout: '/api/v1/store/checkout',
  vocabBooks: '/api/v1/vocab/books',
  vocabPlans: '/api/v1/vocab/plans',
  notebooks: '/api/v1/vocab/notebooks',
  customDecks: '/api/v1/vocab/custom-decks',
  readingSessions: '/api/v1/practice/reading',
  listeningSessions: '/api/v1/practice/listening',
  writingDrafts: '/api/v1/practice/writing',
  speakingSessions: '/api/v1/practice/speaking',
  mockExams: '/api/v1/mock',
  questionBank: '/api/v1/bank',
  prompts: '/api/v1/prompts',
  workshop: '/api/v1/workshop',
  markdownNotes: '/api/v1/notes',
  models: '/api/v1/models',
  feedback: '/api/v1/feedback',
  surveys: '/api/v1/surveys',
  // Separate portal namespaces aligned with server-side RBAC.
  studentClasses: '/api/v1/student/classes',
  teacherClasses: '/api/v1/teacher/classes',
  teacherResources: '/api/v1/teacher/resources',
  teacherAssignments: '/api/v1/teacher/assignments',
  teacherGrading: '/api/v1/teacher/grading',
  adminUsers: '/api/v1/admin/users',
  adminBannedIps: '/api/v1/admin/banned-ips',
  adminFeedback: '/api/v1/admin/feedback',
  adminUsage: '/api/v1/admin/analytics/overview',
  adminHealth: '/api/v1/admin/service-health',
} as const;

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; status: number; code: string; message: string };

export async function requestJson<T>(
  url: string,
  options: {
    method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
    body?: unknown;
    csrfToken?: string | null;
    signal?: AbortSignal;
  } = {},
): Promise<ApiResult<T>> {
  const headers = new Headers();
  if (options.body !== undefined) headers.set('Content-Type', 'application/json');
  if (options.csrfToken) headers.set('X-CSRF-Token', options.csrfToken);

  try {
    const response = await sessionFetch(url, {
      method: options.method ?? 'GET',
      headers,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      credentials: 'same-origin',
      mode: 'same-origin',
      redirect: 'error',
      signal: options.signal,
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        code: `http_${response.status}`,
        message: `Request failed with status ${response.status}`,
      };
    }
    const data = (await response.json()) as T;
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      code: options.signal?.aborted ? 'aborted' : 'network_error',
      message: err instanceof Error ? err.message : 'Network unavailable',
    };
  }
}

export function buildClozeSentence(word: string, sentence: string): { masked: string; hasBlank: boolean } {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`\\b${escaped}\\b`, 'i');
  if (!sentence || !pattern.test(sentence)) {
    return { masked: `_____ (${word.length} letters)`, hasBlank: false };
  }
  return { masked: sentence.replace(pattern, '_____'), hasBlank: true };
}
