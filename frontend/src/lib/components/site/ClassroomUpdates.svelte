<script lang="ts">
  import { onMount } from 'svelte';
  import { recheckSession } from '../../auth';
  import { localeStore } from '../../i18n';
  import type { Classroom } from '../../site/types';
  let { rooms, refresh }: { rooms: Classroom[]; refresh: () => Promise<boolean> } = $props();
  let pending = $state(false);
  let busy = $state(false);
  const zh = $derived($localeStore.startsWith('zh'));

  onMount(() => {
    if (typeof EventSource === 'undefined') return;
    const source = new EventSource('/api/v1/classes/events');
    source.onerror = () => void recheckSession();
    let cursor = 0;
    source.addEventListener('classroom', (event) => {
      const sequence = Number(event.lastEventId);
      if (!Number.isSafeInteger(sequence) || sequence <= cursor) return;
      cursor = sequence;
      const item = JSON.parse(event.data);
      const room = rooms.find((r) => r.id === item.classroomId);
      if (!room) return;
      const saved = room.assignments.flatMap(a => a.submissions).find(s => s.id === item.submissionId);
      if (!saved || (item.action === 'grade' && (!saved.publishedAt || saved.publishedAt < item.publishedAt))
          || (item.action === 'return' && saved.status === 'submitted')) pending = true;
    });
    return () => source.close();
  });

  async function reload() {
    busy = true;
    try { if (await refresh()) pending = false; }
    finally { busy = false; }
  }
</script>
{#if pending}
  <div class="site-alert info" role="status">
    {zh ? '班级有新动态，刷新前请先保存正在编辑的评语。' : 'Classroom updates available. Save any grading edits before refreshing.'}
    <button class="site-btn sm" disabled={busy} onclick={reload}>{zh ? '刷新' : 'Refresh'}</button>
  </div>
{/if}
