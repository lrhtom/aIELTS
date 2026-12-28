import * as View from '../react/view';
import { onDestroy, onMount, tick, untrack } from '../react/view';
import {
  ArrowUp,
  Bookmark,
  BookmarkCheck,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Languages,
  MessageSquare,
  PanelLeft,
  Plus,
  Search,
  ShieldCheck,
  Square,
  SquarePen,
  Trash2,
  Volume2,
  X,
  ArrowUpRight,
  BookMarked,
  SpellCheck,
  Sparkles,
} from 'lucide-react';
import { authStore } from '../auth';
import { navigate } from '../router';
import { setLanguageInURL } from '../i18n/url';
import { localeStore, ensureCatalog, setLocale } from '../i18n';
import { teacherText as t } from '../i18n/teacher';
import { examples, type Thread } from './teacher/study';
import {
  runTutorTurn,
  type TutorActionButton,
  type TutorApprovalRequest,
  type PrivateWallet,
} from './teacher/harness';
import ModeSwitch from '../components/shell/ModeSwitch';
import SidebarAccountBar from '../components/shell/SidebarAccountBar';
import { links } from './teacher/navigation';
import { studentData } from '../site/student';
import { siteRequest } from '../site/backend';
import type { ModelConfigItem } from '../site/types';
import { signalModelSelection, watchModelSelection } from '../site/model-selection';
import Mark from './teacher/Mark';
import TutorMarkdown from './teacher/TutorMarkdown';
import './teacher/teacher.css';

