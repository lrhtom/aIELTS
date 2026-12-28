<script lang="ts">
  import type { Snippet } from 'svelte';
  import { siteText as s } from '../../../i18n/site';
  import { writingText as w } from '../../../i18n/writing';
  import { readReport, annotate } from '../../../site/writingReport';
  import type { WritingTaskDraft } from '../../../site/types';
  import WritingVisual from './WritingVisual.svelte';

  let { draft, analysis, actions }: { draft: WritingTaskDraft; analysis: boolean; actions?: Snippet } = $props();
  const report = $derived(readReport(draft.feedback, ['task1', 'full_t1'].includes(draft.taskKind)));
  const tabs = $derived([
    { id: 'sentence', label: $s.corrTabSentence, present: !!(report.sentence.length || report.summary) },
    { id: 'vocab', label: $s.corrTabVocab, present: !!report.vocab.length },
    { id: 'improved', label: $s.corrTabImproved, present: !!report.improved.en },
    { id: 'model', label: $s.corrTabModel, present: !!report.model.en },
    { id: 'stats', label: $s.corrTabStats, present: true },
  ] as const);
  let active = $derived<typeof tabs[number]['id']>(tabs.find((tab) => tab.present)!.id);
  let selected = $state(-1);
  let translated = $state(false);
  const corrections = $derived(active === 'sentence' || active === 'vocab' ? report[active] : []);
  const annotated = $derived(annotate(draft.response, analysis ? corrections : []));
  let panel = $state<HTMLElement>();
  function highlight(index: number) {
    selected = index;
    panel?.querySelectorAll('.change')[index]?.scrollIntoView({ block: 'nearest' });
  }

  const textStats = $derived.by(() => {
    const raw = draft?.response.trim() ?? '';
    if (!raw) return { words: 0, sentences: 0, paragraphs: 0, avgSentence: 0, ttr: 0 };
    const tokens = raw.toLowerCase().match(/[a-z]+(?:'[a-z]+)?/g) ?? [];
    const sentences = raw.split(/[.!?]+/).filter((part) => part.trim().length > 0).length || 1;
    const paragraphs = raw.split(/\n+/).filter((part) => part.trim().length > 0).length || 1;
    const unique = new Set(tokens).size;
    return {
      words: tokens.length,
      sentences,
      paragraphs,
      avgSentence: Number((tokens.length / sentences).toFixed(1)),
      ttr: tokens.length ? Math.round((unique / tokens.length) * 100) : 0,
    };
  });

</script>

<div class:correction-layout={analysis} class:site-grid-2={!analysis}>
  <article class="site-panel">
    <strong>{$s.promptAndEssay}</strong>
    <p class="site-note">{draft.prompt || $w.unspecified}</p>
    <WritingVisual {draft} />
    {#if draft.imageBase64?.startsWith('data:image/jpeg;base64,')}
      <img src={draft.imageBase64} alt={$s.uploadRefImage} />
    {/if}
    <div class="essay-box">{#each annotated as span}{#if span.index !== undefined}<button
      class="mark" class:focus={selected === span.index} onclick={() => highlight(span.index!)}
      >{span.text}</button>{:else}{span.text}{/if}{:else}{$s.noEssayYet}{/each}</div>
    {@render actions?.()}
  </article>

  {#if analysis}
    <section class="site-panel" bind:this={panel}>
      <div class="site-tabs">
        {#each tabs as tab}
          <button class="site-tab" aria-pressed={active === tab.id}
            onclick={() => { active = tab.id; selected = -1; translated = false; }}>
            {tab.label}
          </button>
        {/each}
      </div>
      {#if active === 'stats'}
          <p class="site-note">{$s.statLocalOnly}</p>
          <div class="stat-grid">
            <div class="stat-cell"><span>{$s.statWords}</span><strong>{textStats.words}</strong></div>
            <div class="stat-cell"><span>{$s.statSentences}</span><strong>{textStats.sentences}</strong></div>
            <div class="stat-cell"><span>{$s.statParagraphs}</span><strong>{textStats.paragraphs}</strong></div>
            <div class="stat-cell"><span>{$s.statAvgSent}</span><strong>{textStats.avgSentence}</strong></div>
            <div class="stat-cell"><span>{$s.statTtr}</span><strong>{textStats.ttr}%</strong></div>
          </div>

      {:else if active === 'model' || active === 'improved'}
        {@const variant = report[active]}
        {#if variant.zh}
          <button class="site-btn sm" onclick={() => translated = !translated}>{translated ? $w.original : $w.translated}</button>
        {/if}
        <p>{(translated && variant.zh ? variant.zh : variant.en) || $w.missing}</p>
      {:else}
        {#each corrections as correction, i}
          <div class="change" class:focus={selected === i}>
            <del>{correction.original}</del>
            <ins>{correction.improved}</ins>
            {#if correction.label}<strong>{correction.label}</strong>{/if}
            {#if correction.explanation}<p>{correction.explanation}</p>{/if}
          </div>
        {:else}
          <p>{active === 'sentence' && report.summary ? report.summary : $w.missing}</p>
        {/each}
      {/if}
    </section>
  {/if}

  <aside class="site-panel">
    {#if report.overall}
      <div class="band"><strong>{$w.overall}</strong><b>{report.overall}</b></div>
    {/if}
    <strong>{$s.fourCriteria}</strong>
    {#each report.criteria as item}
      <div class="criterion">
        <div class="site-list-row">
          <span>{item.label}</span>
          <span class="site-pill" class:blue={!!item.score}>{item.score || (draft.feedback ? '—' : $s.pendingGrade)}</span>
        </div>
        {#if item.note}<p class="site-note">{item.note}</p>{/if}
      </div>
    {/each}
    {#if report.summary && (!analysis || report.sentence.length || active !== 'sentence')}
      <p>{report.summary}</p>
    {/if}
    {#each report.suggestions as group}
      {#if group.items.length}
        <strong>{$w[group.key]}</strong>
        <ul>{#each group.items as item}<li>{item}</li>{/each}</ul>
      {/if}
    {/each}
  </aside>
</div>

<style>
  .site-panel { display:grid; align-content:start; gap:14px; min-width:0; overflow-wrap:anywhere; }
  .site-tabs { flex-wrap:wrap; }
  .site-tab { font-size:12px; padding:6px 10px; }
  .band { display:flex; justify-content:space-between; align-items:center; border-bottom:1px solid #dde3ed; padding-bottom:10px; }
  .band b { color:#215fc3; font-size:28px; font-variant-numeric:tabular-nums; }
  .criterion .site-list-row { padding:2px 0; font-size:13px; }
  .change { display:grid; gap:8px; padding:12px; border:1px solid #e4e7ec; border-radius:10px; }
  .mark { display:inline; padding:0; font:inherit; color:inherit; text-align:left; background:#fff4d0; border-bottom:1px solid #dfae44; }
  .focus { background:#ebf3ff; border-color:#5487d8; }
  del { color:#b23b37; }
  ins { color:#127452; text-decoration:none; }
  p, ul, .change { white-space:pre-wrap; font-size:14px; line-height:1.75; }
  ul { padding-left:18px; list-style:disc; }
  img { max-width:100%; }
  .essay-box {
    border: 1px solid #e4e7ec;
    background: #fafbfc;
    border-radius: 9px;
    padding: 12px 14px;
    min-height: 220px;
    white-space: pre-wrap;
    line-height: 1.8;
    font-size: 14.5px;
  }
  .stat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(110px, 1fr));
    gap: 8px;
  }
  .stat-cell {
    border: 1px solid #eef0f3;
    border-radius: 8px;
    padding: 10px 12px;
    display: grid;
    gap: 4px;
  }
  .stat-cell span { font-size: 12px; color: #667085; }
  .stat-cell strong { font-size: 18px; color: #18181b; font-variant-numeric: tabular-nums; }
</style>
