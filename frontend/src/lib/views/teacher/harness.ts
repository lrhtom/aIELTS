import { apiClient } from '../../api';
import { authStore, recheckSession } from '../../auth';
import { get } from '../../react/store';
import type { TutorContext } from './study';

// Codex App Server v2 protocol adapter, restricted to a same-origin tutoring gateway.
// Supports Thread, Turn, Item, Tool Registry telemetry, Approval requests, Interrupt,
// Resume, Retry and Error Recovery. Shell execution and arbitrary file mutations are refused.

export type ToolStatus = 'started' | 'completed' | 'failed';

export type PrivateWallet =
  | { kind: 'balance'; balance: number }
  | { kind: 'transactions'; transactions: { createdAt: number; delta: number; kind: 'checkin' | 'store' | 'makeup' | 'other' }[] };

function walletCard(raw: unknown): PrivateWallet {
  const value = raw as Partial<Extract<PrivateWallet, { kind: 'balance' }>> | Partial<Extract<PrivateWallet, { kind: 'transactions' }>>;
  if (value.kind === 'balance' && Number.isSafeInteger(value.balance)) return { kind: 'balance', balance: value.balance! };
  if (value.kind !== 'transactions') throw new Error('Unknown private result');
  const rows = value.transactions ?? [];
  if (!Array.isArray(rows) || rows.length > 20) throw new Error('Invalid ledger size');
  return { kind: 'transactions', transactions: rows.map(({ createdAt, delta, kind }) => {
    if (!Number.isSafeInteger(createdAt) || !Number.isSafeInteger(delta) || !['checkin','makeup','store','other'].includes(kind)) throw new Error('Invalid ledger entry');
    return { createdAt, delta, kind };
  }) };
}

export interface TutorToolItem {
  id: string;
  tool: string;
  status: ToolStatus;
  summary?: string;
}

export interface TutorApprovalRequest {
  id: string | number;
  action: string;
  summary: string;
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
  onContext: (usage: TutorContext) => void;
  onWallet: (card: PrivateWallet) => void;
  onPromptTokens: (tokens: number) => void;
  text: string;
  signal: AbortSignal;
  onThread: (id: string) => void;
  onDelta: (text: string) => void;
  onTool: (name: string) => void;
  onToolItem?: (item: TutorToolItem) => void;
  onTurnStatus?: (status: TutorTurnStatus, turnId?: string) => void;
  onApproval?: (request: TutorApprovalRequest) => Promise<boolean>;
  onAction?: (action: TutorActionButton) => void;
  onApproved?: (action: string, text: string) => void;
};

