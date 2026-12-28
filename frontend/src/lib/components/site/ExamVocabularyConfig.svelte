<script lang="ts">
  import { siteText as s } from '../../i18n/site';
  import { examText as e } from '../../i18n/exam';
  import { validWordRange } from '../../site/paperWorkflow';
  import type { ReadingConfig, ListeningConfig, LearningPlan } from '../../site/types';

  let { config = $bindable(), plans }: { config: ReadingConfig | ListeningConfig; plans: LearningPlan[] } = $props();
  const max = $derived('questionType' in config ? 4 : 3);
  let selected = $state('');
  let message = $state('');

  function importWords() {
    const plan = plans.find((p) => p.id === selected) ?? plans[0];
    if (!plan?.words.length) {
      message = $e.noPlan;
      return;
    }
    config.customVocab = plan.words.map((w) => w.word + ' - ' + w.meaning).join('\n');
    message = $s.importPlanVocab + ' · ' + plan.words.length;
  }
</script>

<label class="site-field"><span>{$e.customName}</span>
  <input maxlength="100" bind:value={config.customName} />
</label>
<div class="site-grid-2">
  <label class="site-field"><span>{$s.wordLimit} · {$e.min}</span>
    <input type="number" min="1" {max} bind:value={config.wordCountMin} />
  </label>
  <label class="site-field"><span>{$s.wordLimit} · {$e.max}</span>
    <input type="number" min="1" {max} bind:value={config.wordCountMax} />
  </label>
</div>
{#if !validWordRange(config)}
  <p class="site-alert error" role="alert">{$e.range.replace('{max}', String(max))}</p>
{/if}
<div class="site-field">
  <div class="site-row" style="justify-content:space-between;">
    <span>{$s.customVocab}</span>
    <div class="site-row">
      <select aria-label={$s.importPlanVocab} style="width:auto;max-width:100%;padding:4px 8px;font-size:12px;" bind:value={selected}>
        {#each plans as plan}<option value={plan.id}>{plan.name}</option>{/each}
      </select>
      <button class="site-btn sm" type="button" disabled={!plans.length} onclick={importWords}>{$s.importPlanVocab}</button>
    </div>
  </div>
  <textarea aria-label={$s.customVocab} rows="3" bind:value={config.customVocab}></textarea>
  {#if message}<p class="site-note" role="status">{message}</p>{/if}
</div>
