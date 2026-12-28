<script lang="ts">
  import { Code2, Plus, Sparkles, Star, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { siteText as s } from '../../i18n/site';
  import { runWorkshopGenerateWorkflow } from '../../site/workflows';
  import SafeMarkdown from '../../components/site/SafeMarkdown.svelte';
  import SandboxPreview from '../../components/site/SandboxPreview.svelte';
  import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar.svelte';
  import type { ExtendedSiteState, WorkflowRunMeta } from '../../site/types';
  import { authStore } from '../../auth';
  import CommunityPrompts from '../../components/site/CommunityPrompts.svelte';

  let {
    initialTab = 'prompts',
    ext = $bindable(),
  }: {
    initialTab?: 'prompts' | 'workshop' | 'notes';
    ext: ExtendedSiteState;
  } = $props();

  // svelte-ignore state_referenced_locally
  let tab = $state<'prompts' | 'workshop' | 'notes'>(initialTab);
  $effect(() => { tab = initialTab; });

  // Workshop state
  let wsTitle = $state('');
  let wsDesc = $state('');
  let selectedWsId = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busy = $state(false);
  let errorMsg = $state('');

  // Notes state
  let selectedNoteId = $state('');
  let noteMode = $state<'edit' | 'split' | 'preview'>('split');
  let newNoteTitle = $state('');
  let newNoteTags = $state('');

  const activeWs = $derived(ext.workshopProjects.find((p) => p.id === selectedWsId) ?? ext.workshopProjects[0] ?? null);
  const activeNote = $derived(ext.markdownNotes.find((n) => n.id === selectedNoteId) ?? ext.markdownNotes[0] ?? null);

  function createWorkshop() {
    const title = wsTitle.trim();
    if (!title) return;
    const html = `<!doctype html><html><body style="font-family:system-ui;padding:24px;"><h1>${title.replaceAll('<', '&lt;')}</h1><p>${wsDesc.trim().replaceAll('<', '&lt;')}</p></body></html>`;
    const item = {
      id: crypto.randomUUID(),
      title,
      description: wsDesc.trim(),
      html,
      favorite: false,
      createdAt: Date.now(),
      updatedAt: Date.now(),
      source: 'local' as const,
    };
    ext.workshopProjects.unshift(item);
    selectedWsId = item.id;
    wsTitle = wsDesc = '';
  }

  async function generateWorkshop() {
    if (busy || !wsTitle.trim()) return;
    busy = true;
    errorMsg = '';
    const controller = new AbortController();
    const res = await runWorkshopGenerateWorkflow(wsTitle, wsDesc, apiClient.getCsrfToken(), controller.signal, (m) => (wfMeta = m));
    busy = false;
    if (res.ok && res.data) {
      const item = {
        id: crypto.randomUUID(),
        title: wsTitle.trim(),
        description: wsDesc.trim(),
        html: res.data.html,
        favorite: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
        source: 'workflow' as const,
      };
      ext.workshopProjects.unshift(item);
      selectedWsId = item.id;
      wsTitle = wsDesc = '';
    } else {
      errorMsg = $s.wfUnavailable;
    }
  }

  function createNote() {
    const title = newNoteTitle.trim() || 'Untitled Note';
    const note = {
      id: crypto.randomUUID(),
      title,
      content: `# ${title}\n\n`,
      tags: newNoteTags.split(',').map((t) => t.trim()).filter(Boolean),
      updatedAt: Date.now(),
    };
    ext.markdownNotes.unshift(note);
    selectedNoteId = note.id;
    newNoteTitle = newNoteTags = '';
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>{tab === 'prompts' ? $s.prompts : tab === 'workshop' ? $s.workshop : $s.notes}</h1>
      <p>{tab === 'prompts' ? $s.promptsSubtitle : tab === 'workshop' ? $s.workshopSubtitle : $s.notesSubtitle}</p>
    </div>
  </div>

  <div class="site-tabs">
    <button class="site-tab" aria-pressed={tab === 'prompts'} onclick={() => (tab = 'prompts')}>{$s.prompts}</button>
    <button class="site-tab" aria-pressed={tab === 'workshop'} onclick={() => (tab = 'workshop')}>{$s.workshop}</button>
    <button class="site-tab" aria-pressed={tab === 'notes'} onclick={() => (tab = 'notes')}>{$s.notes}</button>
  </div>

  {#if tab === 'prompts'}
    {#if !$authStore.initialized || $authStore.loading}
      <div class="site-empty" role="status">{$s.loading}</div>
    {:else if $authStore.authenticated && $authStore.user}
      {#key $authStore.user.id}
        <CommunityPrompts owner={$authStore.user.id} />
      {/key}
    {:else if !$authStore.authenticated && !$authStore.user && !$authStore.error}
      <CommunityPrompts owner={null} bind:demo={ext.prompts} guestName={ext.goals.displayName} />
    {:else}
      <div class="site-alert error" role="alert">{$s.failed}</div>
    {/if}
  {:else if tab === 'workshop'}
    <div class="site-alert info"><Sparkles size={14} style="display:inline;margin-right:6px;" />{$s.sandboxNotice}</div>
    {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
    <WorkflowPipelineBar meta={wfMeta} />
    <div class="site-panel site-row" style="margin-bottom:14px;">
      <input class="inp" style="width:200px;" placeholder={$s.workshopTitle} bind:value={wsTitle} />
      <input class="inp" style="flex:1;" placeholder={$s.workshopDesc} bind:value={wsDesc} />
      <button class="site-btn sm" onclick={createWorkshop} disabled={!wsTitle.trim()}><Plus size={14} />{$s.newWorkshop}</button>
      <button class="site-btn primary sm" onclick={generateWorkshop} disabled={busy || !wsTitle.trim()}><WandSparkles size={14} />{$s.workshopGenerate}</button>
    </div>

    <div class="site-grid-2" style="align-items:start;">
      <div style="display:grid;gap:10px;">
        <div class="site-row">
          {#each ext.workshopProjects as proj (proj.id)}
            <button class="site-btn sm" class:primary={activeWs?.id === proj.id} onclick={() => (selectedWsId = proj.id)}>
              {proj.title}
            </button>
          {/each}
        </div>
        {#if activeWs}
          <div class="site-row" style="justify-content:space-between;">
            <span class="site-row"><Code2 size={15} /><strong>{activeWs.title}</strong></span>
            <div class="site-row">
              <a class="site-btn sm" href={`/creative-workshop/pages/${activeWs.id}`}>{ $s.preview }</a>
              <a class="site-btn sm" href={`/creative-workshop/edit/${activeWs.id}`}>{ $s.edit }</a>
              <button class="site-btn sm" onclick={() => (activeWs.favorite = !activeWs.favorite)}>
                <Star size={13} fill={activeWs.favorite ? '#d97706' : 'none'} color={activeWs.favorite ? '#d97706' : 'currentColor'} />
              </button>
            </div>
          </div>
          <textarea class="inp" rows="14" style="font-family:ui-monospace,monospace;font-size:12.5px;" bind:value={activeWs.html} oninput={() => (activeWs.updatedAt = Date.now())}></textarea>
        {/if}
      </div>
      <div>
        {#if activeWs}
          <SandboxPreview html={activeWs.html} title={activeWs.title} />
        {/if}
      </div>
    </div>

  {:else}
    <form class="site-panel site-row" style="margin-bottom:14px;" onsubmit={(e) => { e.preventDefault(); createNote(); }}>
      <input class="inp" style="width:200px;" placeholder={$s.noteTitle} bind:value={newNoteTitle} />
      <input class="inp" style="flex:1;" placeholder={$s.noteTags} bind:value={newNoteTags} />
      <button class="site-btn primary sm" type="submit"><Plus size={14} />{$s.newNote}</button>
    </form>

    <div class="site-row" style="justify-content:space-between;margin-bottom:10px;">
      <div class="site-row">
        {#each ext.markdownNotes as n (n.id)}
          <button class="site-btn sm" class:primary={activeNote?.id === n.id} onclick={() => (selectedNoteId = n.id)}>{n.title}</button>
        {/each}
      </div>
      <div class="site-row">
        <button class="site-btn sm" class:primary={noteMode === 'edit'} onclick={() => (noteMode = 'edit')}>{$s.editMode}</button>
        <button class="site-btn sm" class:primary={noteMode === 'split'} onclick={() => (noteMode = 'split')}>{$s.splitMode}</button>
        <button class="site-btn sm" class:primary={noteMode === 'preview'} onclick={() => (noteMode = 'preview')}>{$s.previewMode}</button>
      </div>
    </div>

    {#if activeNote}
      <div class="md-layout" class:split={noteMode === 'split'}>
        {#if noteMode !== 'preview'}
          <div style="display:grid;gap:8px;">
            <input class="inp" bind:value={activeNote.title} oninput={() => (activeNote.updatedAt = Date.now())} />
            <textarea class="inp" rows="12" bind:value={activeNote.content} oninput={() => (activeNote.updatedAt = Date.now())}></textarea>
          </div>
        {/if}
        {#if noteMode !== 'edit'}
          <div class="site-panel">
            <SafeMarkdown content={activeNote.content} />
          </div>
        {/if}
      </div>
    {/if}
  {/if}
</section>

<style>
  .inp { border: 1px solid #d9dce2; border-radius: 9px; padding: 8px 11px; font-size: 13.5px; background: #fff; width: 100%; min-width: 0; }
  .md-layout { display: grid; gap: 14px; }
  .md-layout.split { grid-template-columns: 1fr 1fr; align-items: start; }
  @media (max-width: 820px) { .md-layout.split { grid-template-columns: 1fr; } }
</style>
