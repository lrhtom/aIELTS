<script lang="ts">
  import { ArrowLeft, Code2, Eye, Star } from '@lucide/svelte';
  import { localeStore } from '../../../i18n';
  import { siteText as s } from '../../../i18n/site';
  import { navigate, routeStore } from '../../../router';
  import { links } from '../../../site/navigation';
  import SandboxPreview from '../../../components/site/SandboxPreview.svelte';
  import type { ExtendedSiteState } from '../../../site/types';

  let {
    mode = 'preview',
    ext = $bindable(),
  }: {
    mode?: 'preview' | 'edit';
    ext: ExtendedSiteState;
  } = $props();

  const isZh = $derived($localeStore.startsWith('zh'));
  const targetId = $derived($routeStore.params.id ?? '');
  const project = $derived(ext.workshopProjects.find((p) => p.id === targetId) ?? ext.workshopProjects[0] ?? null);
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <button class="site-btn sm" style="margin-bottom:8px;" onclick={() => navigate(links.workshop)}>
        <ArrowLeft size={14} />{$s.workshop}
      </button>
      <h1>{project ? project.title : $s.workshop} · {mode === 'edit' ? $s.edit : $s.preview}</h1>
      <p>{$s.sandboxNotice}</p>
    </div>
    {#if project}
      <div class="site-row">
        <button class="site-btn sm" onclick={() => (project.favorite = !project.favorite)}>
          <Star size={13} fill={project.favorite ? '#d97706' : 'none'} color={project.favorite ? '#d97706' : 'currentColor'} />
        </button>
        <button class="site-btn danger sm" onclick={() => {
          if (!confirm($s.confirmDelete)) return;
          ext.workshopProjects = ext.workshopProjects.filter((p) => p.id !== project.id);
          navigate(links.workshop);
        }}>{$s.delete}</button>
        {#if mode === 'preview'}
          <button class="site-btn primary sm" onclick={() => navigate(`/creative-workshop/edit/${project.id}`)}><Code2 size={14} />{$s.edit}</button>
        {:else}
          <button class="site-btn primary sm" onclick={() => navigate(`/creative-workshop/pages/${project.id}`)}><Eye size={14} />{$s.preview}</button>
        {/if}
      </div>
    {/if}
  </div>

  {#if project}
    {#if mode === 'preview'}
      <SandboxPreview html={project.html} title={project.title} />
    {:else}
      <div class="site-grid-2" style="align-items:start;">
        <div style="display:grid;gap:10px;">
          <input class="inp" bind:value={project.title} oninput={() => (project.updatedAt = Date.now())} />
          <textarea class="inp" rows="16" style="font-family:ui-monospace,monospace;font-size:12.5px;" bind:value={project.html} oninput={() => (project.updatedAt = Date.now())}></textarea>
        </div>
        <SandboxPreview html={project.html} title={project.title} />
      </div>
    {/if}
  {:else}
    <div class="site-empty">{isZh ? '未找到对应创意工坊项目。' : 'Workshop project not found.'}</div>
  {/if}
</section>

<style>
  .inp { border: 1px solid #d9dce2; border-radius: 9px; padding: 8px 11px; font-size: 13.5px; background: #fff; width: 100%; }
</style>
