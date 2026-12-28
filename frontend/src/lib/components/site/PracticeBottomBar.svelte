<script lang="ts">
  import { onMount } from 'svelte';
  import { examText as e } from '../../i18n/exam';
  import { elapsedTime } from '../../site/examReview';

  export interface BottomPartItem {
    label: string;
    ids: string[];
    numbers: number[];
    timing: { elapsedSeconds?: number; submitted?: boolean };
    active: boolean;
  }

  let {
    parts,
    answeredMap,
    resultMap = undefined,
    onSelectPart,
    onJump,
    onSubmit = undefined,
    onExit = undefined,
    submitLabel = 'Submit',
    exitLabel = 'Exit',
  }: {
    parts: BottomPartItem[];
    answeredMap: Record<string, string>;
    resultMap?: Record<string, boolean>;
    onSelectPart: (index: number) => void;
    onJump: (id: string) => void;
    onSubmit?: () => void;
    onExit?: () => void;
    submitLabel?: string;
    exitLabel?: string;
  } = $props();

  const total = $derived(parts.reduce((sum, part) => sum + (part.timing.elapsedSeconds ?? 0), 0));
  let pending = $state(0);
  let last: BottomPartItem['timing'] | undefined;

  // Write back on navigation and periodically, not on every tick of the display.
  export function flushTimer() {
    if (last && pending) last.elapsedSeconds = (last.elapsedSeconds ?? 0) + pending;
    pending = 0;
  }

  onMount(() => {
    if (resultMap) return;
    const interval = setInterval(() => {
      const active = parts.find((part) => part.active)?.timing;
      if (active !== last || active?.submitted || document.hidden) flushTimer();
      last = active;
      if (active && !active.submitted && !document.hidden) pending++;
      if (pending >= 15) flushTimer();
    }, 1000);
    document.addEventListener('visibilitychange', flushTimer);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', flushTimer);
      flushTimer();
    };
  });
</script>

<nav class="exam-bottom-bar" aria-label="Question navigator">
  <div class="parts-row">
    {#each parts as part, pi}
      {@const doneCount = part.ids.filter((qid) => resultMap ? resultMap[qid] : Boolean(answeredMap[qid]?.trim())).length}
      <div class="part-col" class:active={part.active}>
        <div class="mini-progress" aria-hidden="true">
          {#each part.ids as qid}
            {@const res = resultMap?.[qid]}
            {@const filled = Boolean(answeredMap[qid]?.trim())}
            <span
              class="seg"
              class:done={resultMap ? res === true : filled}
              class:correct={resultMap && res === true}
              class:wrong={resultMap !== undefined && res === false}
            ></span>
          {/each}
        </div>
        {#if part.active}
          <div class="pills-line">
            <strong class="part-name">{part.label} · {doneCount}/{part.ids.length}</strong>
            {#each part.ids as qid, qi}
              {@const res = resultMap?.[qid]}
              {@const filled = Boolean(answeredMap[qid]?.trim())}
              <button
                type="button"
                class="q-pill"
                class:filled={resultMap ? res === true : filled}
                class:correct={resultMap && res === true}
                class:wrong={resultMap !== undefined && res === false}
                onclick={() => onJump(qid)}
              >
                {part.numbers[qi] ?? qi + 1}
              </button>
            {/each}
          </div>
        {:else}
          <button type="button" class="part-collapsed" onclick={() => { flushTimer(); onSelectPart(pi); }}>
            <strong>{part.label}</strong>
            <span>{doneCount}/{part.ids.length}</span>
          </button>
        {/if}
      </div>
    {/each}
  </div>

  {#if onSubmit || onExit}
    <div class="action-row">
      <span class="clock">{$e.elapsed} · {elapsedTime(total + pending)}</span>
      {#if onExit}
        <button type="button" class="site-btn sm" onclick={() => { flushTimer(); onExit?.(); }}>{exitLabel}</button>
      {/if}
      {#if onSubmit}
        <button type="button" class="site-btn primary sm" onclick={() => { flushTimer(); onSubmit?.(); }}>{submitLabel}</button>
      {/if}
    </div>
  {/if}
</nav>

<style>
  .exam-bottom-bar {
    position: sticky;
    bottom: 0;
    z-index: 10;
    margin-top: 20px;
    border: 1px solid #e4e7ec;
    border-radius: 12px;
    background: rgb(255 255 255 / 0.96);
    backdrop-filter: blur(8px);
    padding: 10px 14px;
    display: grid;
    gap: 10px;
    box-shadow: 0 2px 10px rgb(16 24 40 / 0.06);
  }
  .parts-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: flex-end;
  }
  .part-col {
    flex: 1 1 140px;
    min-width: 0;
    display: grid;
    gap: 5px;
  }
  .part-col.active {
    flex: 2 1 260px;
  }
  .mini-progress {
    display: flex;
    gap: 2px;
    height: 4px;
  }
  .seg {
    flex: 1;
    border-radius: 999px;
    background: #e5e7eb;
  }
  .seg.done { background: #2563d9; }
  .seg.correct { background: #12845a; }
  .seg.wrong { background: #dc2626; }
  .pills-line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 5px;
  }
  .part-name {
    font-size: 12.5px;
    color: #18181b;
    margin-right: 4px;
  }
  .q-pill {
    min-width: 26px;
    height: 26px;
    border-radius: 7px;
    border: 1px solid #d0d5dd;
    background: #fff;
    color: #344054;
    font-size: 12px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .q-pill:hover { border-color: #2563d9; color: #2563d9; }
  .q-pill.filled { background: #2563d9; border-color: #2563d9; color: #fff; }
  .q-pill.correct { background: #12845a; border-color: #12845a; }
  .q-pill.wrong { background: #dc2626; border-color: #dc2626; color: #fff; }
  .part-collapsed {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: 12.5px;
    color: #475467;
    padding: 3px 6px;
    border-radius: 7px;
  }
  .part-collapsed:hover { background: #f2f4f7; color: #18181b; }
  .action-row {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 8px;
    border-top: 1px solid #eef0f3;
    padding-top: 8px;
  }
  .clock {
    margin-right: auto;
    font-size: 12.5px;
    color: #667085;
    font-variant-numeric: tabular-nums;
  }
</style>
