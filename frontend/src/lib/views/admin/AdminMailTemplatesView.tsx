import * as View from '../../react/view';
import Page from '../../components/ui/Page';
import { onMount } from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError } from '../../api';
import type { AdminMailTemplatesResponse, AdminMailTemplatePreview } from '../../api';
import AdminNav from './AdminNav';
import Button from '../../components/ui/Button';
import HelpTip from '../../components/ui/HelpTip';
import { toast } from '../../components/ui/toast';
import Badge from '../../components/ui/Badge';
import Select from '../../components/ui/Select';
import MailPreviewFrame from '../../components/MailPreviewFrame';
import Skeleton from '../../components/ui/Skeleton';
import { draftFor } from '../../mail-template-draft';
import { Eye, RefreshCw, RotateCcw, Send } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: AdminMailTemplatesResponse | null;
  /** When embedded in the "mail" page it no longer renders the page-level width, page title and sidebar navigation (nesting twice would duplicate them). */
  embedded?: boolean;
}
type ViewProps = Props;
const AdminMailTemplatesView = View.component<ViewProps>(function AdminMailTemplatesView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);
  const embedded = View.prop(__input, 'embedded', () => false);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<AdminMailTemplatesResponse | null>(initialData.value);

  // The (type, language) the admin explicitly picked; an empty string means "not picked yet", in which case the default is used. The default is **derived** rather than
  // assigned inside onMount: a derived holds during server-side rendering as well (onMount does not run), so the page structure does not depend on a side effect.
  const typeChoice = View.state('');
  const localeChoice = View.state('');
  const subject = View.state('');
  const body = View.state('');
  const preview = View.state<AdminMailTemplatePreview | null>(null);

  // Which action is in flight: only its button spins, the other buttons are disabled along with it, avoiding two interleaved write operations.
  const pending = View.state<'save' | 'restore' | 'preview' | 'test' | null>(null);
  const busy = View.computed(() => pending.value !== null);

  // Only holds local validation errors from before submission (empty body); request outcomes go through toast.
  const invalid = View.state(false);

  const types = View.computed(() => data.value?.types ?? []);
  const locales = View.computed(() => data.value?.locales ?? []);
  const selectedType = View.computed(() => typeChoice.value || types.value[0]?.type || '');
  const selectedLocale = View.computed(
    () => localeChoice.value || data.value?.site_default_locale || locales.value[0] || '',
  );
  const currentType = View.computed(() => types.value.find((item) => item.type === selectedType.value) ?? null);
  const currentRow = View.computed(
    () =>
      (data.value?.rows ?? []).find((row) => row.type === selectedType.value && row.locale === selectedLocale.value) ??
      null,
  );

  /** The built-in body for this type and language; it is what the editor is prefilled with when there is no custom template. */
  const currentDefault = View.computed(
    () =>
      (data.value?.defaults ?? []).find(
        (item) => item.type === selectedType.value && item.locale === selectedLocale.value,
      ) ?? null,
  );

  // The display name is taken from the same-named type on the notification preferences page in the SPA language pack (settings.notifications.type.<type>).
  // The label_key the server provides belongs to the server template's mail.prefs.type.* namespace, and the SPA language pack has no such group of keys,
  // so translating with it directly would show the raw key name to the admin.
  const typeOptions = View.computed(() =>
    types.value.map((item) => ({ value: item.type, label: t.value('settings.notifications.type.' + item.type) })),
  );
  const localeOptions = View.computed(() => locales.value.map((code) => ({ value: code, label: code })));

  /** Draft a draft: load the custom one if present, otherwise **prefill the built-in default body** (the initial-value rule and its use cases live in
   *  mail-template-draft.ts). It only reads currentRow/currentDefault, so typing cannot feed back and overwrite it. */
  View.watch(() => {
    const draft = draftFor(currentRow.value, currentDefault.value);
    subject.value = draft.subject;
    body.value = draft.body;
    preview.value = null;
    invalid.value = false;
  });

  function loadErrorKey(): string {
    if (
      loadError.value instanceof ApiClientError &&
      (loadError.value.isUnauthorized || loadError.value.status === 403)
    ) {
      return 'admin.error.forbidden';
    }
    return 'admin.mail.load_failed';
  }

  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      data.value = await apiClient.getAdminMailTemplates();
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      void load();
    }
  });

  /** Map the stable code returned by the server to a localized hint; the English message is not parsed. */
  function errorKeyFor(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    switch (code) {
      case 'invalid_template':
        return 'admin.mail.error.invalid_template';
      case 'mail_not_configured':
        return 'admin.mail.error.mail_not_configured';
      case 'save_failed':
      case 'delete_failed':
        return 'admin.mail.error.save_failed';
      default:
        return 'admin.mail.error.generic';
    }
  }

  async function save(): Promise<void> {
    invalid.value = !body.value.trim();
    if (invalid.value) return;
    pending.value = 'save';
    try {
      await apiClient.saveAdminMailTemplate(selectedType.value, selectedLocale.value, {
        subject: subject.value,
        body_md: body.value,
      });
      await load();
      toast.success(t.value('admin.mail.saved'));
    } catch (err) {
      toast.error(t.value(errorKeyFor(err)));
    } finally {
      pending.value = null;
    }
  }

  async function remove(): Promise<void> {
    pending.value = 'restore';
    try {
      await apiClient.deleteAdminMailTemplate(selectedType.value, selectedLocale.value);
      await load();
      toast.success(t.value('admin.mail.restored'));
    } catch (err) {
      toast.error(t.value(errorKeyFor(err)));
    } finally {
      pending.value = null;
    }
  }

  async function runPreview(): Promise<void> {
    pending.value = 'preview';
    try {
      preview.value = await apiClient.previewAdminMailTemplate({
        type: selectedType.value,
        locale: selectedLocale.value,
        subject: subject.value,
        body_md: body.value,
      });
    } catch (err) {
      toast.error(t.value(errorKeyFor(err)));
    } finally {
      pending.value = null;
    }
  }

  async function sendTest(): Promise<void> {
    pending.value = 'test';
    try {
      await apiClient.testAdminMailTemplate({
        type: selectedType.value,
        locale: selectedLocale.value,
        subject: subject.value,
        body_md: body.value,
      });
      toast.success(t.value('admin.mail.test_queued'));
    } catch (err) {
      toast.error(t.value(errorKeyFor(err)));
    } finally {
      pending.value = null;
    }
  }
  return () => (
    <Page
      embedded={embedded.value}
      testId="admin-mail-templates"
      class={embedded.value ? 'space-y-5' : 'space-y-6'}
      children={() => (
        <>
          {!embedded.value ? (
            <>
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">{t.value('admin.mail.heading')}</h1>
              <p className="mt-2 text-sm text-muted-foreground">{t.value('admin.mail.intro')}</p>
              <div className="mt-6">
                <AdminNav />
              </div>
            </>
          ) : null}
          {loading.value ? (
            <Skeleton testId="admin-mail-templates-loading" label={t.value('common.loading')} lines={3} />
          ) : (
            <>
              {loadError.value ? (
                <div className="py-8 text-center">
                  <p
                    role="alert"
                    data-testid="admin-mail-templates-failed"
                    className="text-sm text-destructive-foreground"
                  >
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    variant="outline"
                    size="lg"
                    testId="admin-mail-templates-retry"
                    onclick={load}
                    class="mt-4"
                    children={() => (
                      <>
                        <RefreshCw aria-hidden="true" className="size-4" />
                        <span>{t.value('common.retry')}</span>
                      </>
                    )}
                  />
                </div>
              ) : (
                <>
                  {data.value ? (
                    <div className="space-y-6">
                      <div className="grid gap-5 sm:grid-cols-2">
                        <div>
                          <span className="block text-sm font-medium text-foreground">
                            {t.value('admin.mail.type_label')}
                          </span>
                          <Select
                            testId="admin-mail-template-type"
                            value={selectedType.value}
                            onValueChange={(value: string) => (typeChoice.value = value)}
                            options={typeOptions.value}
                            ariaLabel={t.value('admin.mail.type_label')}
                            class="mt-1.5 w-full"
                          />
                        </div>
                        <div>
                          <span className="block text-sm font-medium text-foreground">
                            {t.value('admin.mail.locale_label')}
                          </span>
                          <Select
                            testId="admin-mail-template-locale"
                            value={selectedLocale.value}
                            onValueChange={(value: string) => (localeChoice.value = value)}
                            options={localeOptions.value}
                            ariaLabel={t.value('admin.mail.locale_label')}
                            class="mt-1.5 w-full"
                          />
                        </div>
                      </div>
                      <div className="space-y-1 text-xs text-muted-foreground">
                        <p data-testid="admin-mail-template-fallback">
                          {t.value('admin.mail.fallback_hint', { locale: data.value.site_default_locale || '—' })}
                        </p>
                        <p data-testid="admin-mail-template-prefill">
                          {t.value(currentRow.value ? 'admin.mail.prefill_custom' : 'admin.mail.prefill_builtin')}
                        </p>
                      </div>
                      <div>
                        <label
                          htmlFor="admin-mail-template-subject"
                          className="block text-sm font-medium text-foreground"
                        >
                          {t.value('admin.mail.subject_label')}
                        </label>
                        <input
                          id="admin-mail-template-subject"
                          data-testid="admin-mail-template-subject"
                          className="field-input mt-1.5 w-full text-sm"
                          value={subject.value ?? ''}
                          onInput={(__event) => {
                            subject.value = View.inputValue(__event.currentTarget, subject.value);
                          }}
                        />
                        <p className="mt-1.5 text-xs text-muted-foreground">{t.value('admin.mail.subject_hint')}</p>
                      </div>
                      <div>
                        <div className="flex items-center gap-1">
                          <span className="text-sm font-medium text-foreground">
                            {t.value('admin.mail.body_label')}
                          </span>
                          <HelpTip
                            testId="admin-mail-template-body-help"
                            label={t.value('admin.mail.body_label')}
                            text={t.value('admin.mail.body_hint')}
                          />
                        </div>{' '}
                        <div data-testid="admin-mail-template-body" className="mt-1.5">
                          <textarea
                            className="w-full rounded-lg border border-border bg-background p-3 font-mono text-sm"
                            rows={12}
                            aria-label={t.value('admin.mail.body_label')}
                            data-testid="admin-mail-template-body-field"
                            value={body.value}
                            onChange={event => {body.value = event.currentTarget.value;}}
                          />
                        </div>
                      </div>
                      {currentType.value ? (
                        <div data-testid="admin-mail-template-vars">
                          <span className="block text-sm font-medium text-foreground">
                            {t.value('admin.mail.vars_heading')}
                          </span>
                          <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
                            {View.items(currentType.value.vars).map((variable, __index) => (
                              <View.Fragment key={View.keyFor(variable.name)}>
                                {
                                  <li className="flex flex-wrap items-baseline gap-2 px-3 py-2 text-xs">
                                    <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                                      {`{{${variable.name}}}`}
                                    </code>
                                    {variable.required ? (
                                      <Badge
                                        variant="warning"
                                        testId="admin-mail-template-var-required"
                                        children={() => variable.name}
                                      />
                                    ) : null}
                                    <span className="text-muted-foreground">{t.value(variable.note_key)}</span>
                                  </li>
                                }
                              </View.Fragment>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            variant="primary"
                            size="lg"
                            testId="admin-mail-template-save"
                            loading={pending.value === 'save'}
                            disabled={busy.value}
                            onclick={save}
                            children={() => <>{t.value('admin.mail.save')}</>}
                          />
                          <Button
                            variant="outline"
                            size="lg"
                            testId="admin-mail-template-preview"
                            loading={pending.value === 'preview'}
                            disabled={busy.value}
                            onclick={runPreview}
                            children={() => (
                              <>
                                <Eye aria-hidden="true" className="size-4" />
                                <span>{t.value('admin.mail.preview')}</span>
                              </>
                            )}
                          />
                          <Button
                            variant="outline"
                            size="lg"
                            testId="admin-mail-template-test"
                            loading={pending.value === 'test'}
                            disabled={busy.value}
                            onclick={sendTest}
                            children={() => (
                              <>
                                <Send aria-hidden="true" className="size-4" />
                                <span>{t.value('admin.mail.test')}</span>
                              </>
                            )}
                          />
                          <Button
                            variant="ghost"
                            size="lg"
                            testId="admin-mail-template-restore"
                            loading={pending.value === 'restore'}
                            disabled={busy.value || !currentRow.value}
                            onclick={remove}
                            title={t.value('admin.mail.restore_hint')}
                            children={() => (
                              <>
                                <RotateCcw aria-hidden="true" className="size-4" />
                                <span>{t.value('admin.mail.restore')}</span>
                              </>
                            )}
                          />
                        </div>
                        <p data-testid="admin-mail-template-state" className="text-xs text-muted-foreground">
                          {currentRow.value
                            ? `${t.value('admin.mail.custom_badge')} · ${t.value('admin.mail.updated_at', { time: currentRow.value.updated_at })}`
                            : t.value('admin.mail.builtin_badge')}
                        </p>
                        {invalid.value ? (
                          <p
                            role="alert"
                            data-testid="admin-mail-template-invalid"
                            className="text-sm text-destructive-foreground"
                          >
                            {t.value('admin.mail.empty_body')}
                          </p>
                        ) : null}
                      </div>
                      {preview.value ? (
                        <>
                          {' '}
                          <div className="overflow-hidden rounded-lg border border-border animate-in fade-in-0 duration-200">
                            <div className="border-b border-border bg-surface px-4 py-2.5">
                              <p className="text-xs text-muted-foreground">{t.value('admin.mail.preview_heading')}</p>
                              <p
                                data-testid="admin-mail-template-preview-subject"
                                className="text-sm font-medium text-foreground"
                              >
                                {preview.value.subject}
                              </p>
                            </div>
                            <div className="grid divide-y divide-border lg:grid-cols-2 lg:divide-x lg:divide-y-0">
                              <div className="p-4">
                                <h3 className="text-xs text-muted-foreground">{t.value('admin.mail.preview_html')}</h3>{' '}
                                <div data-testid="admin-mail-template-preview-html" className="mt-2">
                                  <MailPreviewFrame
                                    html={preview.value.html}
                                    title={t.value('admin.mail.preview_html')}
                                    testId="admin-mail-template-preview-frame"
                                  />
                                </div>
                              </div>
                              <div className="p-4">
                                <h3 className="text-xs text-muted-foreground">{t.value('admin.mail.preview_text')}</h3>
                                <pre
                                  data-testid="admin-mail-template-preview-text"
                                  className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-md bg-surface p-4 text-xs text-foreground/80"
                                >
                                  {preview.value.text}
                                </pre>
                              </div>
                            </div>
                          </div>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </>
          )}
        </>
      )}
    />
  );
});
export default AdminMailTemplatesView;
