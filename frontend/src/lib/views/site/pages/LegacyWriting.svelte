<script lang="ts">
  import { sessionFetch } from '../../../api/session-fetch';
  import { ArrowLeft, Star, ChevronLeft, ChevronRight } from '@lucide/svelte';
  import { writingText as w } from '../../../i18n/writing';
  import type { WritingTaskDraft } from '../../../site/types';
  import WritingOutline from './WritingOutline.svelte';
  import WritingReport from './WritingReport.svelte';
  import { authStore } from '../../../auth';
  import { routeStore } from '../../../router';
  import { siteText as s } from '../../../i18n/site';

  type RecordItem = {
    id: number;
    title: string;
    task: 'task1' | 'task2';
    favorite: boolean;
    created_at: string;
    service_type: 'correction' | 'task1_teacher' | 'task2_teacher';
    content?: Record<string, unknown>;
  };

  let { kind, favorites, hasLocal, service, term }: {
    kind: 'all' | 'task1' | 'task2';
    favorites: boolean;
    hasLocal: boolean;
    service: 'all' | 'lesson' | 'correction';
    term: string;
  } = $props();
  const id = $derived($routeStore.query.legacy);
  let items = $state<RecordItem[]>([]);
  let failed = $state(false);
  let loading = $state(false);
  let retry = $state(0);
  const filtered = $derived(items.filter((item) =>
    (kind === 'all' || item.task === kind) && (!favorites || item.favorite)
      && (service === 'all' || (service === 'correction') === (item.service_type === 'correction'))
      && item.title.toLowerCase().includes(term),
  ));

  const content = $derived(items[0]?.content);
  const essay = $derived.by((): WritingTaskDraft | null => {
    const item = items[0];
    if (!item || item.service_type !== 'correction' || !content || !content.result) return null;
    return {
      id: String(item.id), topic: item.title, taskKind: item.task, subType: 'manual',
      prompt: String(content.prompt ?? ''), response: String(content.text ?? ''),
      feedback: typeof content.result === 'string' ? content.result : JSON.stringify(content.result),
      updatedAt: Date.parse(item.created_at), submittedAt: null, source: 'workflow',
    };
  });
  function object(value: unknown): Record<string, unknown> {
    return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  }
  const parts = $derived.by(() => {
    const list: { label: string; value?: unknown; outline?: string[] }[] = [];
    const add = (label: string, value: unknown) => {
      if (value != null && value !== '') list.push({ label, value });
    };
    const first = object(content?.part1);
    const second = object(content?.part2);
    const last = object(content?.part3);
    add($w.analysis, first.question_analysis);
    add($w.structure, first.structure);
    if (!first.question_analysis && !first.structure) add($w.outline, content?.part1);

    add($w.opening, second.opening);
    add($w.overview, second.intro_overview);
    add($w.arguments, second.arguments ?? second.body_paragraphs);
    add($w.closing, second.closing);
    if (!second.opening && !second.intro_overview && !second.arguments && !second.body_paragraphs && !second.closing) {
      add($w.paragraphs, content?.part2);
    }

    add($w.template, last.template_analysis ?? last.template_analysis_en);
    const paragraphs = object(first.structure).paragraphs;
    if (Array.isArray(paragraphs) && items[0]?.task === 'task2') {
      const outline = paragraphs.map((entry) => {
        const row = object(entry);
        return [row.name_en, row.name_zh, row.content_guide_en, row.content_guide_zh]
          .filter((part) => typeof part === 'string' && part.trim()).join('\n');
      }).filter(Boolean);
      if (outline.length) list.push({ label: $w.logic, outline });
    }
    const summary = Object.fromEntries(Object.entries(last).filter(([key, value]) =>
      !['template_analysis', 'template_analysis_en'].includes(key) && value != null && value !== ''));
    if (Object.keys(summary).length) add($w.sampleEssay, summary);
    else if (!Object.keys(last).length) add($w.sampleEssay, content?.part3);
    return list;
  });
  let current = $derived(parts.length ? 0 : -1);
  let topicOpen = $state(false);

  $effect(() => {
    const user = $authStore.user?.id;
    const requested = id;
    void retry;
    items = [];
    loading = false;
    failed = false;
    if (!user) return;
    const controller = new AbortController();
    const { signal } = controller;
    loading = true;
    async function load() {
      try {
        if (requested !== undefined && !/^[1-9]\d*$/.test(requested)) throw new Error('Invalid record');
        const url = '/api/v1/writing/history' + (requested ? '/' + requested : '');
        const response = await sessionFetch(url, { signal, cache: 'no-store', credentials: 'same-origin', redirect: 'error' });
        if (!response.ok) throw new Error('History unavailable');
        const data = await response.json();
        const list = requested ? [data] : data.records;
        if (!Array.isArray(list) || !list.every((v) => Number.isSafeInteger(v?.id))
            || (requested && (String(data.id) !== requested || !data.content))) throw new Error('Invalid history');
        if (!signal.aborted && $authStore.user?.id === user) items = list;
      } catch {
        if (!signal.aborted) failed = true;
      } finally {
        if (!signal.aborted) loading = false;
      }
    }
    void load();
    return () => controller.abort();
  });

  function heading(key: string) {
    if (key === 'text') return $s.essayBody;
    if (key === 'prompt') return $s.essayPrompt;
    if (key === 'topic') return $s.topic;
    if (key === 'result') return $s.writingCorrection;
    if (key === 'original_topic') return $s.essayPrompt;
    if (key === 'synonymsMap') return $s.corrTabVocab;
    return key.replaceAll('_', ' ');
  }
