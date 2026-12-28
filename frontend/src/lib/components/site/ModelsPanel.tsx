import * as View from '../../react/view';
import { derived } from '../../react/store';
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
  available: '可用模型',
  selected: '当前使用',
  select: '设为默认',
  official: '官方',
  custom: '自定义',
  missing: '服务端未配置',
  disabled: '已停用',
  endpoint: '服务地址',
  key: 'API 密钥',
  keyNote: '密钥只提交给服务器，不写入本地备份。请核对服务地址后再提交。',
  keep: '留空可保留原密钥',
  change: '更换服务地址必须重新输入密钥',
  required: '请填写有效密钥。',
  untested: '未测试',
  ok: '测试通过',
  error: '测试未通过',
  testing: '正在测试…',
  testConsent: '将向以下模型发送真实测试请求，可能消耗额度。是否继续？',
  remove: '确认删除以下自定义模型及对应密钥？',
  edit: '编辑',
  editModel: '编辑自定义模型',
  testDraft: '保存前测试',
  tested: '测试后已清空密钥，保存时请重新输入。',
  refresh: '刷新',
  noEndpoints: '服务端尚未开放自定义模型地址。',
  choose: '请选择服务端允许的地址',
  failed: '操作未完成，请刷新后核对模型设置。',
  denied: '登录状态已变化，请重新登录。',
  invalid: '请检查名称、模型标识、服务地址和密钥。',
  limited: '请求过于频繁，请稍后重试。',
  active: '全局默认模型',
  none: '未选择',
  deleted: '模型已删除',
  saved: '模型设置已更新',
};
const en: typeof zh = {
  maxModels: 'You can save up to 10 custom models. Remove an unused model first.',
  stale: 'Model settings changed elsewhere. Refresh before continuing.',
  workflow: 'Little A and Workflow use this model for tutoring, generation and marking.',
  demo: 'Guest demo changes stay in this browser. No keys or model calls are used.',
  available: 'Available models',
  selected: 'Selected',
  select: 'Set default',
  official: 'Official',
  custom: 'Custom',
  missing: 'Not configured',
  disabled: 'Disabled',
  endpoint: 'Endpoint',
  key: 'API key',
  keyNote: 'Keys are submitted to the server and excluded from local backups. Verify the endpoint before saving.',
  keep: 'Leave blank to keep the current key',
  change: 'A new endpoint requires a new key',
  required: 'Enter a valid key.',
  untested: 'Not tested',
  ok: 'Test passed',
  error: 'Test failed',
  testing: 'Testing…',
  testConsent: 'A real request will be sent to this model and may use credits. Continue?',
  remove: 'Delete this custom model and its key?',
  edit: 'Edit',
  editModel: 'Edit custom model',
  testDraft: 'Test before saving',
  tested: 'The key was cleared after testing. Enter it again to save.',
  refresh: 'Refresh',
  noEndpoints: 'No custom endpoints are enabled on the server.',
  choose: 'Select an allowed endpoint',
  failed: 'The operation did not complete. Refresh to verify settings.',
  denied: 'Your session changed. Sign in again.',
  invalid: 'Check the name, model ID, endpoint and key.',
  limited: 'Too many requests. Try again later.',
  active: 'Global default',
  none: 'None selected',
  deleted: 'Model deleted',
  saved: 'Model settings updated',
};
const modelText = derived(localeStore, (locale) => (locale.startsWith('zh') ? zh : en));

