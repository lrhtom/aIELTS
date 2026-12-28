<script lang="ts">
  import { onDestroy, onMount, tick } from 'svelte';
  import { loadTopics, selectPrompts, type Topic } from '../../site/catalog';
  import { ArrowLeft, Plus, Trash2 } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { siteText as s } from '../../i18n/site';
  import { navigate, routeStore } from '../../router';
  import { examText as t } from '../../i18n/SpeakingMock';
  import SpeakingConversation from './pages/SpeakingConversation.svelte';
  import { assessOral, assessmentInput, openPrompt, targetList } from './pages/SpeakingSession';
  import { runGenerateExerciseWorkflow } from '../../site/workflows';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, SpeakingMode, SpeakingPart, SpeakingSessionRecord, WorkflowRunMeta } from '../../site/types';

  let { ext = $bindable(), viewMode = 'config' }: { ext: ExtendedSiteState; viewMode?: 'config' | 'chat' } = $props();

  const modifierPool: { key: string; subs: string[] }[] = [
    { key: 'accent', subs: ['brummie', 'scouse', 'geordie', 'cockney'] },
    { key: 'crosstalk', subs: ['fast', 'interrupt', 'overlap'] },
    { key: 'noise', subs: ['pub', 'canteen', 'office', 'street'] },
    { key: 'audioquality', subs: ['phone', 'muffled', 'radio'] },
    { key: 'smalltalk', subs: [] },
  ];

  const defaultPrompts: Record<SpeakingPart, string[]> = {
    part1: ['What do you like most about the area where you live?', 'Do you prefer studying in the morning or at night?'],
    part2: ['Describe a quiet public place where you like to read or work. Say where it is, how often you visit, and why you like it.'],
    part3: ['Why do many large cities invest in public libraries even in the digital age?', 'How might urban design change how residents spend leisure time?'],
    full: [
      'Part 1: Tell me about your hometown.',
      'Part 2: Describe a useful piece of technology you use regularly.',
      'Part 3: How does technology affect face-to-face communication?',
    ],
  };

  const query = $derived($routeStore.query);
  let mode = $state<SpeakingMode>('exam');
  let part = $state<SpeakingPart>('part1');
  let scenario = $state('Airport check-in delay');
  let showSubtitles = $state(true);
  let voiceOnly = $state(false);
  let modifiers = $state<Record<string, string[]>>({});
  let topics = $state.raw<Topic[]>([]);
  let topicId = $state(0);
  const available = $derived(topics.filter((t) => part === 'full' ? t.part === 2 : part === 'part' + t.part));
  onMount(() => {
    if (viewMode === 'config') loadTopics().then((data) => { topics = data; }).catch(() => { errorMsg = $s.loadFailed; });
  });
  let vocabulary = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');
  let request: AbortController | undefined;
  const selectedId = $derived(query.bankId ?? query.id);
  const active = $derived(selectedId === undefined ? ext.speakingSessions[0] : ext.speakingSessions.find((item) => item.id === selectedId));
  const backTarget = $derived.by(() => {
    if (query.mockId) return { href: `/mock/${encodeURIComponent(query.mockId)}`, label: $s.backToMock };
    if (query.bankId) return { href: '/practice/ai/bank?skill=speaking', label: $s.backToBank };
    return { href: '/speaking', label: $s.backToConfig };
  });

  function toggleModifierSub(key: string, sub: string) {
    const current = modifiers[key] ?? [];
    const next = current.includes(sub) ? current.filter((x) => x !== sub) : [...current, sub];
    modifiers = { ...modifiers, [key]: next };
  }

  function toggleModifier(key: string) {
    if (key in modifiers) {
      const next = { ...modifiers };
      delete next[key];
      modifiers = next;
    } else {
      modifiers = { ...modifiers, [key]: [] };
    }
  }

  async function createSession() {
    const prompts = mode === 'scenario'
      ? [scenario.trim() || 'Everyday travel scenario']
      : mode === 'exam' ? selectPrompts(topics, part, topicId) : [...defaultPrompts.part1];
    if (!prompts.length) return;
    const rec: SpeakingSessionRecord = {
      id: crypto.randomUUID(),
      mode,
      part: mode === 'exam' ? part : 'part1',
      scenario: mode === 'scenario' ? scenario.trim() : '',
      modifiers: mode === 'scenario' ? $state.snapshot(modifiers) : {},
      targetWords: targetList(vocabulary),
      showSubtitles,
      voiceOnly,
      prompts,
      transcriptNotes: '',
      turns: [{ role: 'examiner', text: prompts[0]!, at: Date.now(), promptIndex: 0 }],
      feedback: '',
      createdAt: Date.now(),
      source: 'local',
    };
    ext.speakingSessions.unshift(rec);
    await tick();
    navigate(`/speaking/chat?id=${encodeURIComponent(rec.id)}`);
  }

  async function run(action: 'scenario' | 'followUp' | 'review') {
    if (busy) return;
    const session = active;
    if (action !== 'scenario' && !session) return;
    busy = true;
    errorMsg = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    const token = apiClient.getCsrfToken();
    const update = (meta: WorkflowRunMeta) => { wfMeta = meta; };
    try {
      if (action === 'review' && session) {
        const input = assessmentInput(session);
        const result = await assessOral(input.prompt, input.answer,
          token, signal, update, ext.aiRetryLimit);
        signal.throwIfAborted();
        if (!result.data || active !== session) { errorMsg = $t.failure; return; }
        session.feedback = result.data;
        await tick();
        navigate('/speaking/analysis?' + (query.bankId ? 'bankId=' : 'id=') + encodeURIComponent(session.id));
      } else {
        const random = action === 'scenario';
        const topic = random ? 'Everyday English role-play scenario' : session?.prompts.at(-1) ?? '';
        const config = random ? { mode: 'scenario', targetWords: targetList(vocabulary) } : {
          mode: 'chat', modifiers: session?.modifiers, scenario: session?.scenario,
          targetWords: session?.targetWords, history: session?.turns.slice(-6).map(({ role, text }) => ({ role, text })),
        };
        const result = await runGenerateExerciseWorkflow('speaking', topic.slice(0, 200),
          config, token, signal, update, ext.aiRetryLimit);
        signal.throwIfAborted();
        if (!result.data) { errorMsg = $t.failure; return; }
        if (random) scenario = result.data.prompt;
        else if (session && session === active) {
          session.prompts.push(result.data.prompt);
          session.source = 'workflow';
          openPrompt(session, session.prompts.length - 1);
        }
      }
    } catch {
      if (!request.signal.aborted) errorMsg = $t.failure;
    } finally {
      busy = false;
    }
  }

  onDestroy(() => request?.abort());
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      {#if viewMode === 'chat'}
        <button class="site-btn sm" style="margin-bottom:8px;" onclick={() => navigate(backTarget.href)}>
          <ArrowLeft size={14} />{backTarget.label}
        </button>
      {:else}
        <a class="site-btn sm" href="/practice/ai"><ArrowLeft size={14} />{$s.hub}</a>
      {/if}
      <h1>{viewMode === 'chat' ? $s.speakingChatTitle : $s.speakingConfigTitle}</h1>
      <p>{$s.speakingSubtitle}</p>
    </div>
    <div class="site-row">
      {#if viewMode === 'config' && active}
        <a class="site-btn sm" href={`/speaking/chat?id=${encodeURIComponent(active.id)}`}>{$s.openChat}</a>
      {/if}
      <span class="site-pill blue">{$s.workflowTag}</span>
    </div>
  </div>

  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
  <WorkflowPipelineBar meta={wfMeta} />

  {#if viewMode === 'config'}
    <div class="site-panel" style="display:grid;gap:12px;margin-bottom:16px;">
      <div class="site-row">
        <button class="site-btn sm" class:primary={mode === 'chat'} onclick={() => (mode = 'chat')}>{$s.spChat}</button>
        <button class="site-btn sm" class:primary={mode === 'scenario'} onclick={() => (mode = 'scenario')}>{$s.spScenario}</button>
        <button class="site-btn sm" class:primary={mode === 'exam'} onclick={() => (mode = 'exam')}>{$s.spExam}</button>
        <label class="site-row" style="font-size:13px;margin-left:auto;"><input type="checkbox" bind:checked={showSubtitles} />{$s.showSubtitles}</label>
        <label class="site-row" style="font-size:13px;"><input type="checkbox" bind:checked={voiceOnly} />{$s.voiceOnly}</label>
      </div>

      {#if mode === 'exam'}
        <div class="site-row">
          {#each (['part1', 'part2', 'part3', 'full'] as SpeakingPart[]) as p}
            <button class="site-btn sm" class:primary={part === p} onclick={() => { part = p; topicId = 0; }}>{p.toUpperCase()}</button>
          {/each}
        </div>
        <label class="site-field">
          <span>{$s.topicBank} · {available.length}</span>
          <select bind:value={topicId}>
            <option value={0}>{$s.randomTopic}</option>
            {#each available as topic (topic.id)}
              <option value={topic.id}>{topic.category} · {topic.title}</option>
            {/each}
          </select>
        </label>
      {:else if mode === 'scenario'}
        <label class="site-field"><span>{$s.spScenario}</span><textarea rows="3" maxlength="1500" disabled={busy} bind:value={scenario}></textarea></label>
        <div><button class="site-btn sm" disabled={busy} onclick={() => run('scenario')}>{$t.scenario} · Workflow</button></div>
        <div>
          <div class="site-note" style="margin-bottom:6px;">{$s.modifiersLabel}</div>
          <div class="site-row" style="margin-bottom:6px;">
            {#each modifierPool as mod}
              <button class="site-btn sm" class:primary={mod.key in modifiers} onclick={() => toggleModifier(mod.key)}>{mod.key}</button>
            {/each}
          </div>
          {#each modifierPool.filter((m) => m.key in modifiers && m.subs.length) as mod}
            <div class="site-row" style="margin-top:6px;">
              <span class="site-note">{mod.key}:</span>
              {#each mod.subs as sub}
                <button class="site-pill" class:blue={(modifiers[mod.key] ?? []).includes(sub)} onclick={() => toggleModifierSub(mod.key, sub)}>{sub}</button>
              {/each}
            </div>
          {/each}
        </div>
      {/if}

      <label class="site-field"><span>{$t.target}</span>
        <textarea rows="2" maxlength="1200" placeholder={$t.targetHint} bind:value={vocabulary}></textarea>
      </label>
      {#each ext.notebooks.filter((book) => book.entries.length) as book (book.id)}
        <div><button class="site-btn sm" onclick={() => vocabulary = targetList([vocabulary, ...book.entries.map((entry) => entry.word)].join(',')).join(', ')}>
          <Plus size={14} />{book.title}
        </button></div>
      {/each}
      <div><button class="site-btn primary sm" disabled={busy || (mode === 'exam' && !available.length) || (mode === 'scenario' && !scenario.trim())} onclick={createSession}><Plus size={14} />{$s.startSession}</button></div>
    </div>

    <div class="site-panel">
      <h2 style="font-size:14.5px;font-weight:650;margin-bottom:10px;">{$s.sessionHistory} ({ext.speakingSessions.length})</h2>
      <div class="site-list">
        {#each ext.speakingSessions as rec (rec.id)}
          <div class="site-list-row">
            <a style="text-align:left;flex:1;" href={`/speaking/chat?id=${encodeURIComponent(rec.id)}`}>
              <strong>{rec.mode} · {rec.part.toUpperCase()}</strong>
              <div class="site-note">{rec.prompts[0]}</div>
            </a>
            <div class="site-row">
              <a class="site-btn sm" href={`/speaking/summary?id=${encodeURIComponent(rec.id)}`}>{$s.summaryReport}</a>
              <button class="site-btn sm" aria-label={$s.delete} onclick={() => {
                if (!confirm($t.remove)) return;
                ext.speakingSessions = ext.speakingSessions.filter((x) => x.id !== rec.id);
                delete ext.bankFavorites['sp:' + rec.id];
                if (ext.bankTemplates.speaking === 'sp:' + rec.id) delete ext.bankTemplates.speaking;
              }}><Trash2 size={13} /></button>
            </div>
          </div>
        {:else}
          <div class="site-empty">{$s.noData}</div>
        {/each}
      </div>
    </div>
  {:else if active}
    {#key active.id}
      <SpeakingConversation session={active} {busy}>
        {#snippet children(locked)}
          {@const answered = active.turns.some((item) => item.role === 'candidate')}
          {#if active.mode !== 'exam'}
            <button class="site-btn sm" disabled={locked || !answered} onclick={() => run('followUp')}>{$t.followUp}</button>
          {/if}
          <button class="site-btn sm" disabled={locked || !answered} onclick={() => run('review')}>{$s.requestAssess}</button>
          <button class="site-btn sm primary" disabled={locked} onclick={() => navigate('/speaking/summary?' + (query.bankId ? 'bankId=' : 'id=') + encodeURIComponent(active.id))}>{$s.summaryReport}</button>
        {/snippet}
      </SpeakingConversation>
    {/key}
  {:else}
    <div class="site-panel" style="display:grid;gap:12px;">
      <p class="site-note">{$s.noActiveSession}</p>
      <a class="site-btn primary sm" style="width:fit-content;" href="/speaking">{$s.backToConfig}</a>
    </div>
  {/if}
</section>

<style>
  .site-list-row, .site-list-row a { min-width: 0; overflow-wrap: anywhere; }
  @media (max-width: 600px) {
    .site-list-row { flex-direction: column; align-items: start; }
  }
</style>
