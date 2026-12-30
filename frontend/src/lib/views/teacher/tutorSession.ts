import type { StudyResult } from './tutorWorkflowResult';
import { workspaceTurns } from './tutorTurns';
import { learningObservation } from './learnerPanel';
import * as View from '../../react/view';
import { onDestroy, onMount, tick, untrack } from '../../react/view';
import { authStore } from '../../auth';
import { setLanguageInURL } from '../../i18n/url';
import { localeStore, ensureCatalog, setLocale } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { examples, type Thread } from './study';
import { runTutorTurn, TutorFailure } from './harness';
import { studentData } from '../../site/student';

import { createTutorModels } from './tutorModels';
import { createTutorOutput } from './tutorOutput';
import { createTutorTools } from './tutorTools';
export function createTutorSession() {
  const key = untrack(
    () => 'aielts:study:1:' + (authStore.value.user ? 'account:' + authStore.value.user.id : 'guest'),
  );
  const data = studentData();
  const { study, ext: extSnapshot } = data;
  const showStatsCard = View.state(false);
  const showTodoPanel = View.state(false);
  const quickTodo = View.state('');

  function addQuickTodo() {
    const text = quickTodo.value.trim();
    if (!text) return;
    study.tasks.unshift({ text, done: false });
    quickTodo.value = '';
  }

  function renameThread(chat: Thread) {
    const next = prompt(t.value.rename, chat.title ?? chat.messages[0]?.content ?? '');
    if (!next?.trim() || !chat.messages[0]) return;
    chat.title = next.trim();
  }
  const storageError = View.computed(() => data.storageError);
  // Example text is context only when the learner explicitly opens an example.
  const sampleIndex = View.state<number>();
  const threadId = View.state('');
  const collapsed = View.state(false);
  const drawer = View.state(false);
  const search = View.state(false);
  const query = View.state('');
  const translated = View.state(false);
  const picker = View.state(false);
  const mode = View.state(false);
  const draft = View.state('');
  const attachment = View.state('');
  let attachmentRevision = 0;
  let mounted = true;
  const notice = View.state('');
  const turns = workspaceTurns(data);
  const { taskRevision } = turns;
  const visible = View.computed(() => turns.get(threadId.value));
  const pending = View.computed(() => visible.value?.pending.value ?? false);
  const steps = View.computed(() => visible.value?.steps.value ?? []);
  const promptTokens = View.computed(() => visible.value?.promptTokens.value ?? 0);
  let timer: ReturnType<typeof setTimeout>;
  const input = View.state<HTMLTextAreaElement>();
  const pickerFile = View.state<HTMLInputElement>();
  const searchBox = View.state<HTMLInputElement>();
  const samples = View.computed(() => examples(t.value));
  const thread = View.computed(() => study.threads.find((entry) => entry.id === threadId.value));

  // Do not unlock a newly queued task between the WebSocket reply and the first poll.
  const activeTaskThread = View.state<string | null | undefined>(undefined);
  const blocked = View.computed(() => {
    if (pending.value) return true;
    const chat = thread.value;
    if (!chat?.remoteId) return false;
    if (activeTaskThread.value === undefined) return Boolean(chat.messages.at(-1)?.taskId);
    return activeTaskThread.value === chat.remoteId;
  });

  const status = View.computed(() => {
    if (pending.value) return '';
    return (
      visible.value?.error.value ||
      (thread.value?.messages.at(-1)?.role === 'user' ? t.value.interrupted : '')
    );
  });
  const models = createTutorModels(turns.busy, extSnapshot, mode, input, notify);
  const { selection, selectedModel, canSend, refreshModelsIfNeeded } = models;
  const output = createTutorOutput(notify);
  const { live, nearBottom, scrollDown, showStream, clearStream } = output;
  const tools = createTutorTools(data, attachment, key, scrollDown);
  const panel = {
    get value() {
      return visible.value?.tools.panel.value ?? null;
    },
    set value(next) {
      const turn = visible.value;
      if (turn) turn.tools.panel.value = next;
    },
  };
  const pendingApproval = View.computed(() => visible.value?.tools.pendingApproval.value ?? null);
  function settleApproval(approved: boolean) {
    visible.value?.tools.settleApproval(approved);
  }
  View.watch(() => {
    const value = visible.value?.live.value;
    if (value) showStream(value);
    else clearStream();
  });
  View.watch(() => {
    if (!turns.busy.value) refreshModelsIfNeeded();
  });
  View.watch(() => {
    const step = steps.value.at(-1);
    if (step && pending.value && nearBottom()) void scrollDown();
  });
  const contextLimit = View.computed(() => selection.value?.tutorContextLimit ?? 256_000);
  const generationLimit = View.computed(() => selection.value?.maxGenerationTokens);
  const streamingUsage = View.computed(() => pending.value && promptTokens.value > 0);
  const usedTokens = View.computed(() =>
    streamingUsage.value
      ? promptTokens.value +
        Math.min(
          generationLimit.value ?? contextLimit.value,
          Math.ceil(new TextEncoder().encode(live.value).length / 3),
        )
      : (thread.value?.context?.totalTokens ?? 0),
  );
  const estimate = View.computed(() => streamingUsage.value || thread.value?.context?.estimated);
  const usageText = View.computed(
    () =>
      `${estimate.value ? t.value.estimated : ''}${formatTokens(usedTokens.value)} / ${formatTokens(contextLimit.value)}`,
  );
  const contextLabel = View.computed(
    () =>
      `${t.value.context} ${usageText.value} (${usedTokens.value.toLocaleString()} tokens) · ${generationLimit.value ? t.value.contextHint.replace('{limit}', formatTokens(generationLimit.value)) : ''}` +
      (thread.value?.context?.compacted ? ' · ' + t.value.compacted.replace('{n}', String(thread.value.context.compacted)) : ''),
  );

  function formatTokens(tokens: number) {
    if (tokens > 0 && tokens < 10) return '<0.01K';
    return Number((tokens / 1000).toFixed(2)) + 'K';
  }
  const sample = View.computed(() =>
    sampleIndex.value === undefined ? undefined : samples.value[sampleIndex.value],
  );
  const title = View.computed(
    () => thread.value?.title || thread.value?.messages[0]?.content || sample.value?.title || t.value.newChat,
  );
  const term = View.computed(() => query.value.trim().toLowerCase());
  const results = View.computed(() =>
    study.threads.filter(
      (chat) =>
        chat.title?.toLowerCase().includes(term.value) ||
        chat.messages.some((item) => item.content.toLowerCase().includes(term.value)),
    ),
  );
  const matches = View.computed(() =>
    samples.value
      .map((item, index) => ({ item, index }))
      .filter(({ item }) =>
        [item.title, item.question, item.answer, item.quote].join(' ').toLowerCase().includes(term.value),
      ),
  );

  function notify(text: string) {
    notice.value = text;
    clearTimeout(timer);
    timer = setTimeout(() => (notice.value = ''), 2100);
  }

  function halt() {
    turns.stop(threadId.value);
    output.stopSpeech();
  }

  // Keep the active conversation and unsent text in this tab only, scoped to the account.
  const viewKey = key + ':active-chat';

  onMount(() => {
    try {
      const raw = sessionStorage.getItem(viewKey);
      if (!raw) return;
      const saved = JSON.parse(raw);
      const previous = study.threads.find((item) => item.id === saved.id);
      if (saved.id && !previous) return;
      const index = Number.isInteger(saved.sample) && samples.value[saved.sample] ? saved.sample : undefined;
      select(index, previous);
      if (typeof saved.draft === 'string') draft.value = saved.draft;
      if (previous) void scrollDown();
    } catch {
      // Ephemeral storage can be disabled independently of the study history.
    }
  });

  function rememberChat() {
    try {
      sessionStorage.setItem(
        viewKey,
        JSON.stringify({ id: threadId.value, sample: sampleIndex.value, draft: draft.value }),
      );
    } catch {
      // Navigation remains available even when the browser blocks session storage.
    }
  }

  // Browser reloads do not necessarily unmount React before discarding the page.
  onMount(() => {
    window.addEventListener('pagehide', rememberChat);
    return () => window.removeEventListener('pagehide', rememberChat);
  });
  onDestroy(() => {
    mounted = false;
    clearStream();
    output.stopSpeech();
    clearTimeout(timer);
    rememberChat();
  });

  function select(index?: number, chat?: Thread) {
    attachmentRevision++;
    attachment.value = '';
    output.stopSpeech();
    clearStream();
    sampleIndex.value = index;
    threadId.value = chat?.id ?? '';
    drawer.value = picker.value = mode.value = translated.value = search.value = false;
    draft.value = query.value = '';
    output.scrollToStart();
    if (index === undefined && !chat) void tick().then(() => input.value?.focus());
  }

  async function changeLanguage() {
    const lang = localeStore.value.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!authStore.value.authenticated) setLanguageInURL(lang);
  }

  async function find() {
    search.value = !search.value;
    query.value = '';
    await tick();
    if (search.value) searchBox.value?.focus();
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer.value = !drawer.value;
    else collapsed.value = !collapsed.value;
  }

  function save(text: string) {
    if (!study.notes.includes(text)) study.notes.unshift(text);
    notify(t.value.saved);
  }

  function exportThread() {
    if (!thread.value) return;
    const blob = new Blob([JSON.stringify(thread.value, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tutor-thread-${thread.value.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function addWords() {
    if (!sample.value) return;
    for (const word of sample.value.words) {
      if (!study.words.some((item) => item.term.toLowerCase() === word.term)) study.words.push({ ...word });
    }
    notify(t.value.added);
  }

  async function attach() {
    if (blocked.value || !pickerFile.value) return;
    const file = pickerFile.value.files?.[0];
    pickerFile.value.value = '';
    if (!file) return;
    if (file.size > 512 * 1024 || !/\.(md|txt)$/i.test(file.name)) {
      notify(t.value.fileError);
      return;
    }
    try {
      const revision = ++attachmentRevision;
      const content = await file.text();
      if (blocked.value || revision !== attachmentRevision) return;
      attachment.value = content;
      draft.value += (draft.value ? '\n' : '') + content;
      input.value?.focus();
    } catch {
      notify(t.value.failed);
    }
  }

  async function send(retry = false) {
    if (blocked.value || !canSend.value || !selectedModel.value) return;
    if (retry && thread.value?.messages.at(-1)?.role !== 'user') return;
    const text = retry ? thread.value?.messages.at(-1)?.content : draft.value.trim();
    if (!text) return;
    let current = thread.value;
    if (!current) {
      threadId.value = crypto.randomUUID();
      study.threads.unshift({ id: threadId.value, messages: [], sample: sampleIndex.value });
      current = study.threads[0]!;
    }
    if (!retry) {
      current.messages.push({ role: 'user', content: text });
      draft.value = '';
    }
    const context =
      sample.value && !current.remoteId
        ? [sample.value.question, sample.value.quote, sample.value.intro, sample.value.answer, text].join(
            '\n',
          )
        : text;
    const id = current.id;
    const material = { value: attachment.value };
    const selected = () => mounted && threadId.value === id;
    const handlers = createTutorTools(data, material, key, async () => {
      if (selected()) await scrollDown();
    });
    const turn = turns.start(id, handlers);
    const active = turn.controller;
    const valid = () =>
      !active.signal.aborted && turns.get(id) === turn && study.threads.some((chat) => chat.id === id);
    let remoteId = current.remoteId;
    let taskId: string | undefined;
    let preface: string | undefined;
    const results: StudyResult[] = [];
    picker.value = mode.value = false;
    void scrollDown();
    try {
      data.save();
      if (!(await data.flush()) || !valid()) throw new Error('Study read');
      const reply = await runTutorTurn({
        onSync: async (database) => {
          if (!valid()) return false;
          const synced = database ? await data.load() : await data.flush();
          return synced && valid();
        },
        threadId: current.remoteId,
        modelId: selectedModel.value.id,
        modelRevision: selection.value?.modelRevision,
        onProgress: (next) => {
          if (valid()) turn.steps.value = next;
        },
        onRead: (request) => {
          if (!valid()) throw new Error('Interrupted');
          const fullPlan =
            /评价|分析|评估|全部|完整|详细|看完|所有|逐[个条一]|review|evaluat|analy[sz]|entire|detail|in full|all (words|entries)/i.test(
              text,
            );
          return learningObservation(
            request,
            study,
            extSnapshot,
            material.value,
            localeStore.value.startsWith('zh'),
            current.id,
            fullPlan,
          );
        },

        onPanel: (request) => {
          if (!valid()) return;
          if (request.operation === 'long_task') {
            taskId = request.text;
            if (typeof request.preface === 'string') preface = request.preface;
            return;
          }
          const outcome = handlers.showPanel(request);
          if (outcome) {
            results.push(outcome.ref);
            if ('extra' in outcome && outcome.extra) results.push(...outcome.extra);
          }
        },
        onPromptTokens: (tokens) => {
          if (valid()) turn.promptTokens.value = tokens;
        },
        onContext: (usage) => {
          if (!valid() || !current) return;
          current.context = usage;
          if (usage.truncated && selected()) notify(t.value.replyLimit);
        },
        text: context,
        signal: active.signal,
        onThread: (id) => {
          remoteId = id;
        },

        onApproved: (action, content) => (valid() ? handlers.applyApproved(action, content) : undefined),
        onApproval: (req) => (valid() ? handlers.requestApproval(req) : Promise.resolve(false)),
        onDelta: (value) => {
          if (valid()) turn.live.value = value;
        },
      });
      if (valid()) {
        current.remoteId = remoteId;
        if (preface) {
          current.messages.push({ role: 'assistant', content: preface, studyResults: results.splice(0) });
        }
        current.messages.push({
          role: 'assistant',
          content: reply,
          studyResults: results.length ? results : undefined,
          taskId,
          steps: turn.steps.value,
        });
        data.save();
        if (taskId) {
          activeTaskThread.value = remoteId;
          taskRevision.value++;
        }
        void data.flush();
        if (selected()) rememberChat();
      }
    } catch (error) {
      if (valid()) {
        if (error instanceof Error && error.message === 'Tutor busy') {
          if (!retry) current.messages.pop();
          if (selected()) {
            if (!retry) draft.value = text;
            notify(t.value.waitForReply);
          }
          taskRevision.value++;
          return;
        }
        if (error instanceof RangeError && selected()) {
          if (!retry) current.messages.pop();
          draft.value = text;
          notify(t.value.tooLong);
          return;
        }
        turn.error.value = active.signal.aborted
          ? t.value.interrupted
          : error instanceof Error && error.message === 'Tutor version'
            ? t.value.refreshTutor
            : error instanceof Error && error.message === 'Study read'
              ? t.value.readFailed
              : error instanceof TutorFailure
                ? error.message
                : error instanceof Error && error.message === 'Tutor budget'
                  ? t.value.requestDenied
                  : t.value.unavailable;

        if (mounted) void models.loadModels();
      }
    } finally {
      if (turns.get(id) === turn) {
        const follow = selected() && nearBottom();
        turn.live.value = '';
        handlers.settleApproval(false);
        turn.pending.value = false;
        material.value = '';
        if (!turn.error.value && !handlers.panel.value && !active.signal.aborted) turns.forget(id);
        if (follow) void scrollDown();
      }
    }
  }

  return {
    taskRevision,
    syncExams: data.load,
    activeTaskThread,
    blocked,
    ...output,
    ...models,
    ...tools,
    turns,
    panel,
    pendingApproval,
    settleApproval,
    study,
    extSnapshot,
    showStatsCard,
    showTodoPanel,
    quickTodo,
    addQuickTodo,
    renameThread,
    storageError,
    sampleIndex,
    threadId,
    collapsed,
    drawer,
    search,
    query,
    translated,
    picker,
    mode,
    draft,
    status,
    notice,
    pending,
    steps,
    input,
    pickerFile,
    searchBox,
    thread,
    contextLimit,
    usedTokens,
    usageText,
    contextLabel,
    sample,
    title,
    results,
    matches,
    halt,
    select,
    changeLanguage,
    find,
    toggleMenu,
    save,
    exportThread,
    addWords,
    attach,
    send,
  };
}
export type TutorSession = ReturnType<typeof createTutorSession>;