</script>

{#snippet block(value: unknown)}
  {#if Array.isArray(value)}
    <ol>{#each value as child}<li>{@render block(child)}</li>{/each}</ol>
  {:else if value && typeof value === 'object'}
    {#each Object.entries(value) as [key, child]}
      {#if child != null && child !== '' && key !== 'task_type'}
        <div class="field"><strong>{heading(key)}</strong>{@render block(child)}</div>
      {/if}
    {/each}
  {:else}
    <p>{String(value ?? '')}</p>
  {/if}
{/snippet}

{#if id !== undefined}
  <a class="site-btn sm" href="/writing/ai-teachers/records"><ArrowLeft size={14} />{$s.writingRecordsTitle}</a>
{/if}
{#if loading}
  <p class="site-note" role="status">{$s.loading}</p>
{:else if failed}
  <div class="site-alert error" role="alert">{$s.historyFailed} <button class="site-btn sm" onclick={() => retry++}>{$s.retry}</button></div>
{:else if id !== undefined}
  {#if items[0] && $authStore.user}
    <div class="site-head">
      <div>
        <h1>{items[0].title}</h1>
        <span class="site-note">{items[0].created_at.slice(0, 10)}</span>
      </div>
      {#if parts.length}
        <div class="site-row">
          <button class="site-btn sm" aria-label={$s.lessonPrev} disabled={current <= 0} onclick={() => current--}><ChevronLeft size={16} /></button>
          <span aria-live="polite">{parts[current]?.label} · {current + 1} / {parts.length}</span>
          <button class="site-btn sm" aria-label={$s.lessonNext} disabled={current >= parts.length - 1} onclick={() => current++}><ChevronRight size={16} /></button>
        </div>
        <button class="site-btn sm" aria-expanded={topicOpen} onclick={() => topicOpen = !topicOpen}>{$s.lessonTopic}</button>
      {/if}
    </div>
    {#if essay}
      <WritingReport draft={essay} analysis>
        {#snippet actions()}
          {#if content?.synonymsMap}
            <details><summary>{$s.corrTabVocab}</summary>{@render block(content.synonymsMap)}</details>
          {/if}
        {/snippet}
      </WritingReport>
    {:else if parts.length}
      {@const section = parts[current]}
      <article class="site-panel lesson">
        {#if topicOpen}<p class="site-alert info">{String(content?.original_topic || content?.topic || items[0].title)}</p>{/if}
        <h2>{section?.label}</h2>
        {#if section?.outline}
          <WritingOutline title={String(content?.original_topic || content?.topic || items[0].title)} lines={section.outline} />
        {:else if section?.label === $w.sampleEssay}
          <div class="site-grid-2">
            <div>
              <strong>{$s.keyVocab}</strong>
              {@render block(object(section.value).section_summary ?? object(section.value).vocabulary)}
            </div>
            <div>
              <strong>{$s.lessonSample}</strong>
              {@render block(Object.fromEntries(Object.entries(object(section.value)).filter(([key]) => key !== 'section_summary' && key !== 'vocabulary')))}
            </div>
          </div>
        {:else}
          {@render block(section?.value)}
        {/if}
      </article>
    {:else}
      <article class="site-panel">{@render block(content)}</article>
    {/if}
  {:else}
    <div class="site-empty">{$s.noData}</div>
  {/if}
{:else if filtered.length && $authStore.user}
  <h2>{$s.pastWriting}</h2>
  <div class="site-list">
    {#each filtered as item (item.id)}
      <a class="site-list-row" href={'/writing/ai-teachers/records?legacy=' + item.id}>
        <div>
          <strong>{item.title}</strong>
          {#if item.favorite}<Star size={13} fill="#d97706" />{/if}
          <div class="site-note">{item.created_at.slice(0, 10)} · {item.task === 'task1' ? 'Task 1' : 'Task 2'} · {item.service_type === 'correction' ? $s.writingCorrection : $s.tabLessons}</div>
        </div>
        <span class="site-pill blue">{$s.recordDetail}</span>
      </a>
    {/each}
  </div>
{:else if !hasLocal}
  <div class="site-empty">{$s.noData}</div>
{/if}

<style>
  .lesson { width:min(100%, 840px); margin:24px auto; }
  .lesson > h2 { font-size:22px; }
  article, a { overflow-wrap: anywhere; }
  .field { margin-top: 14px; line-height: 1.75; }
  .field .field { padding-left: 12px; border-left: 2px solid #e8edf5; }
  p { white-space: pre-wrap; }
  ol { padding-left: 22px; list-style: decimal; }
</style>
