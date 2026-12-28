<script lang="ts">
  import { onDestroy, onMount, tick, untrack } from 'svelte';
  import {
    ArrowUp, Bookmark, BookmarkCheck, Check, ChevronDown, ChevronRight, Copy, Download, FileText,
    Languages, MessageSquare, PanelLeft, Plus, Search, ShieldCheck, Square, SquarePen, Trash2,
    Volume2, X, ArrowUpRight, BookMarked, SpellCheck, Sparkles
  } from '@lucide/svelte';
  import { authStore } from '../auth';
  import { navigate } from '../router';
  import { setLanguageInURL } from '../i18n/url';
  import { localeStore, ensureCatalog, setLocale } from '../i18n';
  import { teacherText as t } from '../i18n/teacher';
  import { examples, type Thread } from './teacher/study';
  import {
    runTutorTurn, type TutorActionButton, type TutorApprovalRequest,
    type TutorToolItem, type TutorTurnStatus,
  } from './teacher/harness';
  import ModeSwitch from '../components/shell/ModeSwitch.svelte';
  import SidebarAccountBar from '../components/shell/SidebarAccountBar.svelte';
  import { links } from './teacher/navigation';
  import { studentData } from '../site/student.svelte';
  import { siteRequest } from '../site/backend';
  import type { ModelConfigItem } from '../site/types';
  import { signalModelSelection, watchModelSelection } from '../site/model-selection';
  import Mark from './teacher/Mark.svelte';
  import TutorMarkdown from './teacher/TutorMarkdown.svelte';
  import './teacher/teacher.css';

  const key = untrack(() => 'aielts:study:1:' + ($authStore.user ? 'account:' + $authStore.user.id : 'guest'));
  const data = studentData();
  const { study, ext: extSnapshot } = data;
  let showStatsCard = $state(false);
  let showTodoPanel = $state(false);
  let quickTodo = $state('');

  function addQuickTodo() {
    const text = quickTodo.trim();
    if (!text) return;
    study.tasks.unshift({ text, done: false });
    quickTodo = '';
  }

  function renameThread(chat: Thread) {
    const next = prompt('Rename conversation', chat.messages[0]?.content ?? '');
    if (!next?.trim() || !chat.messages[0]) return;
    chat.messages[0].content = next.trim();
  }
  const storageError = $derived(data.storageError);
  let sampleIndex = $state<number | undefined>(0);
  let threadId = $state('');
  let collapsed = $state(false);
  let drawer = $state(false);
  let search = $state(false);
  let query = $state('');
  let translated = $state(false);
  let picker = $state(false);
  let mode = $state(false);
  type ModelSelection = { models: ModelConfigItem[]; selectedModelId: string; tutorContextLimit: number };
  let selection = $state<ModelSelection>();
  let modelBusy = $state(false);
  let modelError = $state(false);
  let refreshAfterTurn = false;
  const modelController = new AbortController();
  const selectedModel = $derived(selection?.models.find((model) => model.id === selection?.selectedModelId));
  const canSend = $derived(selectedModel?.enabled && !modelBusy);

  async function loadModels(id?: string) {
    const owner = $authStore.user?.id;
    if (!owner) return;
    if (pending || modelBusy) {
      refreshAfterTurn = true;
      return;
    }
    modelBusy = true;
    modelError = false;
    try {
      const signal = AbortSignal.any([modelController.signal, AbortSignal.timeout(15000)]);
      const command = id ? { action: 'select', id } : undefined;
      const result = await siteRequest<ModelSelection>('models', command, id ? 'POST' : 'GET', signal);
      signal.throwIfAborted();
      selection = result;
      if (extSnapshot.selectedModelId !== result.selectedModelId) extSnapshot.selectedModelId = result.selectedModelId;
      if (id) {
        mode = false;
        signalModelSelection(owner);
        input?.focus();
      }
    } catch {
      if (!modelController.signal.aborted) {
        modelError = true;
        if (id) notify($t.modelFailed);
      }
    } finally {
      modelBusy = false;
      refreshModelsIfNeeded();
    }
  }

  function refreshModelsIfNeeded() {
    if (!refreshAfterTurn || pending || modelController.signal.aborted) return;
    refreshAfterTurn = false;
    void loadModels();
  }

  onMount(() => {
    const owner = $authStore.user?.id;
    if (!owner) return;
    void loadModels();
    const stop = watchModelSelection(owner, () => void loadModels());
    return () => { stop(); modelController.abort(); };
  });
  let speaking = $state(false);
  let draft = $state('');
  let live = $state('');
  let frame = 0;
  let buffered = '';

  function clearStream() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    buffered = live = '';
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
      live = buffered;
      if (follow) void scrollDown();
    });
  }
  let toolName = $state('');
  let toolItems = $state<TutorToolItem[]>([]);
  let actionButtons = $state<TutorActionButton[]>([]);
  let turnStatus = $state<TutorTurnStatus | ''>('');
  let pendingApproval = $state<{ req: TutorApprovalRequest; resolve: (ok: boolean) => void } | null>(null);
  let status = $state('');
  let notice = $state('');
  let pending = $state(false);
  let controller: AbortController | undefined;
  let timer: ReturnType<typeof setTimeout>;
  let input = $state<HTMLTextAreaElement>();
  let pickerFile = $state<HTMLInputElement>();
  let feed: HTMLDivElement;
  let searchBox = $state<HTMLInputElement>();
  const samples = $derived(examples($t));
  const thread = $derived(study.threads.find((entry) => entry.id === threadId));
  const contextLimit = $derived(selection?.tutorContextLimit ?? thread?.context?.limit ?? 20);
  const contextMessages = $derived(Math.min(contextLimit, thread?.context?.messages ??
    (thread?.remoteId ? thread.messages.filter((item) => item.role === 'assistant').length * 2 : 0)));
  const lastTokens = $derived(thread?.context?.totalTokens ?? 0);
  const contextLabel = $derived(`${$t.context} ${contextMessages}/${contextLimit} ${$t.contextHint}` +
    (lastTokens ? ` ${$t.lastTokens} ${lastTokens.toLocaleString()} tokens` : ''));
  const sample = $derived(sampleIndex === undefined ? undefined : samples[sampleIndex]);
  const title = $derived(thread?.messages[0]?.content || sample?.title || $t.newChat);
  const term = $derived(query.trim().toLowerCase());
  const results = $derived(study.threads.filter((chat) => chat.messages.some((item) => item.content.toLowerCase().includes(term))));
  const matches = $derived(samples.map((item, index) => ({ item, index }))
    .filter(({ item }) => [item.title, item.question, item.answer, item.quote].join(' ').toLowerCase().includes(term)));



  function notify(text: string) {
    notice = text;
    clearTimeout(timer);
    timer = setTimeout(() => (notice = ''), 2100);
  }

  function halt() {
    if (pendingApproval) {
      pendingApproval.resolve(false);
      pendingApproval = null;
    }
    controller?.abort();
    controller = undefined;
    pending = false;
    refreshModelsIfNeeded();
    clearStream();
    toolName = '';
    turnStatus = '';
    if (speaking) { speaking = false; speechSynthesis.cancel(); }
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
      const index = Number.isInteger(saved.sample) && samples[saved.sample] ? saved.sample : undefined;
      select(index, previous);
      if (typeof saved.draft === 'string') draft = saved.draft;
      if (previous) void scrollDown();
    } catch {
      // Ephemeral storage can be disabled independently of the study history.
    }
  });
  onDestroy(() => {
    halt();
    clearTimeout(timer);
    try {
      sessionStorage.setItem(viewKey, JSON.stringify({ id: threadId, sample: sampleIndex, draft }));
    } catch {
      // Navigation remains available even when the browser blocks session storage.
    }
  });

  function select(index?: number, chat?: Thread) {
    halt();
    sampleIndex = index;
    threadId = chat?.id ?? '';
    toolItems = [];
    actionButtons = [];
    status = chat?.messages.at(-1)?.role === 'user' ? $t.interrupted : '';
    drawer = picker = mode = translated = search = false;
    draft = query = '';
    if (feed) feed.scrollTop = 0;
    if (index === undefined && !chat) void tick().then(() => input?.focus());
  }

  async function changeLanguage() {
    const lang = $localeStore.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!$authStore.authenticated) setLanguageInURL(lang);
  }

  async function find() {
    search = !search;
    query = '';
    await tick();
    if (search) searchBox?.focus();
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer = !drawer;
    else collapsed = !collapsed;
  }

  function read(text: string) {
    if (!window.speechSynthesis) { notify($t.failed); return; }
    if (speaking) { speaking = false; speechSynthesis.cancel(); return; }
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = /[\u4E00-\u9FFF]/.test(text) ? 'zh-CN' : 'en-GB';
    speech.onerror = () => { if (speaking) notify($t.failed); speaking = false; };
    speech.onend = () => (speaking = false);
    speaking = true;
    speechSynthesis.speak(speech);
  }

  async function copy(text: string) {
    try { await navigator.clipboard.writeText(text); notify($t.copied); }
    catch { notify($t.failed); }
  }

  function save(text: string) {
    if (!study.notes.includes(text)) study.notes.unshift(text);
    notify($t.saved);
  }

  function exportThread() {
    if (!thread) return;
    const blob = new Blob([JSON.stringify(thread, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tutor-thread-${thread.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function addWords() {
    if (!sample) return;
    for (const word of sample.words) {
      if (!study.words.some((item) => item.term.toLowerCase() === word.term)) study.words.push({ ...word });
    }
    notify($t.added);
  }

  async function attach() {
    if (!pickerFile) return;
    const file = pickerFile.files?.[0];
    pickerFile.value = '';
    if (!file) return;
    if (file.size > 32768 || !/\.(md|txt)$/i.test(file.name)) { notify($t.fileError); return; }
    try {
      const content = await file.text();
      draft += (draft ? '\n' : '') + content;
      input?.focus();
    } catch { notify($t.failed); }
  }

  async function scrollDown() {
    await tick();
    if (feed) feed.scrollTop = feed.scrollHeight;
  }

  function settleApproval(ok: boolean) {
    if (!pendingApproval) return;
    pendingApproval.resolve(ok);
    pendingApproval = null;
  }

  async function send(retry = false) {
    if (pending || !canSend || !selectedModel) return;
    const text = retry ? thread?.messages.at(-1)?.content : draft.trim();
    if (!text) return;
    let current = thread;
    if (!current) {
      threadId = crypto.randomUUID();
      study.threads.unshift({ id: threadId, messages: [], sample: sampleIndex });
      current = study.threads[0]!;
    }
    if (!retry) {
      current.messages.push({ role: 'user', content: text });
      draft = '';
    }
    const context = sample && !current.remoteId
      ? [sample.question, sample.quote, sample.intro, sample.answer, text].join('\n')
      : text;
    const active = new AbortController();
    let remoteId = current.remoteId;
    controller = active;
    status = live = toolName = '';
    toolItems = [];
    actionButtons = [];
    turnStatus = 'starting';
    picker = mode = false;
    pending = true;
    void scrollDown();
    try {
      const reply = await runTutorTurn({
        threadId: current.remoteId,
        modelId: selectedModel.id,
        onContext: (usage) => { if (!active.signal.aborted && current) current.context = usage; },
        text: context,
        signal: active.signal,
        onThread: (id) => { remoteId = id; },
        onApproved: (action, text) => {
          if (active.signal.aborted) return;
          if (action === 'study.save_note') study.notes.unshift(text);
          if (action === 'study.create_todo') study.tasks.unshift({ text, done: false });
          data.save();
        },
        onTool: (name) => { if (!active.signal.aborted) toolName = name; },
        onToolItem: (item) => {
          if (active.signal.aborted) return;
          const idx = toolItems.findIndex((x) => x.id === item.id);
          if (idx >= 0) toolItems[idx] = item;
          else toolItems.push(item);
        },
        onTurnStatus: (st) => { if (!active.signal.aborted) turnStatus = st; },
        onApproval: (req) => new Promise<boolean>((resolve) => {
          pendingApproval = { req, resolve };
          void scrollDown();
        }),
        onAction: (act) => {
          if (!active.signal.aborted && !actionButtons.some((x) => x.href === act.href)) {
            actionButtons.push(act);
          }
        },
        onDelta: (value) => {
          if (!active.signal.aborted) showStream(value);
        },
      });
      if (!active.signal.aborted) {
        current.remoteId = remoteId;
        current.messages.push({ role: 'assistant', content: reply });
      }
    } catch {
      if (controller === active) {
        status = active.signal.aborted ? $t.interrupted : $t.unavailable;
        refreshAfterTurn = true;
      }
    } finally {
      if (controller === active) {
        const follow = nearBottom();
        pending = false;
        refreshModelsIfNeeded();
        clearStream();
        toolName = '';
        pendingApproval = null;
        controller = undefined;
        if (follow) void scrollDown();
      }
    }
  }
</script>

<svelte:head><title>{$t.teacher} · {$t.brand}</title></svelte:head>
<svelte:window onkeydown={(event) => {
  if (event.key === 'Escape') { picker = mode = drawer = search = false; query = ''; }
}} onclick={(event) => {
  const target = event.target as Element | null;
  if (target && !target.isConnected) return;
  if (!target?.closest('.composer')) picker = mode = false;
}} />

{#snippet actions(text: string)}
  {@const saved = study.notes.includes(text)}
  <div class="answer-actions">
    <button class="icon" onclick={() => copy(text)} aria-label={$t.copy} title={$t.copy}><Copy /></button>
    <button class="icon" onclick={() => read(text)} aria-label={speaking ? $t.stop : $t.play} title={speaking ? $t.stop : $t.play}>
      {#if speaking}<Square />{:else}<Volume2 />{/if}
    </button>
    <button class="icon" class:blue={saved} onclick={() => save(text)} aria-label={saved ? $t.saved : $t.save} title={saved ? $t.saved : $t.save}>
      {#if saved}<BookmarkCheck />{:else}<Bookmark />{/if}
    </button>
  </div>
{/snippet}

<div class="teacher-app" class:collapsed class:drawer>
  {#if drawer}<button class="shade" aria-label={$t.close} onclick={() => (drawer = false)}></button>{/if}
  <aside class="rail">
    <div class="rail-top">
      <a href="/" title={$t.back}><Mark /><b>{$t.brand}</b></a>
      <button class="icon" aria-label={$t.menu} onclick={toggleMenu}><PanelLeft /></button>
    </div>
    <div class="rail-scroll">
      <button class="rail-item" onclick={() => select()}><SquarePen />{$t.newChat}</button>
      <button class="rail-item" onclick={find}><Search />{$t.search}</button>
      {#if search}
        <input type="search" class="find" bind:this={searchBox} placeholder={$t.search} aria-label={$t.search} bind:value={query} />
      {/if}
      {#if results.length}
        <h3>{$t.recent}</h3>
        {#each results as chat (chat.id)}
          <div class="recent" class:active={threadId === chat.id}>
            <button class="rail-item" onclick={() => select(chat.sample, chat)}>
              <MessageSquare /><span>{chat.messages[0]?.content}</span>
            </button>
            <button class="icon delete" aria-label="Rename" onclick={() => renameThread(chat)}><SquarePen /></button>
            <button class="icon delete" aria-label={$t.remove} onclick={() => {
              if (!confirm($t.confirm)) return;
              if (threadId === chat.id) select();
              study.threads = study.threads.filter((item) => item.id !== chat.id);
            }}><Trash2 /></button>
          </div>
        {/each}
      {/if}
      {#if matches.length}
        <h3>{$t.examples}</h3>
        {#each matches as { item, index }}
          <button class="rail-item example-link" class:active={!thread && sampleIndex === index} onclick={() => select(index)}>
            <MessageSquare /><span>{item.title}</span>
          </button>
        {/each}
      {:else if !results.length}<p class="muted">{$t.empty}</p>{/if}
    </div>
    <SidebarAccountBar
      role={$authStore.user?.role === 'admin' ? 'admin' : 'student'}
      displayName={extSnapshot.goals.displayName}
      balance={extSnapshot.atBalance}
    />
    <ModeSwitch teacher />
  </aside>

  <main class="desk">
    <header class="desk-top">
      <button class="icon open-menu" aria-label={$t.menu} onclick={toggleMenu}><PanelLeft /></button>
      <button class="teacher-name" onclick={() => select()} title={$t.newChat}>{$t.teacher}</button>
      <ChevronRight class="divider" /><span class="topic">{title}</span>
      {#if sample && !thread}<small class="example-tag">{$t.example}</small>{/if}
      {#if turnStatus}<small class="example-tag">{turnStatus}</small>{/if}
      <div class="top-actions">
        {#if thread}<button class="icon" title="Export JSON" aria-label="Export JSON" onclick={exportThread}><Download /></button>{/if}
        <button class="icon" title={$t.newChat} aria-label={$t.newChat} onclick={() => select()}><SquarePen /></button>
        <button class="icon" aria-label={$t.language} title={$t.language} onclick={changeLanguage}><Languages /></button>
      </div>
    </header>
    {#if storageError}<p class="warning" role="alert">{$t.storageError}</p>{/if}
    <div class="feed" bind:this={feed}>
      <div class="chat-column">
        {#if sample}
          <div class="bubble">{sample.question}<p>{sample.quote}</p></div>
          <div class="signature"><Mark />{$t.teacher}</div>
          <p class="intro">{sample.intro}</p>
          <div class="example-box">
            <div class="box-head"><SpellCheck />{$t.answer}
              <button onclick={() => (translated = !translated)}><Languages />{translated ? $t.original : $t.translate}</button>
            </div>
            <p lang="en">{#each sample.answer.split(/(Excessive reliance on|worsens air pollution|encourage the use of|What I like most|get around|within walking distance of|As a result|electricity consumption|fell by)/i) as part}
              {#if sample.words.some((word) => word.term === part.toLowerCase())}<mark>{part}</mark>{:else}{part}{/if}
            {/each}</p>
            {#if translated}<div class="translation">{sample.translation}</div>{/if}
          </div>
          <h2 class="tips">{$t.tips}</h2>
          <ol class="phrases">
            {#each sample.words as word}
              <li><strong>{word.term}</strong> <span>{word.meaning}</span></li>
            {/each}
          </ol>
          {@render actions(sample.answer)}
          {@const added = sample.words.every((word) => study.words.some((entry) => entry.term.toLowerCase() === word.term))}
          <div class="next-actions">
            <button class="stroke" onclick={added ? () => navigate(links.words) : addWords}>
              {#if added}<Check />{$t.added}{:else}<BookMarked />{$t.addWords}{/if}
            </button>
            <button class="stroke" onclick={() => navigate(links[sample.skill])}>{$t.try}<ArrowUpRight /></button>
          </div>
        {:else if !thread}
          <div class="welcome">
            <Mark /><h1>{$t.welcome}</h1><p>{$t.hint}</p>
            {#each [$t.tip1, $t.tip2, $t.tip3] as prompt}
              <button onclick={() => { draft = prompt; input?.focus(); }}><Sparkles />{prompt}<ArrowUpRight /></button>
            {/each}
          </div>
        {/if}

        {#each thread?.messages ?? [] as message}
          {#if message.role === 'user'}
            <div class="bubble text-body">{message.content}</div>
          {:else}
            <div class="signature"><Mark />{$t.teacher}</div>
            <TutorMarkdown content={message.content} />
            {@render actions(message.content)}
          {/if}
        {/each}

        {#if toolItems.length}
          <div class="next-actions" style="margin-bottom:8px;">
            {#each toolItems as ti (ti.id)}
              <span class="example-tag">{ti.tool} · {ti.status}</span>
            {/each}
          </div>
        {/if}

        {#if pendingApproval}
          <div class="warning" role="alertdialog" aria-label="Approval required">
            <div style="display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:6px;">
              <ShieldCheck size={16} />{pendingApproval.req.action}
            </div>
            <p style="margin-bottom:10px;">{pendingApproval.req.summary}</p>
            <div class="next-actions" style="margin-top:0;">
              <button class="solid" onclick={() => settleApproval(true)}>{$localeStore.startsWith('zh') ? '允许' : 'Approve'}</button>
              <button class="stroke" onclick={() => settleApproval(false)}>{$t.cancel}</button>
            </div>
          </div>
        {/if}

        {#if actionButtons.length}
          <div class="next-actions">
            {#each actionButtons as act}
              <button class="stroke" onclick={() => navigate(act.href)}>{act.label}<ArrowUpRight /></button>
            {/each}
          </div>
        {/if}

        {#if showTodoPanel}
          <div class="example-box" role="region" aria-label="Quick study todos">
            <div class="box-head">
              <Check />{$localeStore.startsWith('zh') ? '快捷待办（与学生端同步）' : 'Quick Todos (synced with Home)'}
              <button onclick={() => (showTodoPanel = false)}><X /></button>
            </div>
            <div style="padding:12px 16px;display:grid;gap:8px;">
              <form style="display:flex;gap:8px;" onsubmit={(e) => { e.preventDefault(); addQuickTodo(); }}>
                <input style="flex:1;border:1px solid #d9dce2;border-radius:8px;padding:6px 10px;font-size:13.5px;" bind:value={quickTodo} placeholder={$t.task} />
                <button class="solid" type="submit" disabled={!quickTodo.trim()}>{$t.create}</button>
              </form>
              {#each study.tasks.slice(0, 6) as item, idx}
                <label style="display:flex;align-items:center;gap:8px;font-size:14px;cursor:pointer;">
                  <input type="checkbox" checked={item.done} onchange={() => (study.tasks[idx]!.done = !item.done)} />
                  <span style={item.done ? 'text-decoration:line-through;color:#667085;' : ''}>{item.text}</span>
                </label>
              {:else}
                <p class="muted">{$t.nothing}</p>
              {/each}
            </div>
          </div>
        {/if}

        {#if showStatsCard}
          <div class="example-box" role="status" aria-label="Local study snapshot">
            <div class="box-head">
              <Sparkles />{$localeStore.startsWith('zh') ? '本地学习快照（只读）' : 'Local Study Snapshot (read-only)'}
              <button onclick={() => (showStatsCard = false)}><X /></button>
            </div>
            <p style="font-size:14px;">
              {$localeStore.startsWith('zh')
                ? `待办 ${study.tasks.filter((x) => !x.done).length} 项 · 生词 ${study.words.length} 个 · 学习计划 ${extSnapshot.plans.length} 个 · 写作草稿 ${extSnapshot.writingDrafts.length} 篇 · AT 余额 ${extSnapshot.atBalance.toLocaleString()}`
                : `Tasks: ${study.tasks.filter((x) => !x.done).length} · Words: ${study.words.length} · Plans: ${extSnapshot.plans.length} · Writing drafts: ${extSnapshot.writingDrafts.length} · AT: ${extSnapshot.atBalance.toLocaleString()}`}
            </p>
            <div class="next-actions" style="padding:0 19px 14px;margin:0;">
              <button class="stroke" onclick={() => navigate(links.words)}>{$t.words}<ArrowUpRight /></button>
              <button class="stroke" onclick={() => navigate(links.tasks)}>{$t.tasks}<ArrowUpRight /></button>
              <button class="stroke" onclick={() => navigate(links.mock)}>{$t.mock}<ArrowUpRight /></button>
            </div>
          </div>
        {/if}

        {#if pending}
          <div class="signature"><Mark />{$t.teacher}</div>
          {#if toolName}<p class="muted">{toolName}</p>{/if}
          {#if live}
            <TutorMarkdown content={live} streaming />
          {:else if !pendingApproval}
            <p class="text-body" role="status">{$t.waiting}</p>
          {/if}
        {:else if status}
          <div class="warning" role="alert">{status} <button onclick={() => send(true)}>{$t.retry}</button></div>
        {/if}
      </div>
    </div>
    <div class="compose-wrap">
      <div class="composer">
        {#if picker}
          <div class="popover">
            <button onclick={() => { picker = false; pickerFile?.click(); }}><FileText />{$t.upload}</button>
            <button onclick={() => { picker = false; showStatsCard = true; void scrollDown(); }}><Sparkles />{$localeStore.startsWith('zh') ? '查询学习数据' : 'Inspect study snapshot'}</button>
            <button onclick={() => { picker = false; showTodoPanel = true; void scrollDown(); }}><Check />{$localeStore.startsWith('zh') ? '快捷待办清单' : 'Quick todos'}</button>
            <button onclick={() => navigate(links.hub)}><ArrowUpRight />{$t.hub}</button>
          </div>
        {:else if mode}
          <div class="popover model-popover">
            <strong>{$t.mode}</strong>
            {#each selection?.models ?? [] as model (model.id)}
              <button disabled={!model.enabled || modelBusy} aria-pressed={selectedModel?.id === model.id}
                onclick={() => { if (selectedModel?.id === model.id) mode = false; else void loadModels(model.id); }}>
                <span>{model.name}</span>
                {#if !model.enabled}<small>{$t.modelDisabled}</small>
                {:else if selectedModel?.id === model.id}<Check />{/if}
              </button>
            {/each}
            {#if modelError}<button disabled={modelBusy} onclick={() => loadModels()}>{$t.retry}</button>{/if}
            <small>{$t.modelHint}</small>
          </div>
        {/if}
        <input type="file" hidden accept=".txt,.md" bind:this={pickerFile} onchange={attach} />
        <textarea class="field-frame-body" rows="1" bind:this={input} bind:value={draft} placeholder={$t.ask} aria-label={$t.ask}
          onkeydown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
              event.preventDefault();
              void send();
            }
          }}></textarea>
        <div class="toolbar">
          <button class="icon" aria-label={$t.add} title={$t.add} aria-expanded={picker} onclick={() => { picker = !picker; mode = false; }}>
            {#if picker}<X />{:else}<Plus />{/if}
          </button>
          <button class="agent" disabled={pending} onclick={() => { mode = !mode; picker = false; }} aria-expanded={mode}>
            <Sparkles /><span>{selectedModel?.name ?? (modelBusy ? $t.modelLoading : $t.chooseModel)}</span><ChevronDown />
          </button>
          <div class="context-usage" title={contextLabel}>
            <span>{$t.context} {contextMessages}/{contextLimit}</span>
            <progress aria-label={$t.context} aria-valuetext={contextLabel} value={contextMessages} max={contextLimit}></progress>
          </div>
          {#if lastTokens}<small class="token-usage">{$t.lastTokens} {lastTokens.toLocaleString()} tokens</small>{/if}
          {#if pending}
            <button class="send" aria-label={$t.stop} onclick={halt}><Square fill="currentColor" /></button>
          {:else}
            <button class="send" aria-label={$t.send} disabled={!canSend || !draft.trim()} onclick={() => send()}><ArrowUp /></button>
          {/if}
        </div>
      </div>
    </div>
    {#if notice}<div class="notice" role="status">{notice}</div>{/if}
  </main>
</div>
