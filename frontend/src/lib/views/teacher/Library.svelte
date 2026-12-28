<script lang="ts">
  import { Plus, Trash2, Layers, ArrowRight } from '@lucide/svelte';
  import { teacherText as t } from '../../i18n/teacher';
  import type { Study, Tool } from './study';

  let { study = $bindable(), tool }: { study: Study; tool: Tool } = $props();
  let input = $state('');
  let meaning = $state('');
  let reviewing = $state(false);
  let flipped = $state(false);
  let index = $state(0);
  const card = $derived(study.words[index]);
  const label = $derived(tool === 'notes' ? $t.note : tool === 'tasks' ? $t.task : $t.term);
  const entries = $derived(study[tool]);

  function add() {
    const value = input.trim();
    if (!value) return;
    if (tool === 'words') {
      if (!meaning.trim()) return;
      const existing = study.words.find(word => word.term.toLowerCase() === value.toLowerCase());
      if (existing) existing.meaning = meaning.trim();
      else study.words.unshift({ term: value, meaning: meaning.trim() });
    } else if (tool === 'notes') study.notes.unshift(value);
    else study.tasks.unshift({ text: value, done: false });
    input = '';
    meaning = '';
  }
</script>

<section class="study-page">
  <h1>{$t[tool]} <small>{entries.length}</small></h1>
  {#if reviewing && card}
    <button class="flash" onclick={() => flipped = !flipped}>
      <small>{index + 1} / {entries.length}</small>
      <strong>{card.term}</strong>
      <span>{flipped ? card.meaning : $t.flip}</span>
    </button>
    <div class="study-row">
      <button class="stroke" onclick={() => reviewing = false}>{$t.list}</button>
      <button class="solid" onclick={() => { index = (index + 1) % entries.length; flipped = false; }}>{$t.next}<ArrowRight /></button>
    </div>
  {:else}
    <form onsubmit={event => { event.preventDefault(); add(); }}>
      {#if tool === 'notes'}
        <textarea rows="5" placeholder={label} aria-label={label} bind:value={input}></textarea>
      {:else}
        <input placeholder={label} aria-label={label} bind:value={input} maxlength="240" />
      {/if}
      {#if tool === 'words'}<input placeholder={$t.meaning} aria-label={$t.meaning} bind:value={meaning} />{/if}
      <div class="study-row">
        <button class="solid" disabled={!input.trim() || (tool === 'words' && !meaning.trim())}><Plus />{$t.create}</button>
        {#if tool === 'words' && entries.length}
          <button class="stroke" type="button" onclick={() => { reviewing = true; index = 0; flipped = false; }}><Layers />{$t.review}</button>
        {:else if tool === 'tasks' && study.tasks.some(task => task.done)}
          <button class="stroke" type="button" onclick={() => study.tasks = study.tasks.filter(task => !task.done)}>{$t.done}</button>
        {/if}
      </div>
    </form>
    {#each entries as item, i}
      <article>
        {#if typeof item === 'string'}
          <p class="text-body">{item}</p>
        {:else if 'term' in item}
          <p><b>{item.term}</b><br/>{item.meaning}</p>
        {:else}
          <label class:done={item.done}><input type="checkbox" checked={item.done} onchange={() => item.done = !item.done} />{item.text}</label>
        {/if}
        <button class="icon" title={$t.remove} aria-label={$t.remove} onclick={() => { if (confirm($t.confirm)) entries.splice(i, 1); }}><Trash2 /></button>
      </article>
    {:else}
      <p class="muted">{$t.nothing}</p>
    {/each}
  {/if}
</section>

<style>
  form { display: grid; gap: 12px; margin-bottom: 32px; }
  article { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 18px 0; border-top: 1px solid #ececef; line-height: 1.8; }
  label { display: flex; align-items: center; gap: 10px; cursor: pointer; }
  .done { text-decoration: line-through; color: #737373; }
  .flash { display: grid; place-items: center; gap: 26px; width: 100%; padding: 54px 20px; border: 1px solid #ddd; border-radius: 18px; }
  .flash strong { font-size: 30px; }
</style>
