<script lang="ts">
  import type { WritingTaskDraft } from '../../../site/types';
  import { writingText as w } from '../../../i18n/writing';
  import { mapPanels } from '../../../site/writingWorkflow';
  import { Maximize2, X } from '@lucide/svelte';
  import ChartSvg from '../../../components/site/ChartSvg.svelte';
  let { draft }: { draft: WritingTaskDraft } = $props();
  const panels = $derived(mapPanels(draft.mapSvgNote ?? ''));
  let preview = $state<HTMLDialogElement>();
  let zoomed = $state(false);
  const visible = $derived(draft.subType === 'map' || draft.chartSeries?.length || draft.flowchartSteps?.length || draft.table?.length);
</script>

{#snippet table(rows: string[][])}
  <div class="site-table-wrap">
    <table class="site-table"><tbody>
      {#each rows as row, i}
        <tr>{#each row as cell}{#if i === 0}<th>{cell}</th>{:else}<td>{cell}</td>{/if}{/each}</tr>
      {/each}
    </tbody></table>
  </div>
{/snippet}

{#snippet visual()}
{#if draft.subType === 'map'}
  {#if panels.length}
    <div class="maps">
      {#each panels as panel}
        <div class="plan">
          <strong>{panel.year}</strong>
          <span class="north">N ↑</span>
          {#each panel.locations as label}
            <div class="lot" class:park={/park|garden|forest|farm|grass|wood/i.test(label)}
              class:water={/river|creek|pond|lake|sea|pool/i.test(label)}
              class:road={/road|street|lane|highway|path/i.test(label)}>
              {label}
            </div>
          {/each}
        </div>
      {/each}
    </div>
  {:else}
    {#if draft.source === 'local'}<ChartSvg type="map" labels={[]} series={[]} />{/if}
    {#if draft.mapSvgNote}<p>{draft.mapSvgNote}</p>{/if}
  {/if}
{:else if draft.chartLabels?.length && draft.chartSeries?.length}
  {#if draft.subType === 'pie'}
    {#each draft.chartLabels as label, i}
      <strong>{label}</strong>
      <ChartSvg type="pie" labels={[label]} series={draft.chartSeries.map((row) => ({label:row.label, values:[row.values[i] ?? 0]}))} />
    {/each}
  {:else}
    <ChartSvg type={draft.subType === 'mixed' ? 'line' : draft.subType} labels={draft.chartLabels} series={draft.chartSeries} />
  {/if}
  <details>
    <summary>{$w.visual}</summary>
    {@render table([['', ...draft.chartLabels], ...draft.chartSeries.map((row) => [row.label, ...row.values.map(String)])])}
  </details>
{/if}
{#if draft.flowchartSteps}
  <ol>
    {#each draft.flowchartSteps as step}
      <li>{step}</li>
    {/each}
  </ol>
{/if}
{#if draft.table}{@render table(draft.table)}{/if}
{/snippet}

{#if visible}
  <div>
    {@render visual()}
    <button class="site-btn sm" onclick={() => { zoomed = true; preview?.showModal(); }}><Maximize2 size={13} />{$w.zoom}</button>
  </div>
  <dialog bind:this={preview} onclose={() => zoomed = false} aria-label={$w.zoom}>
    <button class="site-btn sm" onclick={() => preview?.close()}><X size={14} />{$w.close}</button>
    {#if zoomed}{@render visual()}{/if}
  </dialog>
{/if}

<style>
  dialog { width:min(1100px, 94vw); max-height:92dvh; margin:auto; padding:20px; border-radius:14px; border:1px solid #dce2eb; color:#182132; background:white; }
  dialog::backdrop { background:rgb(15 23 42 / 36%); }
  dialog > button { position:sticky; top:0; margin:0 0 10px auto; display:flex; z-index:1; }
  .maps { display:grid; grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr)); gap:12px; }
  .plan { display:grid; grid-template-columns:repeat(3, minmax(0, 1fr)); padding:8px; gap:3px; border:1px solid #dbe2ec; border-radius:8px; }
  .plan > strong { grid-column:span 2; }
  .north { text-align:right; color:#50627b; }
  .lot { padding:6px; min-height:60px; overflow-wrap:anywhere; display:grid; place-items:center; text-align:center; border-radius:4px; font-size:13px; color:#304b76; background:#e8eeff; }
  .lot.park { color:#135e4b; background:#d7f6e5; }
  .lot.water { color:#075b86; background:#d4effd; }
  .lot.road { color:#475366; background:#e7ebf2; }
  dialog .lot { min-height:110px; font-size:16px; }
  summary { color:#2563d9; font-size:13px; cursor:pointer; margin:10px 0; }
  ol { display:grid; justify-items:center; }
  li { display:grid; width:90%; text-align:center; justify-items:center; gap:5px; padding:8px; border-radius:9px; background:#f0f6ff; color:#1f427b; }
  li + li { margin-top:26px; }
  li + li::before { content:'↓'; margin-top:-34px; font-size:17px; }
  p { white-space:pre-wrap; }
</style>
