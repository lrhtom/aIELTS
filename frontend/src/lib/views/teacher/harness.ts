import { createProgress, type Step } from '../../site/tutorProgress';
import type { PanelRequest } from './learnerPanel';
import { destinations, draftLimit, parseStudyEdits, type StudyEdit } from './studyTools';
import { apiClient } from '../../api';
import { authStore, recheckSession } from '../../auth';
import { get } from '../../react/store';
import type { TutorContext } from './study';

// Accept only public activity categories scoped to this thread and turn.
const phases = ['reading', 'editing', 'planning', 'searching', 'generating', 'assessing',
  'visualizing', 'preparing', 'retrying', 'checking', 'organizing'] as const;
export type TutorActivity = typeof phases[number] | 'analyzing';

export class TutorFailure extends Error {}

export const localReads = new Set([
  'get_user_profile', 'get_study_overview', 'get_score_history', 'get_practice_history',
  'get_practice_detail', 'get_mistakes', 'get_study_plan', 'get_todos', 'get_vocabulary', 'get_notes',
  'search_questions', 'get_writing_detail', 'get_speaking_detail',
  'search_memory', 'search_conversations', 'read_attachment',
]);

export interface TutorApprovalRequest {
  id: string | number;
  action: string;
  summary: string;
  afterRead: boolean;
  edits?: StudyEdit[];
  params: Record<string, unknown>;
}

export interface TutorActionButton {
  label: string;
  href: string;
}

export type TutorTurnStatus = 'starting' | 'streaming' | 'awaiting_approval' | 'completed' | 'interrupted' | 'failed';

type TurnOptions = {
  threadId?: string;
  modelId: string;
  modelRevision?:number;
  onContext: (usage: TutorContext) => void;
  onPanel?: (panel: PanelRequest) => void;
  onRead: (request: PanelRequest) => { rows: string[]; truncated: boolean };
  onPromptTokens: (tokens: number) => void;
  text: string;
  signal: AbortSignal;
  onThread: (id: string) => void;
  onDelta: (text: string) => void;
  onProgress?: (steps: Step[]) => void;
  onActivity?: (phase: TutorActivity | null) => void;
  onTurnStatus?: (status: TutorTurnStatus, turnId?: string) => void;
  onApproval?: (request: TutorApprovalRequest) => Promise<boolean>;
  onAction?: (action: TutorActionButton) => void;
  onApproved?: (action: string, text: string) => { applied: boolean; answer?: string } | undefined;
};

// Only education-scoped actions are allowed to be surfaced for explicit user confirmation.
const ALLOWED_APPROVAL_ACTIONS = new Set(destinations.keys());

export function isAllowedNavigationHref(href: unknown): href is string {
  if (typeof href !== 'string' || !href.startsWith('/')) return false;
  if (href.startsWith('//') || href.includes('..') || /[\\\s]/.test(href)) return false;
  return true;
}

