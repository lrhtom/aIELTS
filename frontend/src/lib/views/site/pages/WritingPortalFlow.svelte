<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import {
    ArrowLeft, ArrowRight, BarChart3, BookOpen, Bot, Check, FileCheck2,
    Lightbulb, MessageSquare, PenLine, WandSparkles,
  } from '@lucide/svelte';
  import { apiClient } from '../../../api';
  import { siteText as s } from '../../../i18n/site';
  import { navigate, routeStore } from '../../../router';
  import { countWords } from '../../../site/storage';
  import { runAssessWorkflow } from '../../../site/workflows';
  import { writingText as w } from '../../../i18n/writing';
  import { writingPath } from '../../../site/bank';
  import { assessEssay, createWritingDraft, generateDrill, reviewChat, setLink, topics } from '../../../site/writingWorkflow';
  import WritingVisual from './WritingVisual.svelte';
  import WritingImage from './WritingImage.svelte';
  import WritingOptions from './WritingOptions.svelte';
  import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, WorkflowRunMeta, WritingTask1Type, WritingTask2Type } from '../../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();
  const path = $derived($routeStore.path);
  const query = $derived($routeStore.query);

  const node = $derived.by(() => {
    if (path === '/writing/task1') return 'task1_select';
    if (path === '/writing/task2') return 'task2_select';
    if (path === '/writing/task2/opinion') return 'task2_opinion';
    if (path === '/writing/chart/doing') return 'chart_doing';
    if (path === '/writing/task2/doing') return 'task2_doing';
    if (path === '/writing/task2/opinion-drill') return 'drill_config';
    if (path === '/writing/task2/opinion-drill/generating') return 'drill_generating';
    if (path === '/writing/task2/opinion-drill/doing') return 'drill_doing';
    if (path === '/writing/chat-config') return 'chat_config';
    if (path === '/writing/chat') return 'chat_doing';
    return 'hub';
  });

  let selectedT1 = $state<WritingTask1Type>('line');
  let selectedT2 = $state<WritingTask2Type>('opinion');
  let selectedTopic = $derived(query.topic ?? 'environment');
  let categories = $state<string[]>([]);
  let questionCount = $state(3);
  let chatTopic = $state('Should cities restrict private cars?');
  let instructions = $state('');
  let customName = $state('');
  let customDescription = $state('');
  let sample = $state(false);
  let processing = $state(false);
  let vocabulary = $state('');
  let chatImage = $state('');
  let wordSearch = $state('');

  let chatInput = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');
  const controller = new AbortController();
  onDestroy(() => controller.abort());

  function settings() {
    return {
      csrfToken: apiClient.getCsrfToken(), signal: controller.signal, maxRetries: ext.aiRetryLimit,
      onUpdate: (m: WorkflowRunMeta) => wfMeta = m,
    };
  }

  const t1Cards: { id: WritingTask1Type; label: string; desc: string }[] = $derived([
    { id: 'line', label: 'Line Chart', desc: 'Trends over time' },
    { id: 'bar', label: 'Bar Chart', desc: 'Category comparisons' },
    { id: 'pie', label: 'Pie Chart', desc: 'Proportions & shares' },
    { id: 'horizontal', label: 'Horizontal Bar', desc: 'Ranked comparisons' },
    { id: 'table', label: 'Table', desc: 'Numeric summary table' },
    { id: 'mixed', label: $w.mixed, desc: $w.mixedHint },
    { id: 'map', label: 'Map', desc: 'Before / after layout' },
    { id: 'flowchart', label: 'Flowchart', desc: 'Process stages' },
    { id: 'random', label: 'Random', desc: 'Draw one Task 1 type' },
  ]);
  const t2Main: { id: WritingTask2Type; label: string; desc: string }[] = [
    { id: 'opinion', label: 'Opinion Essay', desc: 'Agree, discuss, or advantages' },
    { id: 'report', label: 'Two-part / Report', desc: 'Causes & solutions' },
    { id: 'mixed', label: 'Mixed Essay', desc: 'Opinion + explanation' },
    { id: 'innovation', label: 'Innovation', desc: 'Open scenario prompt' },
    { id: 'random', label: 'Random', desc: 'Draw one Task 2 type' },
  ];
  const opinionSubs: { id: WritingTask2Type; label: string }[] = [
    { id: 'opinion_agree', label: 'Agree or Disagree' },
    { id: 'opinion_discuss', label: 'Discuss Both Views' },
    { id: 'opinion_advantages', label: 'Advantages vs Disadvantages' },
  ];


  const activeDraft = $derived.by(() => {
    const id = query.bankId ?? query.id;
    const kinds = node === 'chat_doing' ? ['chat'] : node === 'drill_doing' ? ['opinion_drill']
      : node === 'chart_doing' ? ['task1', 'full_t1'] : ['task2', 'full_t2'];
    return ext.writingDrafts.find((d) => (id === undefined || d.id === id) && kinds.includes(d.taskKind)) ?? null;
  });

  const chat = $derived(node === 'chat_doing' && activeDraft?.taskKind === 'chat' ? activeDraft : null);

  async function startChat() {
    if (!chatTopic.trim()) return;
    const id = crypto.randomUUID();
    const topic = chatTopic.trim();
    ext.writingDrafts.unshift({
      id, taskKind: 'chat', subType: 'opinion', topic, prompt: topic,
      chatVocabulary: [...new Set(vocabulary.split(/[,，\n]/).map((v) => v.trim()).filter(Boolean))],
      response: '', chatTurns: [], updatedAt: Date.now(), submittedAt: null, feedback: '', source: 'local',
    });
    await tick();
    navigate('/writing/chat?id=' + id);
  }

  const words = $derived.by(() => {
    if (!chat) return [];
    const body = chat.response.toLowerCase();
    return (chat.chatVocabulary ?? []).filter((word) => word.toLowerCase().includes(wordSearch.trim().toLowerCase()))
      .map((word) => ({ word, count: body.split(word.toLowerCase()).length - 1 }));
  });

  async function reviewPoint(summarize = false) {
    const current = chat;
    if (!current || busy || processing) return;
    const turns = current.chatTurns ??= [];
    if (!summarize && (chatInput.trim() || chatImage)) {
      turns.push({ role: 'user', text: chatInput.trim(), imageBase64: chatImage || undefined });
      chatInput = '';
      chatImage = '';
      current.chatSummary = '';
      current.response = turns.filter((t) => t.role === 'user').map((t) => t.text).join('\n\n');
      current.updatedAt = Date.now();
    }
    const last = turns.at(-1);
    if (!summarize && last?.role !== 'user') return;
    busy = true;
    errorMsg = '';
    try {
      const result = await reviewChat(current, summarize, settings());
      if (controller.signal.aborted || current !== chat) return;
      if (result.ok && result.data) {
        if (summarize) current.chatSummary = result.data;
        else turns.push({ role: 'tutor', text: result.data });
        current.updatedAt = Date.now();
      } else {
        errorMsg = $w.error;
      }
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }

  async function startTask(task: Parameters<typeof createWritingDraft>[0]) {
    if (busy) return;
    const origin = path;
    busy = true;
    wfMeta = null;
    errorMsg = '';
    try {
      const topic = task.kind === 'task1' ? 'Task 1' : selectedTopic;
      const draft = await createWritingDraft(task, topic, instructions.trim(), sample ? null : settings());
      if (!draft) throw new Error('Incomplete exercise');
      if (controller.signal.aborted || origin !== path) return;
      if (customName.trim()) draft.topic = customName.trim();
      if (customDescription.trim()) draft.customDescription = customDescription.trim();
      ext.writingDrafts.unshift(draft);
      await tick();
      if (!controller.signal.aborted) navigate(writingPath(draft, true, false));
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }

  const correctionLink = $derived('/writing/correction?' + (query.bankId ? 'bankId=' : 'id=') + encodeURIComponent(activeDraft?.id ?? ''));
  const drill = $derived(activeDraft?.taskKind === 'opinion_drill' ? activeDraft : null);
  const drillAnswers = $derived(drill?.drillAnswers ?? []);
  const drillStep = $derived(drillAnswers.length);

  async function startDrill() {
    if (busy || !Number.isInteger(questionCount) || questionCount < 1 || questionCount > 10) return;
    const id = crypto.randomUUID();
    const origin = path;
    const topic = categories.join(', ') || 'all';
    busy = true;
    errorMsg = '';
    wfMeta = null;
    try {
      const questions = await generateDrill(questionCount, categories, instructions.trim(), sample ? null : settings());
      if (controller.signal.aborted || path !== origin) return;
      if (!questions) throw new Error('Incomplete questions');
      ext.writingDrafts.unshift({
        id, taskKind: 'opinion_drill', subType: 'opinion_drill', topic,
        prompt: 'Opinion Drill · ' + topic, drillQuestions: questions, drillAnswers: [], response: '',
        updatedAt: Date.now(), submittedAt: null, feedback: '', source: sample ? 'local' : 'workflow',
      });
      await tick();
      if (!controller.signal.aborted) navigate('/writing/task2/opinion-drill/doing?id=' + id);
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }

  async function saveDrill(prompt: string, total: number, assess: boolean) {
    const current = drill;
    const answer = current?.drillInput?.trim();
    if (!current || !answer || busy) return;
    busy = true;
    errorMsg = '';
    try {
      let feedback: string | undefined;
      if (assess) {
        const result = await runAssessWorkflow('writing', { prompt }, answer, apiClient.getCsrfToken(), controller.signal,
          (meta) => wfMeta = meta, ext.aiRetryLimit);
        if (controller.signal.aborted || drill !== current) return;
        if (!result.ok || !result.data) throw new Error('Assessment unavailable');
        feedback = result.data;
      }
      current.drillAnswers = [...drillAnswers, { prompt, answer, feedback }];
      current.response = current.drillAnswers.map((item) => item.answer).join('\n\n');
      current.updatedAt = Date.now();
      if (current.drillAnswers.length === total) current.submittedAt = current.updatedAt;
      current.drillInput = '';
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }

  function backToFromDoing() {
    if (query.mockId) return navigate(`/mock/${encodeURIComponent(query.mockId)}`);
    if (query.bankId) return navigate('/practice/ai/bank?skill=writing');
    const set = setLink(activeDraft);
    if (set) return navigate(set);
    return navigate(node === 'chart_doing' ? '/writing/task1' : '/writing/task2');
  }

  async function submitToCorrection() {
    const draft = activeDraft;
    if (!draft || !draft.response.trim() || busy || processing) return;
    busy = true;
    errorMsg = '';
    try {
      const res = await assessEssay(draft, settings());
      if (controller.signal.aborted || draft !== activeDraft) return;
      if (!res.ok || !res.data) throw new Error('Assessment unavailable');
      draft.feedback = res.data;
      draft.submittedAt = Date.now();
      await tick();
      if (!controller.signal.aborted) navigate(correctionLink);
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }

  async function reviewDrill() {
    const item = drill;
    if (!item || busy) return;
    busy = true;
    errorMsg = '';
    try {
      const result = await runAssessWorkflow('writing', {
        prompt: item.prompt,
        passage: drillAnswers.map((entry) => entry.prompt).join('\n'),
      }, item.response, apiClient.getCsrfToken(), controller.signal, (meta) => wfMeta = meta, ext.aiRetryLimit);
      if (controller.signal.aborted || item !== drill) return;
      if (!result.ok || !result.data) throw new Error('Assessment unavailable');
      item.drillFeedback = result.data;
      item.updatedAt = Date.now();
    } catch {
      if (!controller.signal.aborted) errorMsg = $w.error;
    } finally {
      busy = false;
    }
  }
</script>

{#snippet generation()}
  {#if node !== 'drill_config' && node !== 'drill_generating'}
    <div class="site-grid-2">
      <label class="site-field"><span>{$w.questionName}</span>
        <input maxlength="80" disabled={busy} bind:value={customName} />
      </label>
      <label class="site-field"><span>{$w.questionNotes}</span>
        <textarea rows="2" maxlength="300" disabled={busy} bind:value={customDescription}></textarea>
      </label>
    </div>
  {/if}
  <WritingOptions bind:sample bind:instructions disabled={busy} />
  <WorkflowPipelineBar meta={wfMeta} />
  {#if errorMsg}<p class="site-alert error" role="alert">{errorMsg}</p>{/if}
{/snippet}

<section class="site-page">
  {#if node === 'hub'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href="/practice/ai"><ArrowLeft size={14} />{$s.hub}</a>
        <h1>{$s.writing}</h1>
        <p>{$s.writingSubtitle}</p>
      </div>
      <a class="site-btn sm" href="/practice/ai/bank?skill=writing">{$s.collection}</a>
    </div>
    <div class="site-grid-3">
      <a class="entry-card" href="/writing/task1"><BarChart3 size={20} class="blue-ic" /><strong>Task 1 · Visuals</strong><small>Charts, maps, flowcharts &amp; tables</small></a>
      <a class="entry-card" href="/writing/task2"><PenLine size={20} class="blue-ic" /><strong>Task 2 · Essays</strong><small>Opinion, report, mixed &amp; innovation</small></a>
      <a class="entry-card" href="/writing/full"><BookOpen size={20} class="blue-ic" /><strong>{$s.tabFullSet}</strong><small>Task 1 + Task 2 paired hub</small></a>
      <a class="entry-card" href="/writing/task2/opinion-drill"><Lightbulb size={20} class="blue-ic" /><strong>Opinion Drill</strong><small>Step-by-step argument practice</small></a>
      <a class="entry-card" href="/writing/chat-config"><MessageSquare size={20} class="blue-ic" /><strong>{$s.tabChat}</strong><small>Interactive argument drafting</small></a>
      <a class="entry-card" href="/writing/ai-teachers"><Bot size={20} class="blue-ic" /><strong>{$s.tabLessons}</strong><small>Correction, lessons &amp; records</small></a>
    </div>

  {:else if node === 'task1_select'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href="/writing"><ArrowLeft size={14} />{$s.writing}</a>
        <h1>{$s.tabTask1}</h1>
      </div>
    </div>
    <div class="site-grid-4" style="margin-bottom:16px;">
      {#each t1Cards as c}
        <button class="entry-card" disabled={busy} class:chosen={selectedT1 === c.id} onclick={() => (selectedT1 = c.id)}>
          <strong>{c.label}</strong><small>{c.desc}</small>
        </button>
      {/each}
    </div>
    {@render generation()}
    <button class="site-btn primary" disabled={busy} onclick={() => startTask({ kind: 'task1', subType: selectedT1 })}>{$s.startTask1Btn}<ArrowRight size={15} /></button>

  {:else if node === 'task2_select'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href="/writing"><ArrowLeft size={14} />{$s.writing}</a>
        <h1>{$s.tabTask2}</h1>
      </div>
    </div>
    <div class="site-grid-3" style="margin-bottom:14px;">
      {#each t2Main as c}
        <button class="entry-card" disabled={busy} class:chosen={selectedT2 === c.id} onclick={() => (selectedT2 = c.id)}>
          <strong>{c.label}</strong><small>{c.desc}</small>
        </button>
      {/each}
    </div>
    <div class="site-row" style="margin-bottom:16px;">
      {#each topics as tp}
        <button class="site-btn sm" disabled={busy} class:primary={selectedTopic === tp} onclick={() => (selectedTopic = tp)}>{tp}</button>
      {/each}
    </div>
    {#if selectedT2 !== 'opinion'}{@render generation()}{/if}
    <button class="site-btn primary" disabled={busy} onclick={() => {
      if (selectedT2 === 'opinion') navigate(`/writing/task2/opinion?topic=${encodeURIComponent(selectedTopic)}`);
      else void startTask({ kind: 'task2', subType: selectedT2 });
    }}>{$s.startTask2Next}<ArrowRight size={15} /></button>

  {:else if node === 'task2_opinion'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href={`/writing/task2?topic=${encodeURIComponent(query.topic ?? selectedTopic)}`}><ArrowLeft size={14} />Task 2</a>
        <h1>{$s.essayType}</h1>
      </div>
    </div>
    {@render generation()}
    <div class="site-grid-3">
      {#each opinionSubs as sub}
        <button class="entry-card" disabled={busy} onclick={() => startTask({ kind: 'task2', subType: sub.id })}>
          <strong>{sub.label}</strong><small>{query.topic ?? selectedTopic}</small>
        </button>
      {/each}
    </div>

  {:else if node === 'chart_doing' || node === 'task2_doing'}
    <div class="site-head">
      <div>
        <button class="site-btn sm" style="margin-bottom:8px;" onclick={backToFromDoing}><ArrowLeft size={14} />{$s.back}</button>
        <h1>{node === 'chart_doing' ? 'Task 1' : 'Task 2'}</h1>
      </div>
      {#if activeDraft}
        <a class="site-btn sm" href={correctionLink}><FileCheck2 size={14} />{$s.openCorrectionPage}</a>
      {/if}
    </div>
    {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
    <WorkflowPipelineBar meta={wfMeta} />
    {#if activeDraft}
      <div class="essay-split">
      <article class="site-panel">
        <strong>{$s.essayPrompt}</strong>
        <div class="site-row"><span class="site-pill blue">{activeDraft.subType}</span><span class="site-note">{activeDraft.topic}</span></div>
        {#if activeDraft.customDescription}<p class="site-note">{activeDraft.customDescription}</p>{/if}
        <p style="font-size:15px;line-height:1.75;">{activeDraft.prompt}</p>
        <WritingVisual draft={activeDraft} />
        {#if node === 'chart_doing'}
          <WritingImage value={activeDraft.imageBase64} disabled={busy} bind:processing update={(image) => {
            activeDraft.imageBase64 = image || undefined;
            activeDraft.feedback = '';
            activeDraft.submittedAt = null;
            activeDraft.updatedAt = Date.now();
          }} />
        {/if}
      </article>
      <div class="site-panel">
        <strong>{$s.essayBody}</strong>
        <textarea class="editor" rows="12" bind:value={activeDraft.response} disabled={busy} oninput={() => {
          activeDraft.updatedAt = Date.now();
          activeDraft.submittedAt = null;
          activeDraft.feedback = '';
        }} placeholder={$s.essayBody}></textarea>
        <div class="site-row" style="gap:12px;">
          <progress
            style="flex:1;height:7px;accent-color:#2563d9;"
            max={node === 'chart_doing' ? 150 : 250}
            value={Math.min(countWords(activeDraft.response), node === 'chart_doing' ? 150 : 250)}
          ></progress>
          <span class="site-note">{countWords(activeDraft.response)} / {node === 'chart_doing' ? 150 : 250} {$s.wordCounter}</span>
        </div>
        <div class="site-row" style="justify-content:space-between;">
          <span class="site-note">{node === 'chart_doing' ? $s.minWords150 : $s.minWords250}</span>
          <button class="site-btn primary" disabled={busy || processing || !activeDraft.response.trim()} onclick={submitToCorrection}>
            <WandSparkles size={15} />{$s.submitToCorrection}
          </button>
        </div>
      </div>
      </div>
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/if}

  {:else if node === 'drill_config' || node === 'drill_generating'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href="/writing"><ArrowLeft size={14} />{$s.writing}</a>
        <h1>Opinion Drill · {$s.configPanel}</h1>
      </div>
    </div>
    <div class="site-panel" style="display:grid;gap:14px;max-width:720px;">
      <label class="site-field"><span>{$w.drillCount}</span>
        <input type="number" min="1" max="10" step="1" disabled={busy} bind:value={questionCount} />
      </label>
      <fieldset>
        <legend class="site-note">{$w.drillCategories}</legend>
        <div class="site-row">
          {#each topics.slice(1) as topic}
            <button class="site-btn sm" class:primary={categories.includes(topic)} aria-pressed={categories.includes(topic)}
              disabled={busy} onclick={() => categories = categories.includes(topic) ? categories.filter((v) => v !== topic) : [...categories, topic]}>{topic}</button>
          {/each}
        </div>
      </fieldset>
      {@render generation()}
      <button class="site-btn primary" disabled={busy || !Number.isInteger(questionCount) || questionCount < 1 || questionCount > 10} onclick={startDrill}>
        {$s.startOpinionDrill}<ArrowRight size={15} />
      </button>
    </div>

  {:else if node === 'drill_doing' && drill}
    {@const qs = drill.drillQuestions ?? [
      `State a clear thesis on ${drill.topic} in 1–2 sentences.`,
      `Write one developed supporting argument with a concrete example about ${drill.topic}.`,
      `Write one counter-argument and a short rebuttal for ${drill.topic}.`,
    ]}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href={query.bankId ? '/practice/ai/bank?skill=writing' : '/writing/task2/opinion-drill'}><ArrowLeft size={14} />{query.bankId ? $s.backToBank : $s.backToSetup}</a>
        <h1>Opinion Drill · {Math.min(drillStep + 1, qs.length)} / {qs.length}</h1>
      </div>
    </div>
    <div class="site-panel" style="display:grid;gap:12px;">
      {#if drillStep < qs.length}
        <p style="font-size:15px;">{qs[drillStep]}</p>
        <textarea class="editor" rows="5" disabled={busy} bind:value={drill.drillInput}></textarea>
        <div class="site-row">
          <span class="site-note">{countWords(drill.drillInput ?? '')} {$s.wordCounter}</span>
          <button class="site-btn primary sm" disabled={busy || !drill.drillInput?.trim()} onclick={() => saveDrill(qs[drillStep]!, qs.length, true)}>{$w.reviewDrill}</button>
          <button class="site-btn sm" disabled={busy || !drill.drillInput?.trim()} onclick={() => saveDrill(qs[drillStep]!, qs.length, false)}><Check size={14} />{$s.saveAndNext}</button>
        </div>
      {/if}
      <WorkflowPipelineBar meta={wfMeta} />
      {#if errorMsg}<p class="site-alert error" role="alert">{errorMsg}</p>{/if}
      {#each drillAnswers as item, idx}
        <div class="site-list-row" style="display:grid;gap:6px;">
          <strong>#{idx + 1} · {item.prompt}</strong><p class="site-note">{item.answer}</p>
          {#if item.feedback}<p style="white-space:pre-wrap;">{item.feedback}</p>{/if}
        </div>
      {/each}
      {#if drillStep === qs.length}
        {#if drill.drillFeedback}<div class="site-alert info" style="white-space:pre-wrap;">{drill.drillFeedback}</div>{/if}
        <button class="site-btn primary sm" disabled={busy} onclick={reviewDrill}>{$w.reviewDrill}</button>
        <button class="site-btn sm" disabled={busy} style="width:fit-content;" onclick={() => { drill.drillFeedback = ''; drill.drillAnswers = []; drill.response = ''; drill.submittedAt = null; }}>{$s.resetAttempt}</button>
      {/if}
    </div>

  {:else if node === 'drill_doing'}
    <a class="site-btn sm" href="/practice/ai/bank?skill=writing">{$s.backToBank}</a>
    <div class="site-empty">{$s.noData}</div>
  {:else if node === 'chat_config'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href="/writing"><ArrowLeft size={14} />{$s.writing}</a>
        <h1>{$s.tabChat} · {$s.configPanel}</h1>
      </div>
    </div>
    <div class="site-panel" style="display:grid;gap:12px;max-width:560px;">
      <label class="site-field"><span>{$s.topic}</span><input bind:value={chatTopic} /></label>
      <label class="site-field"><span>{$s.importPlanVocab}</span>
        <select onchange={(event) => {
          const plan = ext.plans.find((item) => item.id === event.currentTarget.value);
          if (plan) vocabulary = [vocabulary, ...plan.words.map((entry) => entry.word)].filter(Boolean).join('\n');
          event.currentTarget.value = '';
        }}>
          <option value="">—</option>
          {#each ext.plans as plan}<option value={plan.id}>{plan.name}</option>{/each}
        </select>
      </label>
      <label class="site-field"><span>{$s.customVocab}</span><textarea rows="4" bind:value={vocabulary} placeholder={$w.chatHelp}></textarea></label>
      <button class="site-btn primary" disabled={!chatTopic.trim()} onclick={startChat}>
        {$s.openChatBtn}<ArrowRight size={15} />
      </button>
    </div>

  {:else if node === 'chat_doing'}
    <div class="site-head">
      <div>
        <a class="site-btn sm" style="margin-bottom:8px;" href="/writing/chat-config"><ArrowLeft size={14} />{$s.backToSetup}</a>
        <h1>{$s.tabChat}</h1>
      </div>
    </div>
    {#if chat}
      <div class="site-panel" style="display:grid;gap:12px;overflow-wrap:anywhere;">
        <strong>{chat.prompt}</strong>
        {#if chat.chatVocabulary?.length}
          <label class="site-field"><span>{$s.customVocab}</span><input type="search" bind:value={wordSearch} placeholder={$w.chatSearch} /></label>
          <div class="site-row">{#each words as entry}<span class="site-pill" class:green={entry.count > 0}>{entry.word} · {entry.count}</span>{/each}</div>
        {/if}
        <p class="site-note">{$s.chatInstruction}</p>
        {#each chat.chatTurns ?? [] as turn}
          <div class="site-list-row" style="display:grid;gap:4px;">
            <span class="site-pill" class:blue={turn.role === 'tutor'}>{turn.role}</span>
            <p style="white-space:pre-wrap;">{turn.text}</p>
            {#if turn.imageBase64?.startsWith('data:image/jpeg;base64,')}
              <img src={turn.imageBase64} alt={$s.uploadRefImage} style="max-width:100%;max-height:320px;" />
            {/if}
          </div>
        {/each}
        <WorkflowPipelineBar meta={wfMeta} />
        {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
        {#if chat.chatSummary}<p class="site-alert info" style="white-space:pre-wrap;">{chat.chatSummary}</p>{/if}
        <label class="site-field"><span>{$s.chatPoint}</span><textarea rows="4" disabled={busy} bind:value={chatInput}
          onkeydown={(event) => { if (event.ctrlKey && event.key === 'Enter') void reviewPoint(); }}></textarea></label>
        <WritingImage value={chatImage} bind:processing update={(value) => chatImage = value} disabled={busy} />
        <div class="site-row">
          <button class="site-btn primary sm" disabled={busy || processing || (!chatImage && !chatInput.trim() && chat.chatTurns?.at(-1)?.role !== 'user')} onclick={() => reviewPoint()}>
            <WandSparkles size={14} />{$s.chatReview}
          </button>
          <button class="site-btn sm" disabled={busy || processing || !chat.chatTurns?.length} onclick={() => reviewPoint(true)}>{$w.chatSummary}</button>
          <button class="site-btn sm" disabled={busy || !chat.chatTurns?.length} onclick={() => {
            if (!confirm($s.confirmDelete)) return;
            chat.chatTurns = [];
            chat.chatSummary = '';
            chat.response = '';
            chat.updatedAt = Date.now();
            wfMeta = null;
            errorMsg = '';
          }}>{$w.chatClear}</button>
        </div>
      </div>
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/if}
  {/if}
</section>

<style>
  .entry-card {
    display: grid;
    gap: 6px;
    text-align: left;
    padding: 16px 18px;
    border: 1px solid #e7e8eb;
    border-radius: 12px;
    background: #fff;
    color: #18181b;
  }
  .entry-card:hover { background: #f7f9fc; border-color: #c9d6ef; }
  .entry-card.chosen { border-color: #2563d9; background: #eff4ff; }
  .entry-card small { color: #667085; font-size: 12.5px; }
  .entry-card :global(.blue-ic) { color: #2563d9; }
  .editor { border: 1px solid #d9dce2; border-radius: 9px; padding: 10px 12px; font-size: 14.5px; line-height: 1.75; width: 100%; resize: vertical; }
  .essay-split > * { min-width:0; }
  .essay-split article { display:grid; align-content:start; gap:14px; }
</style>
