<script lang="ts">
  import { onMount, type Snippet } from 'svelte';
  import { localeStore } from '../../i18n';
  import { createWorkspace } from '../../site/student.svelte';
  import { todayIsoDate } from '../../site/storage';
  import { isPracticePage } from '../../site/navigation';
  import { routeStore } from '../../router';
  let { children }: { children: Snippet } = $props();
  const data = createWorkspace();
  const zh = $derived($localeStore.startsWith('zh'));
  onMount(() => { void data.load(); });
  onMount(() => {
    let previous = performance.now();
    let activity = previous;
    const touch = () => { activity = performance.now(); };
    const sample = () => {
      const now = performance.now();
      const elapsed = Math.floor((now - previous) / 1000);
      previous = now;
      const { path, query } = $routeStore;
      if (!data.ready || document.hidden || !document.hasFocus() || elapsed < 1 || elapsed > 20 || now - activity > 120000) return;
      if (path !== '/teacher' && !path.startsWith('/vocabulary') && !isPracticePage(path, query)) return;
      const day = todayIsoDate();
      data.ext.dailyStudySeconds[day] = (data.ext.dailyStudySeconds[day] ?? 0) + elapsed;
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'focus'];
    for (const type of events) window.addEventListener(type, touch, { passive: true });
    const tick = window.setInterval(sample, 15000);
    return () => {
      window.clearInterval(tick);
      for (const type of events) window.removeEventListener(type, touch);
    };
  });
  function download() {
    const url = URL.createObjectURL(new Blob([data.snapshot()], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'aielts-local-study.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

{#if data.ready}
  {@render children()}
{:else if !data.issue}
  <p class="sync-status" role="status">{zh ? '正在加载学习记录…' : 'Loading study records…'}</p>
{/if}
{#if data.issue}
  <aside class="sync-status" role="alert">
    {#if data.issue === 'conflict'}
      {zh ? '云端已有其他修改，已暂停同步并保留本地版本。' : 'Cloud changes detected. Sync paused. Local edits retained.'}
      <button onclick={download}>{zh ? '导出本地记录' : 'Export local copy'}</button>
    {:else}
      {zh ? '暂时无法同步学习记录。' : 'Study sync unavailable.'}
      <button onclick={() => data.ready ? data.flush() : data.load()}>{zh ? '重试' : 'Retry'}</button>
    {/if}
  </aside>
{/if}
<style>
  .sync-status { position: fixed; inset: 12px auto auto 50%; transform: translateX(-50%); width: max-content; max-width: 95vw; padding: 10px 16px; z-index: 200; color: #593c0d; background: #fff9eb; border-radius: 12px; font-size: 14px; }
  button { padding-left: 8px; color: #1556ae; text-decoration: underline; }
</style>