export function runTutorTurn(options: TurnOptions): Promise<string> {
  return new Promise((resolve, reject) => {
    options.signal.throwIfAborted();
    const owner = get(authStore).user?.id;
    if (!owner) throw new Error('Missing signed-in user');
    const requestId = crypto.randomUUID();
    let approvalSeen = false;
    const reads = new Set<string>();
    const url = new URL('/api/v1/agent/ws', location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    const parts = new Map<string, string>();
    const complete = new Set<string>();
    let threadId = options.threadId;
    let turnId: string | undefined;
    let ended = false;
    let stopping = false;
    let panel: PanelRequest | undefined;
    let approvedWrite: { action: string; text: string } | undefined;
    let expected = 1;
    let timer = setTimeout(stop, 155_000);
    let analysisTimer: ReturnType<typeof setTimeout> | undefined;
    function activity(phase: TutorActivity | null) {
      clearTimeout(analysisTimer);
      options.onActivity?.(phase);
    }

    const progress = createProgress(options.onProgress);
    progress.begin('connecting');
    options.onTurnStatus?.('starting');

    function finish(answer?: string, failure?: Error) {
      if (ended) return;
      ended = true;
      activity(null);
      clearTimeout(timer);
      options.signal.removeEventListener('abort', stop);
      socket.close();
      if (answer?.trim() && !stopping && get(authStore).user?.id === owner) {
        try {
          if (panel?.approved && !panel.result) {
            // Only commit the exact preview confirmed in this turn.
            if (!approvedWrite || approvedWrite.action !== 'study.' + panel.operation ||
                approvedWrite.text !== panel.text) throw new Error('Approval mismatch');
            const edit = options.onApproved?.(approvedWrite.action, approvedWrite.text);
            if (!edit) throw new Error('Missing study handler');
            const batch = approvedWrite.action === 'study.batch' ? parseStudyEdits(approvedWrite.text) : null;
            if (batch) progress.batch(batch, edit.applied);
            else progress.end(edit.applied ? 'done' : 'failed');
            answer = edit.answer ?? answer;
          } else if (panel?.approved && panel.result) {
            if (!approvedWrite || approvedWrite.action !== 'study.' + panel.operation) throw new Error('Missing approval');
            options.onPanel?.({ ...panel, text: approvedWrite.text });
          } else if (panel) {
            options.onPanel?.(panel);
          }
          progress.end('done');
          options.onTurnStatus?.('completed', turnId);
          resolve(answer);
        } catch (error) {
          progress.end('failed');
          options.onTurnStatus?.('failed', turnId);
          reject(error);
        }
      } else {
        progress.end(stopping ? 'cancelled' : 'failed');
        options.onTurnStatus?.(stopping ? 'interrupted' : 'failed', turnId);
        reject(failure ?? new Error(stopping ? 'Interrupted' : 'Agent unavailable'));
      }
    }

    function fail() {
      finish();
    }

    function stop() {
      stopping = true;
      activity(null);
      if (!turnId || socket.readyState !== WebSocket.OPEN) return fail();
      request(4, 'turn/interrupt', { threadId, turnId });
      clearTimeout(timer);
      timer = setTimeout(fail, 3_000);
    }

    function request(id: number, method: string, params: object) {
      expected = id;
      socket.send(JSON.stringify({ id, method, params }));
    }

    options.signal.addEventListener('abort', stop, { once: true });
    socket.onclose = socket.onerror = () => {
      if (!ended) void recheckSession();
      fail();
    };
    socket.onopen = () =>
      request(1, 'initialize', {
        csrfToken: apiClient.getCsrfToken(),
        clientInfo: { name: 'aielts', title: 'aIELTS', version: '3.0.0' },
      });

    socket.onmessage = ({ data }) => {
      if (ended) return;
      if (get(authStore).user?.id !== owner) return fail();
      try {
        const { method, id, result, params, error } = JSON.parse(data);

        // Server-to-client request: refuse command execution or host mutations,
        // and gate allowed education write actions behind explicit user confirmation.
        if (method && id != null) {
          if (method === 'item/read/request') {
            if (
              id !== 11 || !turnId || stopping || approvalSeen || options.signal.aborted ||
              params?.threadId !== threadId || params.turnId !== turnId ||
              typeof params.readId !== 'string' || !params.readId ||
              reads.has(params.readId) || reads.size >= 10 ||
              !localReads.has(params.operation) || typeof params.text !== 'string' || params.text.length > 256
            ) return fail();
            reads.add(params.readId);
            let data;
            try {
              data = options.onRead({ operation: params.operation, text: params.text });
            } catch {
              return finish(undefined, new Error('Study read'));
            }
            socket.send(JSON.stringify({ id, result: { threadId, turnId, readId: params.readId, data } }));
            return;
          }
          if (method === 'item/approval/request' && options.onApproval) {
            if (
              approvalSeen ||
              !turnId ||
              stopping ||
              params?.threadId !== threadId ||
              params.turnId !== turnId ||
              typeof params.approvalId !== 'string' ||
              !params.approvalId
            )
              return fail();
            approvalSeen = true;
            const proof = { threadId, turnId, approvalId: params.approvalId };
            const action = typeof params?.action === 'string' ? params.action : '';
            if (!ALLOWED_APPROVAL_ACTIONS.has(action)) {
              socket.send(JSON.stringify({ id, error: { code: -32601, message: 'Forbidden action' } }));
              return;
            }
            const summary = typeof params?.summary === 'string' ? params.summary : action;
            const payload = params?.params && typeof params.params === 'object' ? params.params : {};
            if (
              Object.keys(payload).length !== 1 ||
              payload.text !== summary ||
              !summary.trim() ||
              new TextEncoder().encode(summary).length > draftLimit(action)
            ) return fail();
            const edits = action === 'study.batch' ? parseStudyEdits(summary) : undefined;
            if (edits === null) return fail();
            activity(null);
            progress.begin('confirming');
            options.onTurnStatus?.('awaiting_approval', turnId);
            clearTimeout(timer);
            timer = setTimeout(stop, 180_000);
            void options
              .onApproval({ id, action, summary, edits, afterRead: params.afterRead === true, params: payload })
              .then((approved) => {
                if (ended || socket.readyState !== WebSocket.OPEN) return;
                clearTimeout(timer);
                timer = setTimeout(stop, 155_000);
                if (
                  approved &&
                  typeof payload.text === 'string' &&
                  payload.text === summary &&
                  summary.trim() &&
                  summary.length <= draftLimit(action)
                ) {
                  approvedWrite = { action, text: summary };
                }
                progress.end(approved ? 'done' : 'cancelled');
                options.onTurnStatus?.('streaming', turnId);
                socket.send(JSON.stringify({ id, result: { ...proof, approved } }));
              })
              .catch(() => {
                if (ended || socket.readyState !== WebSocket.OPEN) return;
                progress.end('failed');
                socket.send(JSON.stringify({ id, result: { ...proof, approved: false } }));
              });
            return;
          }
          socket.send(JSON.stringify({ id, error: { code: -32601, message: 'Unsupported request' } }));
          return;
        }

        if (id != null) {
          if (id !== expected) return;
          if (error?.code === -32002) {
            return finish(undefined, new RangeError('Tutor input too long'));
          }
          if (error?.code === -32005) return finish(undefined, new Error('Tutor busy'));
          if (error?.code === -32003) return finish(undefined, new Error('Tutor budget'));
          if (error?.code === -32004 && typeof error.message === 'string' && error.message.length <= 200)
            return finish(undefined, new TutorFailure(error.message));
          if (error) return fail();
          if (id === 1) {
            if (result?.version !== '3') return finish(undefined, new Error('Tutor version'));
            socket.send(JSON.stringify({ method: 'initialized', params: {} }));
            const policy = { sandbox: 'read-only', approvalPolicy: 'on-request' };
            if (threadId) request(2, 'thread/resume', { threadId, ...policy });
            else request(2, 'thread/start', policy);
          } else if (id === 2) {
            if (!result?.thread?.id || (threadId && result.thread.id !== threadId)) return fail();
            threadId = String(result.thread.id);
            options.onThread(threadId);
            request(3, 'turn/start', {
              threadId,
              requestId,
              modelId: options.modelId,
 modelRevision:options.modelRevision,
              input: [{ type: 'text', text: options.text, text_elements: [] }],
            });
          } else if (id === 3) {
            if (!result?.turn?.id || (turnId && turnId !== result.turn.id)) return fail();
            turnId = result.turn.id;
            clearTimeout(timer);
            timer = setTimeout(stop, 185_000);
            progress.begin('thinking');
            if (Number.isSafeInteger(result.turn.promptTokens)) options.onPromptTokens(result.turn.promptTokens);
            options.onTurnStatus?.('streaming', turnId);
          }
          return;
        }

        if (!threadId || params?.threadId !== threadId) return;
        if (method === 'turn/started' && expected === 3 && !turnId) {
          turnId = params.turn?.id;
          options.onTurnStatus?.('streaming', turnId);
        }
        if (!turnId || (params.turnId ?? params.turn?.id) !== turnId) return;
        // Long responses can stream for many minutes. Limit idle time, not the
        // total duration of a turn that is still delivering verified events.
        if (method === 'item/agentMessage/delta' || method === 'item/agentMessage/reset' || method === 'item/activity') {
          clearTimeout(timer);
          timer = setTimeout(stop, 185_000);
        }
        if (method === 'turn/completed') {
          if (params.turn?.status !== 'completed') return fail();
          if (!stopping && params.panel) {
            if (typeof params.panel.operation !== 'string' || localReads.has(params.panel.operation)) return fail();
            if (params.panel.approved && (!approvedWrite || approvedWrite.action !== 'study.' + params.panel.operation))
              return fail();
            panel = params.panel;
          }
          const usage = params.context;
          if (
            !stopping &&
            Number.isSafeInteger(usage?.limit) &&
            usage.limit > 0 &&
            Number.isSafeInteger(usage.messages) &&
            usage.messages >= 0 &&
            Number.isSafeInteger(usage.totalTokens) &&
            usage.totalTokens >= 0
          ) {
            options.onContext(usage);
          }
          return finish([...parts.values()].join('\n\n'));
        }
        if (stopping) return;

        if (method === 'item/activity') {
          if (params.phase === 'failed') progress.end('failed');
          else if (phases.includes(params.phase)) {
            progress.begin(params.phase, params.subject, params.retry);
            activity(params.phase);
          }
          return;
        }
        if (method === 'item/agentMessage/reset') {
          progress.begin('analyzing');
          // Keep quick reads visible until the next phase or text arrives.
          clearTimeout(analysisTimer);
          analysisTimer = setTimeout(() => activity('analyzing'), 750);
          parts.clear();
          complete.clear();
          options.onDelta('');
          if (Number.isSafeInteger(params.promptTokens)) options.onPromptTokens(params.promptTokens);
          return;
        }
        const item = params.item;
        if (method === 'item/agentMessage/delta' && !complete.has(params.itemId)) {
          if (!parts.has(params.itemId)) {
            progress.begin('responding');
            activity(null);
          }
          parts.set(params.itemId, (parts.get(params.itemId) ?? '') + requiredString(params.delta));
        } else if (method === 'item/completed' && item?.type === 'agentMessage') {
          parts.set(item.id, requiredString(item.text));
          complete.add(item.id);
        } else if (
          method === 'item/action' &&
          approvedWrite &&
          item?.label === approvedWrite.text &&
          item.href === destinations.get(approvedWrite.action)
        ) {
          options.onAction?.({ label: String(item.label), href: item.href });
          return;
        } else {
          return;
        }
        options.onDelta([...parts.values()].join('\n\n'));
      } catch {
        fail();
      }
    };
  });
}

function requiredString(value: unknown) {
  if (typeof value !== 'string') throw new Error('Invalid message');
  return value;
}
