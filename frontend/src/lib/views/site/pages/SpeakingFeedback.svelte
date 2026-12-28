<script lang="ts">
  import { examText as t } from '../../../i18n/SpeakingMock';
  import { dimensions, oralReport } from './SpeakingSession';
  let { feedback }: { feedback: string } = $props();
  const report = $derived(oralReport(feedback));
</script>

{#if report.band !== null}
  <strong>{$t.language} · {report.band.toFixed(1)}</strong>
  <div class="metrics">
    {#each dimensions as key, i}
      <div>
        <span class="site-note">{$t[key]}</span>
        <strong>{report.scores[i]?.toFixed(1)}</strong>
        <meter min="0" max="9" value={report.scores[i]} aria-label={$t[key]}></meter>
      </div>
    {/each}
  </div>
{/if}
{#if report.advice}<p class="site-alert info">{report.advice}</p>{/if}

<style>
  .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 12px; }
  .metrics > div { display: grid; gap: 6px; padding: 10px; background: #f7f9fc; border-radius: 10px; }
  meter { width: 100%; }
  p { white-space: pre-wrap; overflow-wrap: anywhere; }
</style>
