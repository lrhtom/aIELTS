<script lang="ts">
  import { CheckCircle2, Circle, LoaderCircle, MinusCircle, XCircle } from '@lucide/svelte';
  import { siteText as s } from '../../i18n/site';
  import type { WorkflowRunMeta, WorkflowStageId } from '../../site/types';

  let { meta }: { meta: WorkflowRunMeta | null } = $props();

  function stageLabel(id: WorkflowStageId): string {
    switch (id) {
      case 'validate': return $s.wfValidate;
      case 'prepare': return $s.wfPrepare;
      case 'invoke': return $s.wfInvoke;
      case 'parse': return $s.wfParse;
      case 'schema': return $s.wfSchema;
      case 'retry': return $s.wfRetry;
      case 'process': return $s.wfProcess;
      case 'persist': return $s.wfPersist;
    }
  }
</script>

{#if meta}
  <div class="wf-bar" role="status" aria-label={$s.wfTitle}>
    <div class="wf-head">
      <strong>{$s.wfTitle}</strong>
      <small>{meta.endpoint} · #{meta.attempts}</small>
      {#if meta.error}
        <span class="wf-err">{meta.error}</span>
      {/if}
    </div>
    <ol class="wf-steps">
      {#each meta.stages as stage (stage.id)}
        <li class={`wf-${stage.status}`}>
          {#if stage.status === 'done'}
            <CheckCircle2 size={14} />
          {:else if stage.status === 'running'}
            <LoaderCircle size={14} class="animate-spin" />
          {:else if stage.status === 'error'}
            <XCircle size={14} />
          {:else if stage.status === 'skipped'}
            <MinusCircle size={14} />
          {:else}
            <Circle size={14} />
          {/if}
          <span>{stageLabel(stage.id)}</span>
        </li>
      {/each}
    </ol>
  </div>
{/if}

<style>
  .wf-bar {
    border: 1px solid #e4e7ec;
    border-radius: 10px;
    background: #fafbfc;
    padding: 10px 12px;
    margin: 12px 0;
    font-size: 12px;
  }
  .wf-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
    color: #344054;
  }
  .wf-head small { color: #667085; font-family: ui-monospace, SFMono-Regular, monospace; }
  .wf-err { margin-left: auto; color: #b42318; font-weight: 500; }
  .wf-steps {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 10px;
    list-style: none;
    padding: 0;
    margin: 0;
  }
  .wf-steps li { display: inline-flex; align-items: center; gap: 4px; color: #667085; }
  .wf-done { color: #067647 !important; }
  .wf-running { color: #2563d9 !important; font-weight: 600; }
  .wf-error { color: #b42318 !important; font-weight: 600; }
  .wf-skipped { opacity: 0.6; }
</style>
