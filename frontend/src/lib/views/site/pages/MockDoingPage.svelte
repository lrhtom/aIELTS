<script lang="ts">
  import { ArrowRight, Check, Clock3, Flag } from '@lucide/svelte';
  import { teacherText as t } from '../../../i18n/teacher';
  import { examText as m } from '../../../i18n/SpeakingMock';
  import { siteText as s } from '../../../i18n/site';
  import { countWords } from '../../../site/storage';
  import { clockText, type ExamPart } from '../../teacher/exams';
  import Practice from '../../teacher/Practice.svelte';
  import MockPaperView from './MockPaperView.svelte';
  import { syncSpeakingAnswers } from './MockPaper';
  import SpeakingConversation from './SpeakingConversation.svelte';
  import WritingVisual from './WritingVisual.svelte';

  let { part = $bindable(), now, end }: {
    part: ExamPart;
    now: number;
    end: (action: 'submit' | 'forfeit') => void;
  } = $props();
  const tab = $derived(part.selected ?? 0);
  const answered = $derived(part.tasks.filter((task) => task.response.trim()).length);
</script>

{#snippet actions(locked = false)}
  <button class="site-btn" onclick={() => end('forfeit')}><Flag size={14} />{$t.exitPart}</button>
  <button class="site-btn primary" disabled={locked} onclick={() => end('submit')}>{$t.turnIn}<ArrowRight size={14} /></button>
{/snippet}

<div class="site-row heading">
  <strong>{$t[part.skill]}</strong>
  <span class="site-note">{$m.answered} {answered} / {part.tasks.length}</span>
  {#if part.marked?.length}<span class="site-pill">{$m.marked} {part.marked.length}</span>{/if}
  <span class="site-row timer" class:warning={part.deadline && part.deadline - now <= 300000}>
    <Clock3 size={18} />{part.deadline ? clockText(part.deadline - now) : $t.unlimited}
  </span>
</div>
<p class="site-note">{part.skill === 'writing' ? $t.shareTime : $t.localTimer}
  {#if part.deadline} · {$t.warningTime} · {$m.autoSubmit}{/if}
</p>

{#if part.oral}
  <SpeakingConversation session={part.oral} onAnswer={() => syncSpeakingAnswers(part)}>
    {#snippet children(locked)}{@render actions(locked)}{/snippet}
  </SpeakingConversation>
{:else}
  {#if part.paper}
    <MockPaperView {part} />
  {:else}
    {#if part.tasks.length > 1}
      <div class="site-row tabs">
        {#each part.tasks as task, index}
          <button class="site-btn sm" class:primary={tab === index} onclick={() => part.selected = index}>
            Task {index + 1}{#if task.response.trim()}<Check size={13} />{/if}
          </button>
        {/each}
      </div>
    {/if}
    {#each part.tasks as task, i (task.id)}
      {#if tab === i}
        {@const draft = part.drafts?.[i]}
        {#if draft}
          <div class="essay-split">
            <article class="site-panel">
              <h2>Task {i + 1}</h2>
              <p>{draft.prompt}</p>
              <WritingVisual {draft} />
            </article>
            <div class="editor">
              <textarea aria-label={$t.yourAnswer} placeholder={$m.input} bind:value={task.response}></textarea>
              <strong class="site-note">{$s.wordCounter} · {countWords(task.response)} / {i ? 250 : 150}</strong>
            </div>
          </div>
        {:else}
          <Practice skill={part.skill} bind:attempt={part.tasks[i]!} exam />
        {/if}
      {/if}
    {/each}
  {/if}
  <div class="site-row actions">
    <span class="site-note">{$m.reviewAfter}</span>
    {@render actions()}
  </div>
{/if}

<style>
  .heading { font-size: 20px; margin-bottom: 6px; }
  .timer { color: #2563d9; margin-left: auto; font-variant-numeric: tabular-nums; }
  .timer.warning { color: #be3434; }
  .tabs { margin-block: 12px; }
  .essay-split { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 18px; }
  .editor { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
  textarea { flex: 1; min-height: 260px; resize: vertical; font-size: 16px; line-height: 1.8; padding: 16px; border: 1px solid #dadde3; border-radius: 10px; }
  article p { line-height: 1.75; margin-block: 15px; white-space: pre-wrap; }
  .actions { border-top: 1px solid #e7e8eb; padding-top: 14px; margin-top: 12px; }
  .actions span { margin-right: auto; }
  @media(max-width: 900px) {
    .essay-split { grid-template-columns: minmax(0, 1fr); }
    .actions span { width: 100%; }
  }
</style>
