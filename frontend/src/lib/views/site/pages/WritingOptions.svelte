<script lang="ts">
  import { writingText as w } from '../../../i18n/writing';
  let { sample = $bindable(), instructions = $bindable(), disabled = false }: {
    sample: boolean;
    instructions: string;
    disabled?: boolean;
  } = $props();
</script>

<div class="options">
  <div class="site-row">
    <button class="site-btn sm" {disabled} aria-pressed={!sample} class:primary={!sample} onclick={() => sample = false}>{$w.generate}</button>
    <button class="site-btn sm" {disabled} aria-pressed={sample} class:primary={sample} onclick={() => sample = true}>{$w.sample}</button>
  </div>
  {#if sample}
    <p class="site-note">{$w.sampleHint}</p>
  {:else}
    <label class="site-field"><span>{$w.instructions}</span>
      <textarea rows="2" maxlength="1500" {disabled} bind:value={instructions}></textarea>
    </label>
  {/if}
</div>

<style>
  .options { display:grid; gap:12px; margin:12px 0 18px; max-width:720px; }
</style>
