<script lang="ts">
  import { localeStore } from '../../../i18n';
  import { siteText as t } from '../../../i18n/site';
  import { siteRequest } from '../../../site/backend';
  import type { Skill } from '../../../site/types';

  type RecordItem = {
    id: number; title: string; created_at: string; answered_at?: string; favorited_at?: string;
    skill: Skill | 'mock'; content?: unknown; answer?: unknown; feedback?: unknown;
  };
  let { id, skill }: { id?:string; skill:string } = $props();
  const zh = $derived($localeStore.startsWith('zh'));
  let list = $state<RecordItem[]>([]);
  let selected = $state<RecordItem>();
  let failed = $state(false);
  const items = $derived(list.filter(r => skill === 'all' || skill === r.skill));
  const bank = $derived('/practice/ai/bank?skill=' + encodeURIComponent(skill));
  $effect(() => {
    const abort = new AbortController();
    const signal = abort.signal;
    failed = false;
    selected = undefined;
    const path = 'practice/history';
    const task = id
      ? siteRequest<RecordItem>(path + '/' + encodeURIComponent(id), undefined, 'GET', signal)
        .then(value => { if (!signal.aborted) selected = value; })
      : siteRequest<{records: RecordItem[]}>(path, undefined, 'GET', signal)
        .then(value => { if (!signal.aborted) list = value.records; });
    task.catch(() => { if (!signal.aborted) failed = true; });
    return () => abort.abort();
  });
</script>

{#snippet show(value: unknown, depth = 0)}
  {#if depth > 12}
    <p>{JSON.stringify(value)}</p>
  {:else if Array.isArray(value)}
    {#each value as entry}
      <div class="part">{@render show(entry, depth + 1)}</div>
    {/each}
  {:else if value && typeof value === 'object'}
    {#each Object.entries(value) as [name, entry]}
      {#if entry != null && entry !== '' && typeof entry !== 'boolean'}
        <div><small>{name.replaceAll('_',' ')}</small>{@render show(entry, depth + 1)}</div>
      {/if}
    {/each}
  {:else}
    <p>{String(value ?? '—')}</p>
  {/if}
{/snippet}

{#if id}<a class="site-btn sm" href={bank}>{$t.backToBank}</a>{/if}
{#if failed}<p role="alert">{zh ? '无法读取历史练习' : 'Cannot load practice history'}</p>
{:else if selected}
  <header>
    <h1>{selected.title || $t[selected.skill]}</h1>
    <span class="site-note">{selected.created_at} · {zh ? '历史记录 · 只读' : 'History · Read only'}</span>
  </header>
  <div class="history-body">
    <article><h2>{zh ? '原题' : 'Task'}</h2>{@render show(selected.content)}</article>
    <article><h2>{zh ? '我的作答' : 'My answer'}</h2>{@render show(selected.answer)}
      {#if selected.feedback}<h2>{zh ? '评分与解析' : 'Assessment'}</h2>{@render show(selected.feedback)}{/if}
    </article>
  </div>
{:else if items.length}
  <details>
    <summary>{zh ? '旧版练习记录' : 'Practice history'} · {items.length}</summary>
    {#each items as item}
      <a class="site-list-row" href={bank + '&history=' + item.id}>
        <span>{item.favorited_at ? '★ ' : ''}{$t[item.skill]} · {item.title || item.id}</span>
        <span class="site-note">{item.created_at.slice(0,10)}</span>
      </a>
    {/each}
  </details>
{/if}
<style>
  details,header { margin: 16px 0; }
  summary { cursor:pointer; color:#365982; font-weight:600; }
  .history-body { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:18px; overflow-wrap:anywhere; }
  article { border:1px solid #e0e6ec; padding:20px; border-radius:14px; }
  h2 { font-weight:650; margin:12px 0; }
  small { color:#667085; }
  p { white-space:pre-wrap; line-height:1.75; }
  .part { border-top:1px solid #edf0f4; padding:12px 0; }
  @media(max-width:760px){.history-body{grid-template-columns:minmax(0,1fr)}}
</style>