type ModelSelection = { models: ModelConfigItem[]; selectedModelId: string; tutorContextLimit: number };
type ViewProps = {};
const TeacherView = View.component<ViewProps>(function TeacherView(__input) {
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
    const next = prompt('Rename conversation', chat.messages[0]?.content ?? '');
    if (!next?.trim() || !chat.messages[0]) return;
    chat.messages[0].content = next.trim();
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
  const selection = View.state<ModelSelection>();
  const modelBusy = View.state(false);
  const modelError = View.state(false);
  let refreshAfterTurn = false;
  const modelController = new AbortController();
  const selectedModel = View.computed(() =>
    selection.value?.models.find((model) => model.id === selection.value?.selectedModelId),
  );
  const canSend = View.computed(() => selectedModel.value?.enabled && !modelBusy.value);

  async function loadModels(id?: string) {
    const owner = authStore.value.user?.id;
    if (!owner) return;
    if (pending.value || modelBusy.value) {
      refreshAfterTurn = true;
      return;
    }
    modelBusy.value = true;
    modelError.value = false;
    try {
      const signal = AbortSignal.any([modelController.signal, AbortSignal.timeout(15000)]);
      const command = id ? { action: 'select', id } : undefined;
      const result = await siteRequest<ModelSelection>('models', command, id ? 'POST' : 'GET', signal);
      signal.throwIfAborted();
      selection.value = result;
      if (extSnapshot.selectedModelId !== result.selectedModelId) extSnapshot.selectedModelId = result.selectedModelId;
      if (id) {
        mode.value = false;
        signalModelSelection(owner);
        input.value?.focus();
      }
    } catch {
      if (!modelController.signal.aborted) {
        modelError.value = true;
        if (id) notify(t.value.modelFailed);
      }
    } finally {
      modelBusy.value = false;
      refreshModelsIfNeeded();
    }
  }

  function refreshModelsIfNeeded() {
    if (!refreshAfterTurn || pending.value || modelController.signal.aborted) return;
    refreshAfterTurn = false;
    void loadModels();
  }

  onMount(() => {
    const owner = authStore.value.user?.id;
    if (!owner) return;
    void loadModels();
    const stop = watchModelSelection(owner, () => void loadModels());
    return () => {
      stop();
      modelController.abort();
    };
  });
  const speaking = View.state(false);
  const draft = View.state('');
  const live = View.state('');
  let frame = 0;
  let buffered = '';

  function clearStream() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    buffered = live.value = '';
  }

  function nearBottom() {
    return feed && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
  }

  // The harness supplies the full text so far. Parse at most once per frame,
  // even when many small model chunks arrive in the same browser task.
  function showStream(value: string) {
    buffered = value;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const follow = nearBottom();
      live.value = buffered;
      if (follow) void scrollDown();
    });
  }
  const privateCard = View.state<PrivateWallet | null>(null);
  const actionButtons = View.state<TutorActionButton[]>([]);
  const pendingApproval = View.state<{ req: TutorApprovalRequest; resolve: (ok: boolean) => void } | null>(null);
  const status = View.state('');
  const notice = View.state('');
  const pending = View.state(false);
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  const input = View.state<HTMLTextAreaElement>();
  const pickerFile = View.state<HTMLInputElement>();
  let feed: HTMLDivElement;
  const searchBox = View.state<HTMLInputElement>();
  const samples = View.computed(() => examples(t.value));
  const thread = View.computed(() => study.threads.find((entry) => entry.id === threadId.value));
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
  const sample = View.computed(() => (sampleIndex.value === undefined ? undefined : samples.value[sampleIndex.value]));
  const title = View.computed(() => thread.value?.messages[0]?.content || sample.value?.title || t.value.newChat);
  const term = View.computed(() => query.value.trim().toLowerCase());
  const results = View.computed(() =>
    study.threads.filter((chat) => chat.messages.some((item) => item.content.toLowerCase().includes(term.value))),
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
    if (pendingApproval.value) {
      pendingApproval.value.resolve(false);
      pendingApproval.value = null;
    }
    controller?.abort();
    controller = undefined;
    pending.value = false;
    refreshModelsIfNeeded();
    clearStream();
    if (speaking.value) {
      speaking.value = false;
      speechSynthesis.cancel();
    }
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

  onDestroy(() => {
    halt();
    clearTimeout(timer);
    try {
      sessionStorage.setItem(
        viewKey,
        JSON.stringify({ id: threadId.value, sample: sampleIndex.value, draft: draft.value }),
      );
    } catch {
      // Navigation remains available even when the browser blocks session storage.
    }
  });

  function select(index?: number, chat?: Thread) {
    halt();
    privateCard.value = null;
    sampleIndex.value = index;
    threadId.value = chat?.id ?? '';
    actionButtons.value = [];
    status.value = chat?.messages.at(-1)?.role === 'user' ? t.value.interrupted : '';
    drawer.value = picker.value = mode.value = translated.value = search.value = false;
    draft.value = query.value = '';
    if (feed) feed.scrollTop = 0;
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

  function read(text: string) {
    if (!window.speechSynthesis) {
      notify(t.value.failed);
      return;
    }
    if (speaking.value) {
      speaking.value = false;
      speechSynthesis.cancel();
      return;
    }
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = /[\u4E00-\u9FFF]/.test(text) ? 'zh-CN' : 'en-GB';
    speech.onerror = () => {
      if (speaking.value) notify(t.value.failed);
      speaking.value = false;
    };
    speech.onend = () => (speaking.value = false);
    speaking.value = true;
    speechSynthesis.speak(speech);
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(t.value.copied);
    } catch {
      notify(t.value.failed);
    }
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
      const content = await file.text();
      draft.value += (draft.value ? '\n' : '') + content;
      input.value?.focus();
    } catch {
      notify(t.value.failed);
    }
  }

  async function scrollDown() {
    await tick();
    if (feed) feed.scrollTop = feed.scrollHeight;
  }

  function settleApproval(ok: boolean) {
    if (!pendingApproval.value) return;
    pendingApproval.value.resolve(ok);
    pendingApproval.value = null;
  }

  async function send(retry = false) {
    if (pending.value || !canSend.value || !selectedModel.value) return;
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
        ? [sample.value.question, sample.value.quote, sample.value.intro, sample.value.answer, text].join('\n')
        : text;
    const active = new AbortController();
    let remoteId = current.remoteId;
    controller = active;
    status.value = live.value = '';
    privateCard.value = null;
    promptTokens.value = 0;
    actionButtons.value = [];
    picker.value = mode.value = false;
    pending.value = true;
    void scrollDown();
    try {
      const reply = await runTutorTurn({
        threadId: current.remoteId,
        modelId: selectedModel.value.id,
        onWallet: (card) => {
          if (!active.signal.aborted) privateCard.value = card;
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
        onApproved: (action, text) => {
          if (active.signal.aborted) return;
          if (action === 'study.save_word') {
            const [term,meaning]=text.split('\t');
            if (term && meaning && !study.words.some(item=>item.term.toLowerCase()===term.toLowerCase())) study.words.push({term,meaning});
          }
          if (action === 'study.save_note') study.notes.unshift(text);
          if (action === 'study.create_todo') study.tasks.unshift({ text, done: false });
          data.save();
        },
        onApproval: (req) =>
          new Promise<boolean>((resolve) => {
            pendingApproval.value = { req, resolve };
            void scrollDown();
          }),
        onAction: (act) => {
          if (!active.signal.aborted && !actionButtons.value.some((x) => x.href === act.href)) {
            actionButtons.value.push(act);
          }
        },
        onDelta: (value) => {
          if (!active.signal.aborted) showStream(value);
        },
      });
      if (!active.signal.aborted) {
        current.remoteId = remoteId;
        current.messages.push({ role: 'assistant', content: privateCard.value ? t.value.walletShown : reply });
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
          : error instanceof Error && error.message === 'Tutor budget'
            ? t.value.requestDenied
            : t.value.unavailable;
        refreshAfterTurn = true;
      }
    } finally {
      if (controller === active) {
        const follow = nearBottom();
        pending.value = false;
        refreshModelsIfNeeded();
        clearStream();
        pendingApproval.value = null;
        controller = undefined;
        if (follow) void scrollDown();
      }
    }
  }
  return () => {
    const visibleSample = sample.value;
    return (() => {
      const actions = (text: string) =>
        (() => {
          const saved = study.notes.includes(text);
          return (
            <div className="answer-actions">
              <button onClick={() => copy(text)} aria-label={t.value.copy} title={t.value.copy} className="icon">
                <Copy />
              </button>
              <button
                onClick={() => read(text)}
                aria-label={speaking.value ? t.value.stop : t.value.play}
                title={speaking.value ? t.value.stop : t.value.play}
                className="icon"
              >
                {speaking.value ? <Square /> : <Volume2 />}
              </button>
              <button
                onClick={() => save(text)}
                aria-label={saved ? t.value.saved : t.value.save}
                title={saved ? t.value.saved : t.value.save}
                className={View.classes('icon', saved && 'blue')}
              >
                {saved ? <BookmarkCheck /> : <Bookmark />}
              </button>
            </div>
          );
        })();
      return (
        <>
          {
            <title>
              {View.text(
                <>
                  {t.value.teacher}
                  {' · '}
                  {t.value.brand}
                </>,
              )}
            </title>
          }
          <View.Listener
            target="window"
            event="keydown"
            handler={(event) => {
              if (event.key === 'Escape') {
                picker.value = mode.value = drawer.value = search.value = false;
                query.value = '';
              }
            }}
          />
          <View.Listener
            target="window"
            event="click"
            handler={(event) => {
              const target = event.target as Element | null;
              if (target && !target.isConnected) return;
              if (!target?.closest('.composer')) picker.value = mode.value = false;
            }}
          />
          <div className={View.classes('teacher-app', collapsed.value && 'collapsed', drawer.value && 'drawer')}>
            {drawer.value ? (
              <button aria-label={t.value.close} onClick={() => (drawer.value = false)} className="shade" />
            ) : null}
            <aside className="rail">
              <div className="rail-top">
                <a href="/" title={t.value.back}>
                  <Mark />
                  <b>{t.value.brand}</b>
                </a>
                <button aria-label={t.value.menu} onClick={toggleMenu} className="icon">
                  <PanelLeft />
                </button>
              </div>
              <div className="rail-scroll">
                <button onClick={() => select()} className="rail-item">
                  <SquarePen />
                  {t.value.newChat}
                </button>
                <button onClick={find} className="rail-item">
                  <Search />
                  {t.value.search}
                </button>
                {search.value ? (
                  <input
                    type="search"
                    placeholder={t.value.search}
                    aria-label={t.value.search}
                    className="find"
                    ref={View.refFor(__input, 'searchBox', (__node) => {
                      searchBox.value = __node;
                    })}
                    value={query.value ?? ''}
                    onInput={(__event) => {
                      query.value = View.inputValue(__event.currentTarget, query.value);
                    }}
                  />
                ) : null}
                {results.value.length ? (
                  <>
                    <h3>{t.value.recent}</h3>
                    {View.items(results.value).map((chat, __index) => (
                      <View.Fragment key={View.keyFor(chat.id)}>
                        {
                          <div className={View.classes('recent', threadId.value === chat.id && 'active')}>
                            <button onClick={() => select(chat.sample, chat)} className="rail-item">
                              <MessageSquare />
                              <span>{chat.messages[0]?.content}</span>
                            </button>
                            <button aria-label="Rename" onClick={() => renameThread(chat)} className="icon delete">
                              <SquarePen />
                            </button>
                            <button
                              aria-label={t.value.remove}
                              onClick={() => {
                                if (!confirm(t.value.confirm)) return;
                                if (threadId.value === chat.id) select();
                                study.threads = study.threads.filter((item) => item.id !== chat.id);
                              }}
                              className="icon delete"
                            >
                              <Trash2 />
                            </button>
                          </div>
                        }
                      </View.Fragment>
                    ))}
                  </>
                ) : null}
                {matches.value.length ? (
                  <>
                    <h3>{t.value.examples}</h3>
                    {View.items(matches.value).map(({ item, index }, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <button
                            onClick={() => select(index)}
                            className={View.classes(
                              'rail-item example-link',
                              !thread.value && sampleIndex.value === index && 'active',
                            )}
                          >
                            <MessageSquare />
                            <span>{item.title}</span>
                          </button>
                        }
                      </View.Fragment>
                    ))}
                  </>
                ) : (
                  <>{!results.value.length ? <p className="muted">{t.value.empty}</p> : null}</>
                )}
              </div>
              <SidebarAccountBar
                role={authStore.value.user?.role === 'admin' ? 'admin' : 'student'}
                displayName={extSnapshot.goals.displayName}
                balance={extSnapshot.atBalance}
              />
              <ModeSwitch teacher={true} />
            </aside>
            <main className="desk">
              <header className="desk-top">
                <button aria-label={t.value.menu} onClick={toggleMenu} className="icon open-menu">
                  <PanelLeft />
                </button>
                <button onClick={() => select()} title={t.value.newChat} className="teacher-name">
                  {t.value.teacher}
                </button>
                <ChevronRight className="divider" />
                <span className="topic">{title.value}</span>
                {visibleSample && !thread.value ? <small className="example-tag">{t.value.example}</small> : null}
                <div className="top-actions">
                  {thread.value ? (
                    <button title="Export JSON" aria-label="Export JSON" onClick={exportThread} className="icon">
                      <Download />
                    </button>
                  ) : null}
                  <button
                    title={t.value.newChat}
                    aria-label={t.value.newChat}
                    onClick={() => select()}
                    className="icon"
                  >
                    <SquarePen />
                  </button>
                  <button
                    aria-label={t.value.language}
                    title={t.value.language}
                    onClick={changeLanguage}
                    className="icon"
                  >
                    <Languages />
                  </button>
                </div>
              </header>
              {storageError.value ? (
                <p role="alert" className="warning">
                  {t.value.storageError}
                </p>
              ) : null}
              <div
                className="feed"
                ref={View.refFor(__input, 'feed', (__node) => {
                  feed = __node;
                })}
              >
                <div className="chat-column">
                  {visibleSample ? (
                    (() => {
                      const added = visibleSample.words.every((word) =>
                        study.words.some((entry) => entry.term.toLowerCase() === word.term),
                      );
                      return (
                        <>
                          <div className="bubble">
                            {visibleSample.question}
                            <p>{visibleSample.quote}</p>
                          </div>
                          <div className="signature">
                            <Mark />
                            {t.value.teacher}
                          </div>
                          <p className="intro">{visibleSample.intro}</p>
                          <div className="example-box">
                            <div className="box-head">
                              <SpellCheck />
                              {t.value.answer}{' '}
                              <button onClick={() => (translated.value = !translated.value)}>
                                <Languages />
                                {translated.value ? t.value.original : t.value.translate}
                              </button>
                            </div>
                            <p lang="en">
                              {View.items(
                                visibleSample.answer.split(
                                  /(Excessive reliance on|worsens air pollution|encourage the use of|What I like most|get around|within walking distance of|As a result|electricity consumption|fell by)/i,
                                ),
                              ).map((part, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <>
                                      {visibleSample.words.some((word) => word.term === part.toLowerCase()) ? (
                                        <mark>{part}</mark>
                                      ) : (
                                        <>{part}</>
                                      )}
                                    </>
                                  }
                                </View.Fragment>
                              ))}
                            </p>
                            {translated.value ? <div className="translation">{visibleSample.translation}</div> : null}
                          </div>
                          <h2 className="tips">{t.value.tips}</h2>
                          <ol className="phrases">
                            {View.items(visibleSample.words).map((word, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <li>
                                    <strong>{word.term}</strong> <span>{word.meaning}</span>
                                  </li>
                                }
                              </View.Fragment>
                            ))}
                          </ol>
                          {actions(visibleSample.answer)}
                          <div className="next-actions">
                            <button onClick={added ? () => navigate(links.words) : addWords} className="stroke">
                              {added ? (
                                <>
                                  <Check />
                                  {t.value.added}
                                </>
                              ) : (
                                <>
                                  <BookMarked />
                                  {t.value.addWords}
                                </>
                              )}
                            </button>
                            <button onClick={() => navigate(links[visibleSample.skill])} className="stroke">
                              {t.value.try}
                              <ArrowUpRight />
                            </button>
                          </div>
                        </>
                      );
                    })()
                  ) : (
                    <>
                      {!thread.value ? (
                        <div className="welcome">
                          <Mark />
                          <h1>{t.value.welcome}</h1>
                          <p>{t.value.hint}</p>
                          {View.items([t.value.tip1, t.value.tip2, t.value.tip3]).map((prompt, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <button
                                  onClick={() => {
                                    draft.value = prompt;
                                    input.value?.focus();
                                  }}
                                >
                                  <Sparkles />
                                  {prompt}
                                  <ArrowUpRight />
                                </button>
                              }
                            </View.Fragment>
                          ))}
                        </div>
                      ) : null}
                    </>
                  )}
                  {View.items(thread.value?.messages ?? []).map((message, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <>
                          {message.role === 'user' ? (
                            <div className="bubble text-body">{message.content}</div>
                          ) : (
                            <>
                              <div className="signature">
                                <Mark />
                                {t.value.teacher}
                              </div>
                              <TutorMarkdown zh={localeStore.value.startsWith('zh')} content={message.content} />
                              {actions(message.content.replace(/^(?:~{3,}|\x60{3,})(?:mermaid|html)\b[\s\S]*?^(?:~{3,}|\x60{3,})\s*$/gim, localeStore.value.startsWith('zh')?'[学习图示]':'[Visual]'))}
                            </>
                          )}
                        </>
                      }
                    </View.Fragment>
                  ))}
                  {privateCard.value ? (
                    <section data-testid="private-wallet" className="example-box">
                      <div className="box-head">
                        {privateCard.value.kind === 'balance' ? t.value.walletBalance : t.value.walletLedger}{' '}
                        <button
                          aria-label={t.value.cancel}
                          onClick={() => {
                            privateCard.value = null;
                          }}
                        >
                          <X />
                        </button>
                      </div>
                      <div className="wallet-details">
                        {privateCard.value.kind === 'balance' ? (
                          <strong>
                            {privateCard.value.balance.toLocaleString()}
                            {' AT'}
                          </strong>
                        ) : (
                          <>
                            {View.items(privateCard.value.transactions).length ? (
                              View.items(privateCard.value.transactions).map((row, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <div>
                                      <span>
                                        {t.value.transaction[row.kind]}
                                        {' · '}
                                        {new Date(row.createdAt).toLocaleDateString()}
                                      </span>
                                      <b>
                                        {row.delta > 0 ? '+' : ''}
                                        {row.delta.toLocaleString()}
                                        {' AT'}
                                      </b>
                                    </div>
                                  }
                                </View.Fragment>
                              ))
                            ) : (
                              <span>{t.value.emptyLedger}</span>
                            )}
                          </>
                        )}
                        <small>{t.value.privateCard}</small>
                      </div>
                    </section>
                  ) : null}
                  {pendingApproval.value ? (
                    <div role="alertdialog" aria-label="Approval required" className="warning">
                      <div
                        style={View.style('display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:6px;')}
                      >
                        <ShieldCheck size={16} />
                        {pendingApproval.value.req.action === 'study.save_note'
  ? (localeStore.value.startsWith('zh') ? '保存到笔记？' : 'Save note?')
  : pendingApproval.value.req.action === 'study.save_word'
    ? (localeStore.value.startsWith('zh') ? '添加到生词本？' : 'Add vocabulary?')
    : (localeStore.value.startsWith('zh') ? '添加到待办？' : 'Add task?')}
                      </div>
                      <p style={View.style('margin-bottom:10px;')}>{pendingApproval.value.req.summary}</p>
                      <div className="next-actions" style={View.style('margin-top:0;')}>
                        <button onClick={() => settleApproval(true)} className="solid">
                          {localeStore.value.startsWith('zh') ? '允许' : 'Approve'}
                        </button>
                        <button onClick={() => settleApproval(false)} className="stroke">
                          {t.value.cancel}
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {actionButtons.value.length ? (
                    <div className="next-actions">
                      {View.items(actionButtons.value).map((act, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <button onClick={() => navigate(act.href)} className="stroke">
                              {act.label}
                              <ArrowUpRight />
                            </button>
                          }
                        </View.Fragment>
                      ))}
                    </div>
                  ) : null}
                  {showTodoPanel.value ? (
                    <div role="region" aria-label="Quick study todos" className="example-box">
                      <div className="box-head">
                        <Check />
                        {localeStore.value.startsWith('zh')
                          ? '快捷待办（与学生端同步）'
                          : 'Quick Todos (synced with Home)'}{' '}
                        <button onClick={() => (showTodoPanel.value = false)}>
                          <X />
                        </button>
                      </div>
                      <div style={View.style('padding:12px 16px;display:grid;gap:8px;')}>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            addQuickTodo();
                          }}
                          style={View.style('display:flex;gap:8px;')}
                        >
                          <input
                            placeholder={t.value.task}
                            style={View.style(
                              'flex:1;border:1px solid #d9dce2;border-radius:8px;padding:6px 10px;font-size:13.5px;',
                            )}
                            value={quickTodo.value ?? ''}
                            onInput={(__event) => {
                              quickTodo.value = View.inputValue(__event.currentTarget, quickTodo.value);
                            }}
                          />
                          <button type="submit" disabled={!quickTodo.value.trim()} className="solid">
                            {t.value.create}
                          </button>
                        </form>
                        {View.items(study.tasks.slice(0, 6)).length ? (
                          View.items(study.tasks.slice(0, 6)).map((item, idx) => (
                            <View.Fragment key={View.keyFor(idx)}>
                              {
                                <label
                                  style={View.style(
                                    'display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;',
                                  )}
                                >
                                  <input
                                    type="checkbox"
                                    checked={item.done}
                                    onChange={() => (study.tasks[idx]!.done = !item.done)}
                                  />
                                  <span
                                    style={{
                                      ...View.style(item.done ? 'text-decoration:line-through;color:#667085;' : ''),
                                    }}
                                  >
                                    {item.text}
                                  </span>
                                </label>
                              }
                            </View.Fragment>
                          ))
                        ) : (
                          <p className="muted">{t.value.nothing}</p>
                        )}
                      </div>
                    </div>
                  ) : null}
                  {showStatsCard.value ? (
                    <div role="status" aria-label="Local study snapshot" className="example-box">
                      <div className="box-head">
                        <Sparkles />
                        {localeStore.value.startsWith('zh')
                          ? '本地学习快照（只读）'
                          : 'Local Study Snapshot (read-only)'}{' '}
                        <button onClick={() => (showStatsCard.value = false)}>
                          <X />
                        </button>
                      </div>
                      <p style={View.style('font-size:14px;')}>
                        {localeStore.value.startsWith('zh')
                          ? `待办 ${study.tasks.filter((x) => !x.done).length} 项 · 生词 ${study.words.length} 个 · 学习计划 ${extSnapshot.plans.length} 个 · 写作草稿 ${extSnapshot.writingDrafts.length} 篇 · AT 余额 ${extSnapshot.atBalance.toLocaleString()}`
                          : `Tasks: ${study.tasks.filter((x) => !x.done).length} · Words: ${study.words.length} · Plans: ${extSnapshot.plans.length} · Writing drafts: ${extSnapshot.writingDrafts.length} · AT: ${extSnapshot.atBalance.toLocaleString()}`}
                      </p>
                      <div className="next-actions" style={View.style('padding:0 19px 14px;margin:0;')}>
                        <button onClick={() => navigate(links.words)} className="stroke">
                          {t.value.words}
                          <ArrowUpRight />
                        </button>
                        <button onClick={() => navigate(links.tasks)} className="stroke">
                          {t.value.tasks}
                          <ArrowUpRight />
                        </button>
                        <button onClick={() => navigate(links.mock)} className="stroke">
                          {t.value.mock}
                          <ArrowUpRight />
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {pending.value ? (
                    <>
                      <div className="signature">
                        <Mark />
                        {t.value.teacher}
                      </div>
                      {live.value ? (
                        <TutorMarkdown zh={localeStore.value.startsWith('zh')} content={live.value} streaming={true} />
                      ) : (
                        <>
                          {!pendingApproval.value ? (
                            <p role="status" className="text-body">
                              {t.value.waiting}
                            </p>
                          ) : null}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      {status.value ? (
                        <div role="alert" className="warning">
                          {status.value} <button onClick={() => send(true)}>{t.value.retry}</button>
                        </div>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
              <div className="compose-wrap">
                <div className="composer">
                  {picker.value ? (
                    <div className="popover">
                      <button
                        onClick={() => {
                          picker.value = false;
                          pickerFile.value?.click();
                        }}
                      >
                        <FileText />
                        {t.value.upload}
                      </button>
                      <button
                        onClick={() => {
                          picker.value = false;
                          showStatsCard.value = true;
                          void scrollDown();
                        }}
                      >
                        <Sparkles />
                        {localeStore.value.startsWith('zh') ? '查询学习数据' : 'Inspect study snapshot'}
                      </button>
                      <button
                        onClick={() => {
                          picker.value = false;
                          showTodoPanel.value = true;
                          void scrollDown();
                        }}
                      >
                        <Check />
                        {localeStore.value.startsWith('zh') ? '快捷待办清单' : 'Quick todos'}
                      </button>
                      <button onClick={() => navigate(links.hub)}>
                        <ArrowUpRight />
                        {t.value.hub}
                      </button>
                    </div>
                  ) : (
                    <>
                      {mode.value ? (
                        <div className="popover model-popover">
                          <strong>{t.value.mode}</strong>
                          {View.items(selection.value?.models ?? []).map((model, __index) => (
                            <View.Fragment key={View.keyFor(model.id)}>
                              {
                                <button
                                  disabled={!model.enabled || modelBusy.value}
                                  aria-pressed={selectedModel.value?.id === model.id}
                                  onClick={() => {
                                    if (selectedModel.value?.id === model.id) mode.value = false;
                                    else void loadModels(model.id);
                                  }}
                                >
                                  <span>{model.name}</span>
                                  {!model.enabled ? (
                                    <small>{t.value.modelDisabled}</small>
                                  ) : (
                                    <>{selectedModel.value?.id === model.id ? <Check /> : null}</>
                                  )}
                                </button>
                              }
                            </View.Fragment>
                          ))}
                          {modelError.value ? (
                            <button disabled={modelBusy.value} onClick={() => loadModels()}>
                              {t.value.retry}
                            </button>
                          ) : null}
                          <small>{t.value.modelHint}</small>
                        </div>
                      ) : null}
                    </>
                  )}
                  <input
                    type="file"
                    hidden={true}
                    accept=".txt,.md"
                    onChange={attach}
                    ref={View.refFor(__input, 'pickerFile', (__node) => {
                      pickerFile.value = __node;
                    })}
                  />
                  <textarea
                    rows={1}
                    placeholder={t.value.ask}
                    aria-label={t.value.ask}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                        event.preventDefault();
                        void send();
                      }
                    }}
                    className="field-frame-body"
                    ref={View.refFor(__input, 'input', (__node) => {
                      input.value = __node;
                    })}
                    value={draft.value ?? ''}
                    onInput={(__event) => {
                      draft.value = View.inputValue(__event.currentTarget, draft.value);
                    }}
                  />
                  <div className="toolbar">
                    <button
                      aria-label={t.value.add}
                      title={t.value.add}
                      aria-expanded={picker.value}
                      onClick={() => {
                        picker.value = !picker.value;
                        mode.value = false;
                      }}
                      className="icon"
                    >
                      {picker.value ? <X /> : <Plus />}
                    </button>
                    <button
                      disabled={pending.value}
                      onClick={() => {
                        mode.value = !mode.value;
                        picker.value = false;
                      }}
                      aria-expanded={mode.value}
                      className="agent"
                    >
                      <Sparkles />
                      <span>
                        {selectedModel.value?.name ?? (modelBusy.value ? t.value.modelLoading : t.value.chooseModel)}
                      </span>
                      <ChevronDown />
                    </button>
                    <div title={contextLabel.value} className="context-usage">
                      <span>
                        <span className="context-label">{t.value.context} </span>
                        {usageText.value}
                      </span>
                      <progress
                        aria-label={t.value.context}
                        aria-valuetext={contextLabel.value}
                        value={Math.min(usedTokens.value, contextLimit.value)}
                        max={contextLimit.value}
                      />
                    </div>
                    {pending.value ? (
                      <button aria-label={t.value.stop} onClick={halt} className="send">
                        <Square fill="currentColor" />
                      </button>
                    ) : (
                      <button
                        aria-label={t.value.send}
                        disabled={!canSend.value || !draft.value.trim()}
                        onClick={() => send()}
                        className="send"
                      >
                        <ArrowUp />
                      </button>
                    )}
                  </div>
                </div>
              </div>
              {notice.value ? (
                <div role="status" className="notice">
                  {notice.value}
                </div>
              ) : null}
            </main>
          </div>
        </>
      );
    })();
  };
});
export default TeacherView;
