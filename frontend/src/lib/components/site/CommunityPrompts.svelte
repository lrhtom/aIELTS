<script lang="ts">
  import { onMount, tick } from 'svelte';
  import { Heart, Copy, Plus, Star, Trash2 } from '@lucide/svelte';
  import { authStore, timeZoneStore } from '../../auth';
  import { localeStore } from '../../i18n';
  import { siteText as s } from '../../i18n/site';
  import { formatDateTime, formatNumber } from '../../format';
  import { siteRequest, SiteError } from '../../site/backend';
  import { SKILLS, type PromptItem } from '../../site/types';

  type Prompt = PromptItem & { mine?: boolean; favoriteCount?: number };
  type Command =
    | { action: 'publish'; title: string; content: string; skill: Prompt['skill'] }
    | { action: 'like' | 'favorite'; id: string; value: boolean }
    | { action: 'delete'; id: string };

  let { owner, demo = $bindable(), guestName }: {
    owner: string | null;
    demo?: Prompt[];
    guestName?: string;
  } = $props();

  const zh = {
    "demo": "访客演示 · 仅在此浏览器保存，其他用户无法看到。",
    "public": "发布后，标题、提示词全文和作者名称将公开展示。请勿填写隐私信息或密钥。",
    "confirm": "确认公开发布",
    "general": "通用",
    "mine": "我的发布",
    "local": "访客",
    "saved": "已保存到本机",
    "published": "已公开发布",
    "liked": "取消点赞",
    "like": "点赞",
    "remove": "确定删除此提示词吗？",
    "byte": "字节",
    "scope": "提示词分类",
    "jump": "跳转",
    "first": "首页",
    "last": "末页",
    "previous": "上一页",
    "next": "下一页",
    "page": "页码",
    "failed": "请求失败，请刷新页面核对后再试。",
    "denied": "当前账号没有执行此操作的权限。",
    "refresh": "刷新",
    "copyFailed": "复制失败，请选择正文后手动复制。",
    "range": "标题最多 300 字节，正文最多 12000 字节。",
    "compose": "撰写提示词",
    "browse": "社区",
    "publishedBy": "作者",
    "total": "共 {n} 条",
  };
  const en: typeof zh = {
    "demo": "Guest demo · Saved only in this browser. Other users cannot see these prompts.",
    "public": "The title, full prompt and author name will be public. Do not include private details or secrets.",
    "confirm": "Confirm public post",
    "general": "General",
    "mine": "My posts",
    "local": "Guest",
    "saved": "Saved locally",
    "published": "Published publicly",
    "liked": "Unlike",
    "like": "Like",
    "remove": "Delete this prompt?",
    "byte": "bytes",
    "scope": "Prompt category",
    "jump": "Go",
    "first": "First",
    "last": "Last",
    "previous": "Previous",
    "next": "Next",
    "page": "Page number",
    "failed": "Request failed. Refresh and check before retrying.",
    "denied": "This account cannot perform that action.",
    "refresh": "Refresh",
    "copyFailed": "Unable to copy automatically. Select the text and copy manually.",
    "range": "Limit titles to 300 bytes and content to 12000 bytes.",
    "compose": "Write prompt",
    "browse": "Community",
    "publishedBy": "Author",
    "total": "{n} prompts",
  };
  const text = $derived($localeStore.startsWith('zh') ? zh : en);
  const allowed = $derived($authStore.initialized && !$authStore.loading && (owner
    ? $authStore.authenticated && $authStore.user?.id === owner
    : !$authStore.user && !$authStore.authenticated && !$authStore.error && !!demo));
  const skills = ['general', ...SKILLS] as const;
  const pageSize = 20;
  const controller = new AbortController();
  const encoder = new TextEncoder();
  let title = $state('');
  let content = $state('');
  let skill = $state<Prompt['skill']>('writing');
  let filter = $state<Prompt['skill'] | 'all'>('all');
  let sort = $state<'newest' | 'popular'>('newest');
  let view = $state<'browse' | 'favorites' | 'mine' | 'compose'>('browse');
  let page = $state(1);
  let jump = $state<number>();
  let remote = $state<Prompt[]>();
  let search = $state('');
  let busy = $state(false);
  let notice = $state('');
  let error = $state('');
  let copied = $state('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  let top = $state<HTMLElement>();

  const list = $derived(owner ? remote : demo);
  const titleBytes = $derived(encoder.encode(title.trim()).length);
  const contentBytes = $derived(encoder.encode(content.trim()).length);
  const tooLong = $derived(titleBytes > 300 || contentBytes > 12000);
  const ready = $derived(!busy && allowed && !tooLong && !!title.trim() && !!content.trim());
  const filtered = $derived.by(() => {
    const term = search.trim().toLowerCase();
    return (list ?? []).filter((item) =>
      (filter === 'all' || item.skill === filter)
      && (view !== 'favorites' || item.favorited)
      && (view !== 'mine' || item.mine)
      && (!term || [item.title, item.author, item.content].some((value) => value.toLowerCase().includes(term)))
    ).sort((a, b) => (sort === 'popular' ? b.likes - a.likes : 0) || b.createdAt - a.createdAt);
  });
  const pages = $derived(Math.max(1, Math.ceil(filtered.length / pageSize)));
  const current = $derived(Math.min(page, pages));
  const first = $derived(Math.max(1, Math.min(current - 2, pages - 4)));
  const numbers = $derived(Array.from({ length: Math.min(5, pages) }, (_, i) => first + i));

  function label(value: Prompt['skill']) {
    return value === 'general' ? text.general : $s[value];
  }

  function changeView(next: typeof view) {
    view = next;
    page = 1;
    jump = undefined;
    notice = error = '';
  }

  async function go(next?: number) {
    if (!next || !Number.isInteger(next) || next < 1 || next > pages) return;
    page = next;
    jump = undefined;
    await tick();
    top?.scrollIntoView({ block: 'start' });
  }

  async function copy(item: Prompt) {
    error = '';
    try {
      await navigator.clipboard.writeText(item.content);
      clearTimeout(copyTimer);
      copied = item.id;
      copyTimer = setTimeout(() => copied = '', 2000);
    } catch {
      error = text.copyFailed;
    }
  }

  function updateDemo(command: Command) {
    if (!demo || owner || !allowed) return;
    if (command.action === 'publish') {
      demo.unshift({
        id: crypto.randomUUID(), skill: command.skill, title: command.title, content: command.content,
        author: guestName || text.local, mine: true, likes: 0, liked: false,
        favoriteCount: 0, favorited: false, createdAt: Date.now(),
      });
      return;
    }
    const item = demo.find((value) => value.id === command.id);
    if (!item) return;
    if (command.action === 'delete') {
      demo = demo.filter((value) => value.id !== item.id);
    } else if (command.action === 'like' && item.liked !== command.value) {
      item.liked = command.value;
      item.likes = Math.max(0, item.likes + (command.value ? 1 : -1));
    } else if (command.action === 'favorite' && item.favorited !== command.value) {
      const count = item.favoriteCount ?? Number(item.favorited);
      item.favorited = command.value;
      item.favoriteCount = Math.max(0, count + (command.value ? 1 : -1));
    }
  }

  async function request(command?: Command) {
    if (busy || !allowed) return;
    if (command?.action === 'delete') {
      const item = list?.find((entry) => entry.id === command.id);
      if (!item || owner && !item.mine || !window.confirm(text.remove + ' ' + item.title)) return;
    }
    if (command?.action === 'publish' && (!ready || owner && !window.confirm(text.public + '\n' + text.confirm + '?'))) return;
    error = notice = '';
    busy = true;
    try {
      if (owner) {
        const result = await siteRequest<{ prompts: Prompt[] }>('prompts', command, 'POST', controller.signal);
        if (controller.signal.aborted || !allowed) return;
        remote = result.prompts ?? [];
      } else if (command) {
        updateDemo(command);
      }
      if (command?.action === 'publish') {
        title = content = search = '';
        filter = 'all';
        sort = 'newest';
        changeView('browse');
        notice = owner ? text.published : text.saved;
      } else if (page > pages) {
        page = pages;
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      const denied = failure instanceof SiteError && [401, 403].includes(failure.status);
      if (denied) remote = undefined;
      error = denied ? text.denied : text.failed;
    } finally {
      busy = false;
    }
  }

  onMount(() => {
    if (owner) void request();
    return () => { controller.abort(); clearTimeout(copyTimer); };
  });
</script>

<section bind:this={top} class="prompts">
  {#if !owner}<div class="site-alert info">{text.demo}</div>{/if}
  <div class="site-row modes">
    <button class="site-btn sm" class:primary={view === 'browse'} onclick={() => changeView('browse')}>{text.browse}</button>
    <button class="site-btn sm" class:primary={view === 'favorites'} onclick={() => changeView('favorites')}>{$s.tabFavorites}</button>
    <button class="site-btn sm" class:primary={view === 'mine'} onclick={() => changeView('mine')}>{text.mine}</button>
    <button class="site-btn sm" class:primary={view === 'compose'} onclick={() => changeView('compose')}><Plus size={14} />{text.compose}</button>
    {#if owner}<button class="site-btn sm refresh" disabled={busy} onclick={() => request()}>{busy ? $s.loading : text.refresh}</button>{/if}
  </div>
  {#if notice}<div role="status" class="site-alert info">{notice}</div>{/if}
  {#if error}<div role="alert" class="site-alert error">{error}</div>{/if}
  {#if allowed && view === 'compose'}
    <form class="site-panel" onsubmit={(event) => {
      event.preventDefault();
      void request({ action: 'publish', title: title.trim(), content: content.trim(), skill });
    }}>
      {#if owner}<p class="site-alert info">{text.public}</p>{/if}
      <div class="site-row">
        <input class="title" required disabled={busy} aria-label={$s.promptTitle} placeholder={$s.promptTitle} maxlength="300" bind:value={title} />
        <select aria-label={text.scope} bind:value={skill} disabled={busy}>
          {#each skills as value}<option {value}>{label(value)}</option>{/each}
        </select>
      </div>
      <textarea required disabled={busy} rows="8" aria-label={$s.promptContent} placeholder={$s.promptContent} maxlength="12000" bind:value={content}></textarea>
      <div class="site-note">{$s.promptTitle} {titleBytes}/300 {text.byte} · {$s.promptContent} {contentBytes}/12000 {text.byte}</div>
      {#if tooLong}<p class="site-alert error">{text.range}</p>{/if}
      <div class="site-row">
        <button type="submit" class="site-btn primary sm" disabled={!ready}>{$s.publishPrompt}</button>
        <button type="button" class="site-btn sm" disabled={busy} onclick={() => changeView('browse')}>{$s.back}</button>
      </div>
    </form>
  {:else if allowed && list}
    <div class="site-row">
      <input type="search" aria-label={$s.search} placeholder={$s.search} bind:value={search} oninput={() => page = 1} />
      <select aria-label={text.scope} bind:value={filter} onchange={() => page = 1}>
        <option value="all">{$s.tabAll}</option>
        {#each skills as value}<option {value}>{label(value)}</option>{/each}
      </select>
      <button class="site-btn sm" class:primary={sort === 'newest'} onclick={() => { sort = 'newest'; page = 1; }}>{$s.sortNewest}</button>
      <button class="site-btn sm" class:primary={sort === 'popular'} onclick={() => { sort = 'popular'; page = 1; }}>{$s.sortPopular}</button>
      <span class="site-note">{text.total.replace('{n}', formatNumber(filtered.length, $localeStore))}</span>
    </div>
    {#each filtered.slice((current - 1) * pageSize, current * pageSize) as item (item.id)}
      <article class="site-panel">
        <div class="site-row">
          <span class="site-pill blue">{label(item.skill)}</span>
          <strong>{item.title}</strong>
          <button class="site-btn sm refresh" onclick={() => copy(item)}><Copy size={14} />{copied === item.id ? $s.copied : $s.copy}</button>
        </div>
        <p>{item.content}</p>
        <div class="site-row">
          <span class="site-note">{text.publishedBy} · {item.author} · {formatDateTime(new Date(item.createdAt), $localeStore, $timeZoneStore)}</span>
          <button class="site-btn sm refresh" disabled={busy} aria-pressed={item.liked} aria-label={item.liked ? text.liked : text.like}
            onclick={() => request({ action: 'like', id: item.id, value: !item.liked })}>
            <Heart size={14} fill={item.liked ? '#e11d48' : 'none'} />{item.likes}
          </button>
          <button class="site-btn sm" disabled={busy} aria-pressed={item.favorited} aria-label={item.favorited ? $s.unfavorite : $s.favorite}
            onclick={() => request({ action: 'favorite', id: item.id, value: !item.favorited })}>
            <Star size={14} fill={item.favorited ? '#d97706' : 'none'} />{item.favoriteCount ?? Number(item.favorited)}
          </button>
          {#if !owner || item.mine}
            <button class="site-btn sm" disabled={busy} aria-label={$s.delete} onclick={() => request({ action: 'delete', id: item.id })}>
              <Trash2 size={14} />
            </button>
          {/if}
        </div>
      </article>
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/each}
    {#if pages > 1}
      <nav class="site-row" aria-label={text.page}>
        <button class="site-btn sm" disabled={current === 1} onclick={() => go(1)}>{text.first}</button>
        <button class="site-btn sm" disabled={current === 1} onclick={() => go(current - 1)}>{text.previous}</button>
        {#if first > 1}<span>…</span>{/if}
        {#each numbers as n}
          <button class="site-btn sm" class:primary={current === n} aria-current={current === n ? 'page' : undefined} onclick={() => go(n)}>{n}</button>
        {/each}
        {#if first + 4 < pages}<span>…</span>{/if}
        <button class="site-btn sm" disabled={current === pages} onclick={() => go(current + 1)}>{text.next}</button>
        <button class="site-btn sm" disabled={current === pages} onclick={() => go(pages)}>{text.last}</button>
        <form class="site-row" onsubmit={(event) => { event.preventDefault(); void go(jump); }}>
          <input class="jump" aria-label={text.page} type="number" required min="1" max={pages} bind:value={jump} />
          <span>/ {pages}</span>
          <button type="submit" class="site-btn sm">{text.jump}</button>
        </form>
      </nav>
    {/if}
  {/if}
</section>

<style>
  .prompts { display: grid; gap: 14px; scroll-margin-top: 20px; grid-template-columns: minmax(0, 1fr); }
  .refresh { margin-left: auto; }
  .site-panel { display: grid; gap: 12px; min-width: 0; overflow-wrap: anywhere; }
  input, select, textarea { background: #fff; border-radius: 8px; padding: 8px 10px; border: 1px solid #d9dce2; font-size: 14px; min-width: 0; max-width: 100%; }
  .title { flex: 1 1 175px; }
  textarea { width: 100%; resize: vertical; }
  article p { white-space: pre-wrap; font-size: 14px; line-height: 1.7; max-height: 24rem; overflow-y: auto; }
  nav { justify-content: center; font-size: 13px; }
  .jump { width: 72px; }
</style>