// Only education-scoped actions are allowed to be surfaced for explicit user confirmation.
const ALLOWED_APPROVAL_ACTIONS = new Set([
  'study.save_note',
  'study.create_todo',
]);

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
    const url = new URL('/api/v1/agent/ws', location.origin);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(url);
    const parts = new Map<string, string>();
    const complete = new Set<string>();
    let threadId = options.threadId;
    let turnId: string | undefined;
    let ended = false;
    let stopping = false;
    let approvedWrite: { action: string; text: string } | undefined;
    let expected = 1;
    let timer = setTimeout(stop, 60_000);

    options.onTurnStatus?.('starting');

    function finish(answer?: string, failure?: Error) {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      options.signal.removeEventListener('abort', stop);
      socket.close();
      if (answer?.trim() && !stopping && get(authStore).user?.id === owner) {
        if (approvedWrite) options.onApproved?.(approvedWrite.action, approvedWrite.text);
        options.onTurnStatus?.('completed', turnId);
        resolve(answer);
      } else {
        options.onTurnStatus?.(stopping ? 'interrupted' : 'failed', turnId);
        reject(failure ?? new Error(stopping ? 'Interrupted' : 'Agent unavailable'));
      }
    }

    function fail() { finish(); }

    function stop() {
      stopping = true;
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
    socket.onopen = () => request(1, 'initialize', {
      csrfToken: apiClient.getCsrfToken(),
      clientInfo: { name: 'aielts', title: 'aIELTS', version: '1.0.0' },
    });

    socket.onmessage = ({ data }) => {
      if (ended) return;
      if (get(authStore).user?.id !== owner) return fail();
      try {
        const { method, id, result, params, error } = JSON.parse(data);

        // Server-to-client request: refuse command execution or host mutations,
        // and gate allowed education write actions behind explicit user confirmation.
        if (method && id != null) {
          if (method === 'item/approval/request' && options.onApproval) {
            if (approvalSeen || !turnId || stopping || params?.threadId !== threadId || params.turnId !== turnId ||
                typeof params.approvalId !== 'string' || !params.approvalId) return fail();
            approvalSeen = true;
            const proof = { threadId, turnId, approvalId: params.approvalId };
            const action = typeof params?.action === 'string' ? params.action : '';
            if (!ALLOWED_APPROVAL_ACTIONS.has(action)) {
              socket.send(JSON.stringify({ id, error: { code: -32601, message: 'Forbidden action' } }));
              return;
            }
            const summary = typeof params?.summary === 'string' ? params.summary : action;
            const payload = params?.params && typeof params.params === 'object' ? params.params : {};
            if (Object.keys(payload).length !== 1 || payload.text !== summary || !summary.trim() ||
                new TextEncoder().encode(summary).length > 2048) return fail();
            options.onTurnStatus?.('awaiting_approval', turnId);
            clearTimeout(timer);
            timer = setTimeout(stop, 180_000);
            void options.onApproval({ id, action, summary, params: payload })
              .then((approved) => {
                if (ended || socket.readyState !== WebSocket.OPEN) return;
                clearTimeout(timer);
                timer = setTimeout(stop, 60_000);
                if (approved && typeof payload.text === 'string' && payload.text === summary && summary.trim() && summary.length <= 2048) {
                  approvedWrite = { action, text: summary };
                }
                options.onTurnStatus?.('streaming', turnId);
                socket.send(JSON.stringify({ id, result: { ...proof, approved } }));
              })
              .catch(() => {
                if (ended || socket.readyState !== WebSocket.OPEN) return;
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
          if (error?.code === -32003) return finish(undefined, new Error('Tutor budget'));
          if (error) return fail();
          if (id === 1) {
            socket.send(JSON.stringify({ method: 'initialized', params: {} }));
            const policy = { sandbox: 'read-only', approvalPolicy: 'on-request' };
            if (threadId) request(2, 'thread/resume', { threadId, ...policy });
            else request(2, 'thread/start', policy);
          } else if (id === 2) {
            if (!result?.thread?.id || (threadId && result.thread.id !== threadId)) return fail();
            threadId = String(result.thread.id);
            options.onThread(threadId);
            request(3, 'turn/start', { threadId, requestId, modelId: options.modelId, input: [{ type: 'text', text: options.text, text_elements: [] }] });
          } else if (id === 3) {
            if (!result?.turn?.id || (turnId && turnId !== result.turn.id)) return fail();
            turnId = result.turn.id;
            clearTimeout(timer);
            timer = setTimeout(stop, 185_000);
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
        if (method === 'turn/completed') {
          if (params.turn?.status !== 'completed') return fail();
          if (!stopping && params.privateWallet) options.onWallet(walletCard(params.privateWallet));
          const usage = params.context;
          if (!stopping && Number.isSafeInteger(usage?.limit) && usage.limit > 0 &&
              Number.isSafeInteger(usage.messages) && usage.messages >= 0 &&
              Number.isSafeInteger(usage.totalTokens) && usage.totalTokens >= 0) {
            options.onContext(usage);
          }
          return finish([...parts.values()].join('\n\n'));
        }
        if (stopping) return;

        const item = params.item;
        if (method === 'item/agentMessage/delta' && !complete.has(params.itemId)) {
          parts.set(params.itemId, (parts.get(params.itemId) ?? '') + requiredString(params.delta));
        } else if (method === 'item/completed' && item?.type === 'agentMessage') {
          parts.set(item.id, requiredString(item.text));
          complete.add(item.id);
        } else if (item?.type === 'mcpToolCall') {
          const toolName = requiredString(item.tool);
          const itemId = typeof item.id === 'string' ? item.id : toolName;
          const status: ToolStatus = method === 'item/started'
            ? 'started'
            : item.error
              ? 'failed'
              : 'completed';
          options.onTool(status === 'started' ? toolName : '');
          options.onToolItem?.({
            id: itemId,
            tool: toolName,
            status,
            summary: typeof item.summary === 'string' ? item.summary : undefined,
          });
          return;
        } else if (method === 'item/action' && approvedWrite && item?.label === approvedWrite.text &&
                   item.href === (approvedWrite.action === 'study.save_note' ? '/notebook' : '/tasks')) {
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
