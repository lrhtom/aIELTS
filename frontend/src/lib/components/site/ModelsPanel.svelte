<script module lang="ts">
  import { derived } from 'svelte/store';
  import { localeStore } from '../../i18n';
  import type { ExtendedSiteState, ModelConfigItem } from '../../site/types';

  type Settings = {
    models: ModelConfigItem[];
    selectedModelId: string;
    aiRetryLimit: number;
    allowedEndpoints: string[];
    testStatus?: 'ok' | 'error';
  };

  type Command =
    | { action: 'retry'; retryLimit: number }
    | { action: 'select' | 'test' | 'delete'; id: string }
    | { action: 'test'; baseUrl: string; model: string; apiKey: string }
    | { action: 'add' | 'edit'; id?: string; name: string; model: string; baseUrl: string; apiKey?: string };

  const zh = {
    maxModels: '最多可保存 10 个自定义模型。请先删除不再使用的模型。',
    stale: '模型设置已在其他页面更改，请刷新后再操作。',
    workflow: '小 A 老师、Workflow 出题和批改共用所选模型。',
    demo: '访客演示仅在当前浏览器内生效，不收集密钥，也不会调用模型。',
    available: '可用模型', selected: '当前使用', select: '设为默认', official: '官方', custom: '自定义',
    missing: '服务端未配置', disabled: '已停用', endpoint: '服务地址', key: 'API 密钥',
    keyNote: '密钥只提交给服务器，不写入本地备份。请核对服务地址后再提交。',
    keep: '留空可保留原密钥', change: '更换服务地址必须重新输入密钥', required: '请填写有效密钥。',
    untested: '未测试', ok: '测试通过', error: '测试未通过', testing: '正在测试…',
    testConsent: '将向以下模型发送真实测试请求，可能消耗额度。是否继续？',
    remove: '确认删除以下自定义模型及对应密钥？', edit: '编辑', editModel: '编辑自定义模型',
    testDraft: '保存前测试', tested: '测试后已清空密钥，保存时请重新输入。', refresh: '刷新',
    noEndpoints: '服务端尚未开放自定义模型地址。', choose: '请选择服务端允许的地址',
    failed: '操作未完成，请刷新后核对模型设置。', denied: '登录状态已变化，请重新登录。',
    invalid: '请检查名称、模型标识、服务地址和密钥。', limited: '请求过于频繁，请稍后重试。',
    active: '全局默认模型', none: '未选择', deleted: '模型已删除', saved: '模型设置已更新',
  };
  const en: typeof zh = {
    maxModels: 'You can save up to 10 custom models. Remove an unused model first.',
    stale: 'Model settings changed elsewhere. Refresh before continuing.',
    workflow: 'Little A and Workflow use this model for tutoring, generation and marking.',
    demo: 'Guest demo changes stay in this browser. No keys or model calls are used.',
    available: 'Available models', selected: 'Selected', select: 'Set default', official: 'Official', custom: 'Custom',
    missing: 'Not configured', disabled: 'Disabled', endpoint: 'Endpoint', key: 'API key',
    keyNote: 'Keys are submitted to the server and excluded from local backups. Verify the endpoint before saving.',
    keep: 'Leave blank to keep the current key', change: 'A new endpoint requires a new key', required: 'Enter a valid key.',
    untested: 'Not tested', ok: 'Test passed', error: 'Test failed', testing: 'Testing…',
    testConsent: 'A real request will be sent to this model and may use credits. Continue?',
    remove: 'Delete this custom model and its key?', edit: 'Edit', editModel: 'Edit custom model',
    testDraft: 'Test before saving', tested: 'The key was cleared after testing. Enter it again to save.', refresh: 'Refresh',
    noEndpoints: 'No custom endpoints are enabled on the server.', choose: 'Select an allowed endpoint',
    failed: 'The operation did not complete. Refresh to verify settings.', denied: 'Your session changed. Sign in again.',
    invalid: 'Check the name, model ID, endpoint and key.', limited: 'Too many requests. Try again later.',
    active: 'Global default', none: 'None selected', deleted: 'Model deleted', saved: 'Model settings updated',
  };
  const modelText = derived(localeStore, (locale) => locale.startsWith('zh') ? zh : en);
</script>

