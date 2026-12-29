import { learningObservation } from './learnerPanel';
import * as View from '../../react/view';
import { onDestroy, onMount, tick, untrack } from '../../react/view';
import { authStore } from '../../auth';
import { setLanguageInURL } from '../../i18n/url';
import { localeStore, ensureCatalog, setLocale } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { examples, type Thread } from './study';
import { runTutorTurn, type TutorActivity, TutorFailure } from './harness';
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
  const sampleIndex = View.state<number | undefined>(0);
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
  const status = View.state('');
  const notice = View.state('');
  const pending = View.state(false);
  const taskRevision = View.state(0);
  const activity = View.state<TutorActivity | null>(null);
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const input = View.state<HTMLTextAreaElement>();
  const pickerFile = View.state<HTMLInputElement>();
  const searchBox = View.state<HTMLInputElement>();
  const samples = View.computed(() => examples(t.value));
  const thread = View.computed(() => study.threads.find((entry) => entry.id === threadId.value));

  const models = createTutorModels(pending, extSnapshot, mode, input, notify);
  const { selection, selectedModel, canSend, refreshModelsIfNeeded } = models;
  const output = createTutorOutput(notify);
  const { live, nearBottom, scrollDown, showStream, clearStream } = output;
  const tools = createTutorTools(data, attachment, key, scrollDown);
  const { panel, settleApproval } = tools;
  const promptTokens = View.state(0);
  const contextLimit = View.computed(() => selection.value?.tutorContextLimit ?? 100_000);
  const streamingUsage = View.computed(() => pending.value && promptTokens.value > 0);
  const usedTokens = View.computed(() =>
    streamingUsage.value
      ? promptTokens.value + Math.min(10_000, Math.ceil(new TextEncoder().encode(live.value).length / 3))
      : (thread.value?.context?.totalTokens ?? 0),
  );
  const estimate = View.computed(() => streamingUsage.value || thread.value?.context?.estimated);
  const usageText = View.computed(
    () =>
      `${estimate.value ? t.value.estimated : ''}${formatTokens(usedTokens.value)} / ${formatTokens(contextLimit.value)}`,
  );
  const contextLabel = View.computed(
    () =>
      `${t.value.context} ${usageText.value} (${usedTokens.value.toLocaleString()} tokens) · ${t.value.contextHint}`,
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
    settleApproval(false);
    activity.value = null;
    controller?.abort();
    controller = undefined;
    pending.value = false;
    refreshModelsIfNeeded();
    clearStream();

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
    halt();
    clearTimeout(timer);
    rememberChat();
  });

  function select(index?: number, chat?: Thread) {
    attachmentRevision++;
    attachment.value = '';
    halt();
    panel.value = null;
    sampleIndex.value = index;
    threadId.value = chat?.id ?? '';
    status.value = chat?.messages.at(-1)?.role === 'user' ? t.value.interrupted : '';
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
    if (!pickerFile.value) return;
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
      if (revision !== attachmentRevision) return;
      attachment.value = content;
      draft.value += (draft.value ? '\n' : '') + content;
      input.value?.focus();
    } catch {
      notify(t.value.failed);
    }
  }

  async function send(retry = false) {
    if (pending.value || !canSend.value || !selectedModel.value) return;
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
    const active = new AbortController();
    let remoteId = current.remoteId;
    let taskId: string | undefined;
    controller = active;
    status.value = live.value = '';
    panel.value = null;
    promptTokens.value = 0;
    picker.value = mode.value = false;
    pending.value = true;
    void scrollDown();
    try {
      const reply = await runTutorTurn({
        threadId: current.remoteId,
        modelId: selectedModel.value.id,
        modelRevision: selection.value?.modelRevision,
        onActivity: (phase) => {
          if (controller !== active || active.signal.aborted) return;
          activity.value = phase;
          if (phase && nearBottom()) void scrollDown();
        },
        onRead: (request) => {
          if (active.signal.aborted || current?.id !== threadId.value) throw new Error('Interrupted');
          const fullPlan =
            /评价|分析|评估|全部|完整|详细|看完|所有|逐[个条一]|review|evaluat|analy[sz]|entire|detail|in full|all (words|entries)/i.test(
              text,
            );
          return learningObservation(
            request,
            study,
            extSnapshot,
            attachment.value,
            localeStore.value.startsWith('zh'),
            current.id,
            fullPlan,
          );
        },

        onPanel: (request) => {
          if (active.signal.aborted) return;
          if (request.operation === 'long_task') {
            taskId = request.text;
            return;
          }
          tools.showPanel(request);
        },
        onPromptTokens: (tokens) => {
          if (!active.signal.aborted) promptTokens.value = tokens;
        },
        onContext: (usage) => {
          if (active.signal.aborted || !current) return;
          current.context = usage;
          if (usage.truncated) notify(t.value.replyLimit);
        },
        text: context,
        signal: active.signal,
        onThread: (id) => {
          remoteId = id;
        },

        onApproved: (action, content) =>
          active.signal.aborted ? undefined : tools.applyApproved(action, content),
        onApproval: (req) => (active.signal.aborted ? Promise.resolve(false) : tools.requestApproval(req)),
        onDelta: (value) => {
          if (!active.signal.aborted) showStream(value);
        },
      });
      if (!active.signal.aborted) {
        current.remoteId = remoteId;
        current.messages.push({
          role: 'assistant',
          content: reply,
          taskId,
        });
        data.save();
        if (taskId) {
          taskRevision.value++;
          void data.flush();
        }
        rememberChat();
      }
    } catch (error) {
      if (controller === active) {
        if (error instanceof RangeError) {
          if (!retry) current.messages.pop();
          draft.value = text;
          notify(t.value.tooLong);
          return;
        }
        status.value = active.signal.aborted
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

        void models.loadModels();
      }
    } finally {
      if (controller === active) {
        const follow = nearBottom();
        activity.value = null;
        pending.value = false;
        refreshModelsIfNeeded();
        clearStream();

        settleApproval(false);
        controller = undefined;
        if (follow) void scrollDown();
      }
    }
  }

  return {
    taskRevision,
    ...output,
    ...models,
    ...tools,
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
    activity,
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
