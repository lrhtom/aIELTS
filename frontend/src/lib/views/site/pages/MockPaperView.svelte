<script lang="ts">
  import { Check, Flag } from '@lucide/svelte';
  import { tick } from 'svelte';
  import { examText as m } from '../../../i18n/SpeakingMock';
  import { siteText as s } from '../../../i18n/site';
  import { teacherText as t } from '../../../i18n/teacher';
  import { matchesAnswer } from '../../../site/examReview';
  import listeningMap from '../../../site/catalog/listening-map.jpg';
  import ExamSpeech from '../../../components/site/ExamSpeech.svelte';
  import type { ExamPart } from '../../teacher/exams';

  let { part = $bindable(), analysis = false }: { part: ExamPart; analysis?: boolean } = $props();
  let reviewTab = $state(0);
  let errorsOnly = $state(false);
  const tab = $derived(analysis ? reviewTab : part.selected ?? 0);
  const page = $derived(part.paper?.[tab]);
  const answers = $derived(new Map(part.tasks.map((task) => [task.id, task])));
  const visible = $derived(page?.questions.filter((q) =>
    !errorsOnly || !matchesAnswer(q, answers.get(q.id)?.response)) ?? []);

  function mark(id: string) {
    const current = part.marked ?? [];
    part.marked = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
  }

  async function select(index: number, id?: string) {
    if (analysis) reviewTab = index;
    else part.selected = index;
    if (id) {
      await tick();
      document.getElementById('mock-question-' + id)?.scrollIntoView({ block: 'center' });
    }
  }
</script>

<div class="site-row tabs">
  {#each part.paper ?? [] as material, i}
    <button class="site-btn sm" class:primary={tab === i} aria-pressed={tab === i} onclick={() => select(i)}>
      {'paragraphs' in material ? $m.passage : $m.part} {i + 1}
      {material.questions.filter((q) => answers.get(q.id)?.response.trim()).length}/{material.questions.length}
    </button>
  {/each}
  {#if analysis}<label><input type="checkbox" bind:checked={errorsOnly} /> {$m.mistakes}</label>{/if}
</div>

{#if page}
  {#key page}
    <div class="split-view">
      <article class="reading">
        <h2>{page.title}</h2>
        {#if 'paragraphs' in page}
          {#each page.paragraphs as paragraph}
            <p><strong>{paragraph.key}</strong> {paragraph.text}</p>
          {/each}
        {:else}
          <ExamSpeech transcript={page.transcript} />
          {#if analysis}<details><summary>{$s.showTranscript}</summary><p>{page.transcript}</p></details>{/if}
          {#if page.hasMap}<img src={listeningMap} alt={$s.mapHint} />{/if}
          {#if page.mapLabels?.length}
            <svg viewBox="0 0 360 240" role="img" aria-label={$s.mapHint}>
              <rect x="2" y="2" width="356" height="236" rx="8" fill="#f6f9ff" stroke="#d1e0fb" />
              {#each page.mapLabels as point}
                <text x={point.x} y={point.y} text-anchor="middle">{point.label}</text>
              {/each}
            </svg>
          {/if}
          {#if page.formRows}
            <table class="site-table"><tbody>
              {#each page.formRows as row}<tr><th>{row.label}</th><td>{row.value}</td></tr>{/each}
            </tbody></table>
          {/if}
          {#each page.questions as q, i}
            {#if q.instructions && q.instructions !== page.questions[i - 1]?.instructions}
              <p>{q.instructions}</p>
            {/if}
          {/each}
        {/if}
      </article>
      <div class="questions-pane">
        <div class="site-row jump">
          {#each visible as q}
            <button class="site-btn sm" class:done={answers.get(q.id)?.response.trim()} onclick={() => select(tab, q.id)}>
              {q.number}{#if part.marked?.includes(q.id)}<Flag size={12} />{/if}
            </button>
          {/each}
        </div>
        {#each visible as q, i (q.id)}
          {@const task = answers.get(q.id)}
          {@const flagged = part.marked?.includes(q.id)}
          {#if task}
            <article id={'mock-question-' + q.id} class="question">
              {#if 'paragraphs' in page && q.instructions && q.instructions !== visible[i - 1]?.instructions}
                <p class="site-note">{q.instructions}</p>
              {/if}
              <div class="site-row">
                <strong>{q.number}. {q.prompt}</strong>
                {#if !analysis}
                  <button class="site-btn sm" aria-pressed={Boolean(flagged)} onclick={() => mark(q.id)}>
                    <Flag size={13} />{flagged ? $m.marked : $m.mark}
                  </button>
                {/if}
              </div>
              {#if analysis}
                {@const correct = matchesAnswer(q, task.response)}
                <p class="site-pill" class:green={correct} class:red={!correct}>{$t.yourAnswer} · {task.response || $t.unanswered}</p>
                <p><strong>{$t.reference}</strong> · {q.answer}</p>
                {#if q.explanation}<p>{q.explanation}</p>{/if}
                {#if 'evidence' in q && q.evidence}<blockquote>{q.evidence}</blockquote>{/if}
              {:else if q.options?.length}
                {#each q.options as option}
                  <label class="option">
                    <input type="radio" name={q.id} checked={task.response === option} onchange={() => task.response = option} />
                    <span>{option}</span>
                  </label>
                {/each}
                {#if task.response}<button class="site-btn sm" onclick={() => task.response = ''}>{$m.clear}</button>{/if}
              {:else}
                <label class="site-field">
                  <input aria-label={q.prompt} maxlength="200" placeholder={$m.input} bind:value={task.response} />
                </label>
              {/if}
            </article>
          {/if}
        {:else}
          <p class="site-row"><Check size={16} />{$m.allCorrect}</p>
        {/each}
      </div>
    </div>
  {/key}
{/if}

<style>
  .split-view { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; font-size: 15px; }
  .split-view > * { min-width: 0; overflow-wrap: anywhere; }
  .reading { line-height: 1.8; padding: 12px 18px 12px 0; border-right: 1px solid #eceef1; }
  h2 { font-weight: 650; font-size: 18px; margin-bottom: 12px; }
  .reading p { white-space: pre-wrap; margin-block: 12px; }
  .question { display: grid; justify-items: start; gap: 9px; border-bottom: 1px solid #edf0f4; padding-block: 16px; line-height: 1.6; }
  .option { display: flex; gap: 10px; align-items: baseline; cursor: pointer; }
  .jump { position: sticky; top: 0; background: white; padding-block: 10px; z-index: 1; }
  .tabs { padding-block: 8px; font-size: 13px; }
  .done { color: #165db9; background: #eaf3ff; }
  .site-pill { white-space: normal; }
  img, svg { max-width: 100%; height: auto; }
  blockquote { border-left: 3px solid #b8cffa; padding-left: 12px; }
  @media(max-width: 900px) {
    .split-view { grid-template-columns: minmax(0, 1fr); }
    .reading { padding: 8px 0; border: none; max-height: 44dvh; overflow-y: auto; }
    .jump { position: static; }
  }
</style>