<script lang="ts">
  import { onMount } from 'svelte';
  import { authStore, timeZoneStore } from '../../auth';
  import { formatDateTime } from '../../format';
  import { siteText as s } from '../../i18n/site';
  import { siteRequest, SiteError } from '../../site/backend';
  import { watchModelSelection, signalModelSelection } from '../../site/model-selection';

  let { owner, ext = $bindable() }: { owner: string | null; ext: ExtendedSiteState } = $props();
  const ready = $derived(owner ? $authStore.authenticated && $authStore.user?.id === owner
    : !$authStore.user && !$authStore.authenticated && !$authStore.error);
  const controller = new AbortController();
  let remote = $state<Settings>();
  let pending = $state('');
  let notice = $state('');
  let error = $state('');
  let editing = $state<ModelConfigItem>();
  let name = $state('');
  let model = $state('');
  let endpoint = $state('');
  let keyField = $state<HTMLInputElement>();
  let editor = $state<HTMLFormElement>();
  const models = $derived(owner ? remote?.models ?? [] : ext.modelConfigs);
  const selected = $derived(owner ? remote?.selectedModelId : ext.selectedModelId);
  const retry = $derived(owner ? remote?.aiRetryLimit : ext.aiRetryLimit);
  const endpoints = $derived(remote?.allowedEndpoints ?? []);
  const canKeep = $derived(Boolean(editing?.keyConfiguredOnServer && editing.baseUrl === endpoint));
  const active = $derived(models.find((entry) => entry.id === selected));
  const atLimit = $derived(owner && !editing && models.filter((entry) => entry.provider === 'custom').length >= 10);
  const busy = $derived(Boolean(pending) || !ready);

  function clearKey() {
    if (keyField) keyField.value = '';
  }

  function begin(entry?: ModelConfigItem) {
    clearKey();
    editing = entry;
    name = entry?.name ?? '';
    model = entry?.model ?? '';
    endpoint = entry && endpoints.includes(entry.baseUrl) ? entry.baseUrl : '';
    if (entry) editor?.scrollIntoView({ block: 'nearest' });
  }

  function demo(command: Command) {
    if (command.action === 'retry') ext.aiRetryLimit = command.retryLimit;
    if (command.action === 'select') ext.selectedModelId = command.id;
    if (command.action === 'delete') {
      ext.modelConfigs = ext.modelConfigs.filter((entry) => entry.id !== command.id);
      if (ext.selectedModelId === command.id) ext.selectedModelId = ext.modelConfigs[0]?.id ?? '';
    }
    if (command.action === 'add' || command.action === 'edit') {
      const item: ModelConfigItem = {
        id: command.id ?? crypto.randomUUID(), name: command.name, model: command.model, provider: 'custom',
        enabled: true, lastStatus: 'untested', lastTestedAt: null, keyConfiguredOnServer: false, baseUrl: 'demo',
      };
      ext.modelConfigs = [...ext.modelConfigs.filter((entry) => entry.id !== item.id), item];
    }
  }

  async function request(command?: Command) {
    if (busy) return;
    notice = error = '';
    pending = command?.action ?? 'load';
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]);
    try {
      if (owner) {
        const response = await siteRequest<Settings>('models', command, command ? 'POST' : 'GET', signal);
        signal.throwIfAborted();
        if (!ready) return;
        if (command?.action === 'test') {
          const status = response.testStatus ?? ('id' in command
            ? response.models?.find((entry) => entry.id === command.id)?.lastStatus : undefined);
          if (status === 'ok') notice = $modelText.ok;
          else error = $modelText.error;
          if (!('id' in command)) {
            if (error) error += ' ' + $modelText.tested;
            else notice += ' ' + $modelText.tested;
          }
          if (!response.models) return;
        }
        // Never copy the account model list or request credentials into the persisted study record.
        remote = response;
        ext.aiRetryLimit = response.aiRetryLimit;
        ext.selectedModelId = response.selectedModelId;
        if (command && command.action !== 'test' && command.action !== 'retry') signalModelSelection(owner);
      } else if (command) demo(command);
      if (command?.action === 'add' || command?.action === 'edit' || command?.action === 'delete') begin();
      if (command && command.action !== 'test') notice = command.action === 'delete' ? $modelText.deleted : $modelText.saved;
    } catch (reason) {
      if (controller.signal.aborted || !ready) return;
      const code = reason instanceof SiteError ? reason.status : 0;
      if (code === 401 || code === 403) error = $modelText.denied;
      else if (code === 400 || code === 422) error = $modelText.invalid;
      else if (code === 409) error = $modelText.stale;
      else if (code === 429) error = $modelText.limited;
      else error = $modelText.failed;
    } finally {
      pending = '';
    }
  }

  function updateRetry(control: HTMLSelectElement) {
    const value = Number(control.value);
    control.value = String(retry);
    if (Number.isInteger(value) && value >= 0 && value <= 2) void request({ action: 'retry', retryLimit: value });
  }

  function test(entry: ModelConfigItem) {
    if (!owner || busy) return;
    if (window.confirm([$modelText.testConsent, entry.name, entry.model, entry.baseUrl].join('\n'))) {
      void request({ action: 'test', id: entry.id });
    }
  }

  function submit(preview: boolean) {
    if (busy || !model.trim() || (!preview && !name.trim())) return;
    notice = error = '';
    if (!preview && atLimit) { error = $modelText.maxModels; return; }
    if (owner && !endpoints.includes(endpoint)) { error = $modelText.choose; return; }
    const apiKey = owner ? keyField?.value.trim() : undefined;
    if (owner && !apiKey && (preview || !canKeep)) { error = $modelText.required; return; }
    const encoder = new TextEncoder();
    if (encoder.encode(model.trim()).length > 200 || (!preview && encoder.encode(name.trim()).length > 200)
      || encoder.encode(apiKey ?? '').length > 4096) {
      clearKey();
      error = $modelText.invalid;
      return;
    }
    if (preview && (!owner || !window.confirm([$modelText.testConsent, model.trim(), endpoint].join('\n')))) return;
    clearKey();
    if (preview) {
      if (apiKey) void request({ action: 'test', model: model.trim(), baseUrl: endpoint, apiKey });
      return;
    }
    void request({
      action: editing ? 'edit' : 'add', ...(editing ? { id: editing.id } : {}),
      name: name.trim(), model: model.trim(), baseUrl: endpoint, ...(apiKey ? { apiKey } : {}),
    });
  }

  onMount(() => {
    if (owner) void request();
    const unwatch = owner ? watchModelSelection(owner, () => void request()) : undefined;
    return () => { unwatch?.(); controller.abort(); clearKey(); };
  });