import './ModelsPanel.css';
import { onMount } from '../../react/view';
import { authStore, timeZoneStore } from '../../auth';
import { formatDateTime } from '../../format';
import { siteText as s } from '../../i18n/site';
import { siteRequest, SiteError } from '../../site/backend';
import { watchModelSelection, signalModelSelection } from '../../site/model-selection';
type ViewProps = { owner: string | null; ext: ExtendedSiteState };
const ModelsPanel = View.component<ViewProps>(function ModelsPanel(__input) {
  const owner = View.prop(__input, 'owner');
  const ext = View.prop(__input, 'ext');
  const ready = View.computed(() =>
    owner.value
      ? authStore.value.authenticated && authStore.value.user?.id === owner.value
      : !authStore.value.user && !authStore.value.authenticated && !authStore.value.error,
  );
  const controller = new AbortController();
  const remote = View.state<Settings>();
  const pending = View.state('');
  const notice = View.state('');
  const error = View.state('');
  const editing = View.state<ModelConfigItem>();
  const name = View.state('');
  const model = View.state('');
  const endpoint = View.state('');
  const keyField = View.state<HTMLInputElement>();
  const editor = View.state<HTMLFormElement>();
  const models = View.computed(() => (owner.value ? (remote.value?.models ?? []) : ext.value.modelConfigs));
  const selected = View.computed(() => (owner.value ? remote.value?.selectedModelId : ext.value.selectedModelId));
  const retry = View.computed(() => (owner.value ? remote.value?.aiRetryLimit : ext.value.aiRetryLimit));
  const endpoints = View.computed(() => remote.value?.allowedEndpoints ?? []);
  const canKeep = View.computed(() =>
    Boolean(editing.value?.keyConfiguredOnServer && editing.value.baseUrl === endpoint.value),
  );
  const active = View.computed(() => models.value.find((entry) => entry.id === selected.value));
  const atLimit = View.computed(
    () => owner.value && !editing.value && models.value.filter((entry) => entry.provider === 'custom').length >= 10,
  );
  const busy = View.computed(() => Boolean(pending.value) || !ready.value);

  function clearKey() {
    if (keyField.value) keyField.value.value = '';
  }

  function begin(entry?: ModelConfigItem) {
    clearKey();
    editing.value = entry;
    name.value = entry?.name ?? '';
    model.value = entry?.model ?? '';
    endpoint.value = entry && endpoints.value.includes(entry.baseUrl) ? entry.baseUrl : '';
    if (entry) editor.value?.scrollIntoView({ block: 'nearest' });
  }

  function demo(command: Command) {
    if (command.action === 'retry') ext.value.aiRetryLimit = command.retryLimit;
    if (command.action === 'select') ext.value.selectedModelId = command.id;
    if (command.action === 'delete') {
      ext.value.modelConfigs = ext.value.modelConfigs.filter((entry) => entry.id !== command.id);
      if (ext.value.selectedModelId === command.id) ext.value.selectedModelId = ext.value.modelConfigs[0]?.id ?? '';
    }
    if (command.action === 'add' || command.action === 'edit') {
      const item: ModelConfigItem = {
        id: command.id ?? crypto.randomUUID(),
        name: command.name,
        model: command.model,
        provider: 'custom',
        enabled: true,
        lastStatus: 'untested',
        lastTestedAt: null,
        keyConfiguredOnServer: false,
        baseUrl: 'demo',
      };
      ext.value.modelConfigs = [...ext.value.modelConfigs.filter((entry) => entry.id !== item.id), item];
    }
  }

  async function request(command?: Command) {
    if (busy.value) return;
    notice.value = error.value = '';
    pending.value = command?.action ?? 'load';
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]);
    try {
      if (owner.value) {
        const response = await siteRequest<Settings>('models', command, command ? 'POST' : 'GET', signal);
        signal.throwIfAborted();
        if (!ready.value) return;
        if (command?.action === 'test') {
          const status =
            response.testStatus ??
            ('id' in command ? response.models?.find((entry) => entry.id === command.id)?.lastStatus : undefined);
          if (status === 'ok') notice.value = modelText.value.ok;
          else error.value = modelText.value.error;
          if (!('id' in command)) {
            if (error.value) error.value += ' ' + modelText.value.tested;
            else notice.value += ' ' + modelText.value.tested;
          }
          if (!response.models) return;
        }
        // Never copy the account model list or request credentials into the persisted study record.
        remote.value = response;
        ext.value.aiRetryLimit = response.aiRetryLimit;
        ext.value.selectedModelId = response.selectedModelId;
        if (command && command.action !== 'test' && command.action !== 'retry') signalModelSelection(owner.value);
      } else if (command) demo(command);
      if (command?.action === 'add' || command?.action === 'edit' || command?.action === 'delete') begin();
      if (command && command.action !== 'test')
        notice.value = command.action === 'delete' ? modelText.value.deleted : modelText.value.saved;
    } catch (reason) {
      if (controller.signal.aborted || !ready.value) return;
      const code = reason instanceof SiteError ? reason.status : 0;
      if (code === 401 || code === 403) error.value = modelText.value.denied;
      else if (code === 400 || code === 422) error.value = modelText.value.invalid;
      else if (code === 409) error.value = modelText.value.stale;
      else if (code === 429) error.value = modelText.value.limited;
      else error.value = modelText.value.failed;
    } finally {
      pending.value = '';
    }
  }

  function updateRetry(control: HTMLSelectElement) {
    const value = Number(control.value);
    control.value = String(retry.value);
    if (Number.isInteger(value) && value >= 0 && value <= 2) void request({ action: 'retry', retryLimit: value });
  }

  function test(entry: ModelConfigItem) {
    if (!owner.value || busy.value) return;
    if (window.confirm([modelText.value.testConsent, entry.name, entry.model, entry.baseUrl].join('\n'))) {
      void request({ action: 'test', id: entry.id });
    }
  }

  function submit(preview: boolean) {
    if (busy.value || !model.value.trim() || (!preview && !name.value.trim())) return;
    notice.value = error.value = '';
    if (!preview && atLimit.value) {
      error.value = modelText.value.maxModels;
      return;
    }
    if (owner.value && !endpoints.value.includes(endpoint.value)) {
      error.value = modelText.value.choose;
      return;
    }
    const apiKey = owner.value ? keyField.value?.value.trim() : undefined;
    if (owner.value && !apiKey && (preview || !canKeep.value)) {
      error.value = modelText.value.required;
      return;
    }
    const encoder = new TextEncoder();
    if (
      encoder.encode(model.value.trim()).length > 200 ||
      (!preview && encoder.encode(name.value.trim()).length > 200) ||
      encoder.encode(apiKey ?? '').length > 4096
    ) {
      clearKey();
      error.value = modelText.value.invalid;
      return;
    }
    if (
      preview &&
      (!owner.value || !window.confirm([modelText.value.testConsent, model.value.trim(), endpoint.value].join('\n')))
    )
      return;
    clearKey();
    if (preview) {
      if (apiKey) void request({ action: 'test', model: model.value.trim(), baseUrl: endpoint.value, apiKey });
      return;
    }
    void request({
      action: editing.value ? 'edit' : 'add',
      ...(editing.value ? { id: editing.value.id } : {}),
      name: name.value.trim(),
      model: model.value.trim(),
      baseUrl: endpoint.value,
      ...(apiKey ? { apiKey } : {}),
    });
  }

  onMount(() => {
    if (owner.value) void request();
    const unwatch = owner.value ? watchModelSelection(owner.value, () => void request()) : undefined;
    return () => {
      unwatch?.();
      controller.abort();
      clearKey();
    };
  });
  return () => (
    <>
      {' '}
      {ready.value ? (
        <>
          <div className={View.classes('site-row header', 'view-modelspanel')}>
            <p className={View.classes('site-note', 'view-modelspanel')}>
              {owner.value ? modelText.value.workflow : modelText.value.demo}
            </p>
            {owner.value ? (
              <button
                disabled={busy.value}
                onClick={() => request()}
                className={View.classes('site-btn sm', 'view-modelspanel')}
              >
                {modelText.value.refresh}
              </button>
            ) : null}
          </div>
          {error.value ? (
            <p role="alert" className={View.classes('site-alert error', 'view-modelspanel')}>
              {error.value}
            </p>
          ) : null}
          {notice.value ? (
            <p role="status" className={View.classes('site-alert info', 'view-modelspanel')}>
              {notice.value}
            </p>
          ) : null}
          {pending.value ? (
            <p role="status" className={View.classes('site-note', 'view-modelspanel')}>
              {pending.value === 'test' ? modelText.value.testing : s.value.loading}
            </p>
          ) : null}
          {!owner.value || remote.value ? (
            <>
              <div className={View.classes('site-panel site-grid-2', 'view-modelspanel')}>
                <div className="view-modelspanel">
                  <span className={View.classes('site-note', 'view-modelspanel')}>{modelText.value.active}</span>
                  <h2 className="view-modelspanel">{active.value?.name ?? modelText.value.none}</h2>
                </div>
                <label className={View.classes('site-field', 'view-modelspanel')}>
                  <span className="view-modelspanel">{s.value.retryLimit}</span>
                  <select
                    value={retry.value}
                    disabled={busy.value}
                    onChange={(event) => updateRetry(event.currentTarget)}
                    className="view-modelspanel"
                  >
                    {View.items([0, 1, 2]).map((count, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <option value={count} className="view-modelspanel">
                            {count}
                          </option>
                        }
                      </View.Fragment>
                    ))}
                  </select>
                </label>
              </div>
              <h2 className="view-modelspanel">
                {modelText.value.available}
                {' · '}
                {models.value.length}
              </h2>
              <div className={View.classes('site-list', 'view-modelspanel')}>
                {View.items(models.value).length ? (
                  View.items(models.value).map((entry, __index) => (
                    <View.Fragment key={View.keyFor(entry.id)}>
                      {(() => {
                        const current = entry.id === selected.value;
                        const missing = entry.provider === 'custom' && !entry.keyConfiguredOnServer;
                        return (
                          <div className={View.classes('site-list-row', current && 'current', 'view-modelspanel')}>
                            <div className={View.classes('model-info', 'view-modelspanel')}>
                              <strong className="view-modelspanel">{entry.name}</strong>
                              <span className={View.classes('site-pill', current && 'blue', 'view-modelspanel')}>
                                {entry.provider === 'custom' ? modelText.value.custom : modelText.value.official}
                              </span>
                              <div className={View.classes('site-note', 'view-modelspanel')}>
                                {entry.model}
                                {owner.value && entry.provider === 'custom' ? (
                                  <>
                                    {' · '}
                                    {entry.baseUrl}
                                  </>
                                ) : null}
                              </div>
                              {owner.value ? (
                                <div className={View.classes('site-row', 'view-modelspanel')}>
                                  <span
                                    className={View.classes(
                                      'site-pill',
                                      entry.lastStatus === 'ok' && 'green',
                                      entry.lastStatus === 'error' && 'red',
                                      'view-modelspanel',
                                    )}
                                  >
                                    {!entry.enabled
                                      ? modelText.value.disabled
                                      : missing
                                        ? modelText.value.missing
                                        : modelText.value[entry.lastStatus]}
                                  </span>
                                  {entry.lastTestedAt ? (
                                    <span className={View.classes('site-note', 'view-modelspanel')}>
                                      {formatDateTime(
                                        new Date(entry.lastTestedAt),
                                        localeStore.value,
                                        timeZoneStore.value,
                                      )}
                                    </span>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                            <div className={View.classes('site-row', 'view-modelspanel')}>
                              <button
                                aria-pressed={current}
                                disabled={busy.value || current || !entry.enabled || Boolean(owner.value && missing)}
                                onClick={() => request({ action: 'select', id: entry.id })}
                                className={View.classes('site-btn sm', current && 'primary', 'view-modelspanel')}
                              >
                                {current ? modelText.value.selected : modelText.value.select}
                              </button>
                              {owner.value ? (
                                <button
                                  disabled={busy.value || !entry.enabled || missing}
                                  onClick={() => test(entry)}
                                  className={View.classes('site-btn sm', 'view-modelspanel')}
                                >
                                  {s.value.testRoute}
                                </button>
                              ) : null}
                              {entry.provider === 'custom' ? (
                                <>
                                  <button
                                    disabled={busy.value || Boolean(owner.value && !endpoints.value.length)}
                                    onClick={() => begin(entry)}
                                    className={View.classes('site-btn sm', 'view-modelspanel')}
                                  >
                                    {modelText.value.edit}
                                  </button>
                                  <button
                                    disabled={busy.value}
                                    onClick={() => {
                                      if (window.confirm(modelText.value.remove + '\n' + entry.name))
                                        void request({ action: 'delete', id: entry.id });
                                    }}
                                    className={View.classes('site-btn sm', 'view-modelspanel')}
                                  >
                                    {s.value.delete}
                                  </button>
                                </>
                              ) : null}
                            </div>
                          </div>
                        );
                      })()}
                    </View.Fragment>
                  ))
                ) : (
                  <p className={View.classes('site-empty', 'view-modelspanel')}>{s.value.noData}</p>
                )}
              </div>
              <h2 className="view-modelspanel">{editing.value ? modelText.value.editModel : s.value.addModel}</h2>
              {owner.value && !endpoints.value.length ? (
                <p className={View.classes('site-note', 'view-modelspanel')}>{modelText.value.noEndpoints}</p>
              ) : (
                <>
                  {atLimit.value ? (
                    <p className={View.classes('site-note', 'view-modelspanel')}>{modelText.value.maxModels}</p>
                  ) : (
                    <form
                      autoComplete="off"
                      onSubmit={(event) => {
                        event.preventDefault();
                        submit(false);
                      }}
                      className={View.classes('site-panel', 'view-modelspanel')}
                      ref={View.refFor(__input, 'editor', (__node) => {
                        editor.value = __node;
                      })}
                    >
                      <fieldset disabled={busy.value} className={View.classes('site-grid-2', 'view-modelspanel')}>
                        <label className={View.classes('site-field', 'view-modelspanel')}>
                          <span className="view-modelspanel">{s.value.modelName}</span>
                          <input
                            required={true}
                            maxLength={200}
                            className="view-modelspanel"
                            value={name.value ?? ''}
                            onInput={(__event) => {
                              name.value = View.inputValue(__event.currentTarget, name.value);
                            }}
                          />
                        </label>
                        <label className={View.classes('site-field', 'view-modelspanel')}>
                          <span className="view-modelspanel">{s.value.modelId}</span>
                          <input
                            required={true}
                            maxLength={200}
                            spellCheck="false"
                            className="view-modelspanel"
                            value={model.value ?? ''}
                            onInput={(__event) => {
                              model.value = View.inputValue(__event.currentTarget, model.value);
                            }}
                          />
                        </label>
                        {owner.value ? (
                          <>
                            <label className={View.classes('site-field', 'view-modelspanel')}>
                              <span className="view-modelspanel">{modelText.value.endpoint}</span>
                              <select
                                value={endpoint.value}
                                required={true}
                                onChange={(event) => {
                                  clearKey();
                                  endpoint.value = event.currentTarget.value;
                                }}
                                className="view-modelspanel"
                              >
                                <option value="" className="view-modelspanel">
                                  {modelText.value.choose}
                                </option>
                                {View.items(endpoints.value).map((url, __index) => (
                                  <View.Fragment key={View.keyFor(__index)}>
                                    {
                                      <option value={url} className="view-modelspanel">
                                        {url}
                                      </option>
                                    }
                                  </View.Fragment>
                                ))}
                              </select>
                            </label>
                            <label className={View.classes('site-field', 'view-modelspanel')}>
                              <span className="view-modelspanel">{modelText.value.key}</span>
                              <input
                                type="password"
                                required={!canKeep.value}
                                autoComplete="off"
                                spellCheck="false"
                                placeholder={canKeep.value ? modelText.value.keep : ''}
                                className="view-modelspanel"
                                ref={View.refFor(__input, 'keyField', (__node) => {
                                  keyField.value = __node;
                                })}
                              />
                              {editing.value && !canKeep.value ? (
                                <small className="view-modelspanel">{modelText.value.change}</small>
                              ) : null}
                            </label>
                          </>
                        ) : null}
                      </fieldset>
                      {owner.value ? (
                        <p className={View.classes('site-note', 'view-modelspanel')}>{modelText.value.keyNote}</p>
                      ) : null}
                      <div className={View.classes('site-row', 'view-modelspanel')}>
                        <button
                          type="submit"
                          disabled={busy.value || !name.value.trim() || !model.value.trim()}
                          className={View.classes('site-btn primary sm', 'view-modelspanel')}
                        >
                          {editing.value ? s.value.save : s.value.addModel}
                        </button>
                        {owner.value ? (
                          <button
                            type="button"
                            disabled={busy.value || !model.value.trim() || !endpoint.value}
                            onClick={() => submit(true)}
                            className={View.classes('site-btn sm', 'view-modelspanel')}
                          >
                            {modelText.value.testDraft}
                          </button>
                        ) : null}
                        {editing.value ? (
                          <button
                            type="button"
                            disabled={busy.value}
                            onClick={() => begin()}
                            className={View.classes('site-btn sm', 'view-modelspanel')}
                          >
                            {s.value.cancel}
                          </button>
                        ) : null}
                      </div>
                    </form>
                  )}
                </>
              )}
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
});
export default ModelsPanel;