</script>

{#if ready}
  <div class="site-row header">
    <p class="site-note">{owner ? $modelText.workflow : $modelText.demo}</p>
    {#if owner}<button class="site-btn sm" disabled={busy} onclick={() => request()}>{$modelText.refresh}</button>{/if}
  </div>
  {#if error}<p role="alert" class="site-alert error">{error}</p>{/if}
  {#if notice}<p role="status" class="site-alert info">{notice}</p>{/if}
  {#if pending}<p role="status" class="site-note">{pending === 'test' ? $modelText.testing : $s.loading}</p>{/if}
  {#if !owner || remote}
    <div class="site-panel site-grid-2">
      <div>
        <span class="site-note">{$modelText.active}</span>
        <h2>{active?.name ?? $modelText.none}</h2>
      </div>
      <label class="site-field">
        <span>{$s.retryLimit}</span>
        <select value={retry} disabled={busy} onchange={(event) => updateRetry(event.currentTarget)}>
          {#each [0, 1, 2] as count}<option value={count}>{count}</option>{/each}
        </select>
      </label>
    </div>
    <h2>{$modelText.available} · {models.length}</h2>
    <div class="site-list">
      {#each models as entry (entry.id)}
        {@const current = entry.id === selected}
        {@const missing = entry.provider === 'custom' && !entry.keyConfiguredOnServer}
        <div class="site-list-row" class:current>
          <div class="model-info">
            <strong>{entry.name}</strong>
            <span class="site-pill" class:blue={current}>
              {entry.provider === 'custom' ? $modelText.custom : $modelText.official}
            </span>
            <div class="site-note">{entry.model}{#if owner && entry.provider === 'custom'} · {entry.baseUrl}{/if}</div>
            {#if owner}
              <div class="site-row">
                <span class="site-pill" class:green={entry.lastStatus === 'ok'} class:red={entry.lastStatus === 'error'}>
                  {!entry.enabled ? $modelText.disabled : missing ? $modelText.missing : $modelText[entry.lastStatus]}
                </span>
                {#if entry.lastTestedAt}
                  <span class="site-note">{formatDateTime(new Date(entry.lastTestedAt), $localeStore, $timeZoneStore)}</span>
                {/if}
              </div>
            {/if}
          </div>
          <div class="site-row">
            <button class="site-btn sm" class:primary={current} aria-pressed={current}
              disabled={busy || current || !entry.enabled || Boolean(owner && missing)}
              onclick={() => request({ action: 'select', id: entry.id })}>{current ? $modelText.selected : $modelText.select}</button>
            {#if owner}
              <button class="site-btn sm" disabled={busy || !entry.enabled || missing}
                onclick={() => test(entry)}>{$s.testRoute}</button>
            {/if}
            {#if entry.provider === 'custom'}
              <button class="site-btn sm" disabled={busy || Boolean(owner && !endpoints.length)}
                onclick={() => begin(entry)}>{$modelText.edit}</button>
              <button class="site-btn sm" disabled={busy} onclick={() => {
                if (window.confirm($modelText.remove + '\n' + entry.name)) void request({ action: 'delete', id: entry.id });
              }}>{$s.delete}</button>
            {/if}
          </div>
        </div>
      {:else}
        <p class="site-empty">{$s.noData}</p>
      {/each}
    </div>

    <h2>{editing ? $modelText.editModel : $s.addModel}</h2>
    {#if owner && !endpoints.length}
      <p class="site-note">{$modelText.noEndpoints}</p>
    {:else if atLimit}
      <p class="site-note">{$modelText.maxModels}</p>
    {:else}
      <form class="site-panel" autocomplete="off" bind:this={editor} onsubmit={(event) => { event.preventDefault(); submit(false); }}>
        <fieldset class="site-grid-2" disabled={busy}>
          <label class="site-field">
            <span>{$s.modelName}</span>
            <input required maxlength="200" bind:value={name} />
          </label>
          <label class="site-field">
            <span>{$s.modelId}</span>
            <input required maxlength="200" bind:value={model} spellcheck="false" />
          </label>
          {#if owner}
            <label class="site-field">
              <span>{$modelText.endpoint}</span>
              <select value={endpoint} required onchange={(event) => { clearKey(); endpoint = event.currentTarget.value; }}>
                <option value="">{$modelText.choose}</option>
                {#each endpoints as url}<option value={url}>{url}</option>{/each}
              </select>
            </label>
            <label class="site-field">
              <span>{$modelText.key}</span>
              <input type="password" bind:this={keyField} required={!canKeep} autocomplete="off" spellcheck="false"
                placeholder={canKeep ? $modelText.keep : ''} />
              {#if editing && !canKeep}<small>{$modelText.change}</small>{/if}
            </label>
          {/if}
        </fieldset>
        {#if owner}<p class="site-note">{$modelText.keyNote}</p>{/if}
        <div class="site-row">
          <button type="submit" class="site-btn primary sm" disabled={busy || !name.trim() || !model.trim()}>
            {editing ? $s.save : $s.addModel}
          </button>
          {#if owner}
            <button type="button" class="site-btn sm" disabled={busy || !model.trim() || !endpoint}
              onclick={() => submit(true)}>{$modelText.testDraft}</button>
          {/if}
          {#if editing}
            <button type="button" class="site-btn sm" disabled={busy} onclick={() => begin()}>{$s.cancel}</button>
          {/if}
        </div>
      </form>
    {/if}
  {/if}
{/if}

<style>
  h2 { font-size: 16px; font-weight: 650; margin: 16px 0 10px; overflow-wrap: anywhere; }
  .site-panel h2 { margin: 4px 0; }
  .header { justify-content: space-between; margin-block: 12px; }
  .site-list-row { flex-wrap: wrap; gap: 12px; }
  .model-info { overflow-wrap: anywhere; min-width: 0; }
  .model-info .site-row { margin-top: 6px; }
  .current { background: #f5f9ff; }
  form { display: grid; gap: 12px; }
  fieldset, .site-field { min-width: 0; }
  select { max-width: 100%; }
  @media(max-width: 620px) {
    .site-grid-2 { grid-template-columns: minmax(0, 1fr); }
    .site-list-row { align-items: start; flex-direction: column; }
  }
</style>
