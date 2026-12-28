import * as View from '../react/view';
import SettingsSection from '../components/ui/SettingsSection';
import { onMount } from '../react/view';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type { NotificationPrefsResponse, UpdateNotificationPrefsRequest } from '../api';
import Select from '../components/ui/Select';
import Checkbox from '../components/ui/Checkbox';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import { toast } from '../components/ui/toast';
import { RefreshCw } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialData?: NotificationPrefsResponse | null;
}
type ViewProps = Props;
const NotificationPrefsView = View.component<ViewProps>(function NotificationPrefsView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialData = View.prop(__input, 'initialData', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const data = View.state<NotificationPrefsResponse | null>(initialData.value);

  // Checkbox state is stored by type id; keys missing from the map are treated as off, consistent with the server.
  const choices = View.state<Record<string, boolean>>(initialData.value ? choiceMap(initialData.value) : {});

  // Value of the send-time dropdown: '' = site default (null), everything else is '0'–'23'.
  const reminderHour = View.state<string>(initialData.value ? hourValue(initialData.value.reminder_hour) : '');

  const saving = View.state(false);

  const hours = Array.from({ length: 24 }, (_, h) => h);

  /** A test account has class-A switches rendered off and locked for a different reason than the normal class-A lock. */
  function lockedHint(item: { locked_reason?: string }): string {
    return item.locked_reason === 'test_account'
      ? t.value('settings.notifications.locked_test_account')
      : t.value('settings.notifications.locked');
  }

  /** Flatten the response's per-type switches into a {type: enabled} checkbox map. */
  function choiceMap(resp: NotificationPrefsResponse): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const group of resp.groups) {
      for (const item of group.types) {
        out[item.type] = item.enabled;
      }
    }
    return out;
  }

  /** Send hour to dropdown value: null = site default (empty string), 0–23 become decimal strings. */
  function hourValue(hour: number | null): string {
    return hour === null || hour === undefined ? '' : String(hour);
  }

  /** Overwrite local state with the server response, so the UI only reflects values the server has confirmed. */
  function applyData(resp: NotificationPrefsResponse): void {
    data.value = resp;
    choices.value = choiceMap(resp);
    reminderHour.value = hourValue(resp.reminder_hour);
  }

  /** Read the preferences; being logged out is decided by the server's 401, the frontend does not guess. */
  async function load(): Promise<void> {
    loading.value = true;
    loadError.value = null;
    try {
      applyData(await apiClient.getNotificationPrefs());
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  function loadErrorKey(): string {
    if (loadError.value instanceof ApiClientError && loadError.value.isUnauthorized) return 'error.unauthorized';
    return 'settings.notifications.failed';
  }

  /** Stable error code → localized key; unknown codes fall back to the generic failure message. */
  function actionErrorKey(err: unknown): string {
    const code = err instanceof ApiClientError ? err.code : '';
    const map: Record<string, string> = {
      unknown_type: 'settings.notifications.error.unknown_type',
      class_locked: 'settings.notifications.error.class_locked',
      reminder_hour_invalid: 'settings.notifications.error.reminder_hour_invalid',
      invalid_request: 'settings.notifications.error.invalid_request',
      // The server exposes class D admin notifications to admins only: submitting that class as a non-admin is rejected with 403.
      forbidden_type: 'settings.notifications.error.forbidden_type',
    };
    return map[code] || 'settings.notifications.error.failed';
  }

  function toggle(type: string, checked: boolean): void {
    choices.value = { ...choices.value, [type]: checked };
  }

  /**
   * The choices to submit: every closable type the server sent, and no locked one.
   * The server rejects a request that names a locked (class A) type at all — even with the value true —
   * so the locked entries that choiceMap keeps for rendering must never reach the request body.
   */
  function submittedChoices(): Record<string, boolean> {
    const out: Record<string, boolean> = {};
    for (const group of data.value?.groups ?? []) {
      for (const item of group.types) {
        if (item.locked) continue;
        out[item.type] = choices.value[item.type] ?? false;
      }
    }
    return out;
  }

  /** Save: submit an explicit switch for each closable type, with the send time as null (site default) or 0–23. */
  async function save(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    saving.value = true;
    const payload: UpdateNotificationPrefsRequest = {
      choices: submittedChoices(),
      reminder_hour: reminderHour.value === '' ? null : Number(reminderHour.value),
    };
    try {
      applyData(await apiClient.updateNotificationPrefs(payload));
      toast.success(t.value('settings.notifications.saved'));
    } catch (err) {
      toast.error(t.value(actionErrorKey(err)));
    } finally {
      saving.value = false;
    }
  }

  onMount(() => {
    if (initialData.value === null && initialError.value === null) {
      load();
    }
  });
  return () => {
    const visibleData = data.value;
    return (
      <>
        {' '}
        <div data-testid="notifications-view" className="mt-2 border-t border-border pt-8">
          <h2 data-testid="notifications-title" className="text-base font-semibold text-foreground">
            {t.value('settings.notifications.heading')}
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">{t.value('settings.notifications.intro')}</p>
          {loading.value ? (
            <Skeleton testId="notifications-loading" label={t.value('common.loading')} />
          ) : (
            <>
              {loadError.value ? (
                <div data-testid="notifications-failed" className="py-16 text-center">
                  <p role="alert" className="text-base font-medium text-foreground">
                    {t.value(loadErrorKey())}
                  </p>
                  <Button
                    type="button"
                    testId="notifications-retry"
                    onclick={() => load()}
                    variant="outline"
                    size="lg"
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
                  {visibleData ? (
                    <form onSubmit={save} className="mt-6">
                      {View.items(visibleData.groups).map((group, __index) => (
                        <View.Fragment key={View.keyFor(group.class)}>
                          {
                            <SettingsSection
                              title={t.value('settings.notifications.class.' + group.class + '.heading')}
                              testId={['notifications-group-', group.class].join('')}
                              children={() => (
                                <ul className="space-y-3">
                                  {View.items(group.types).map((item, __index) => (
                                    <View.Fragment key={View.keyFor(item.type)}>
                                      {
                                        <li className="flex items-start gap-3">
                                          {item.locked ? (
                                            <Checkbox
                                              testId={['notifications-locked-', item.type].join('')}
                                              checked={item.enabled}
                                              disabled={true}
                                              label={t.value('settings.notifications.type.' + item.type)}
                                              class="mt-0.5"
                                            />
                                          ) : (
                                            <Checkbox
                                              testId={['notifications-type-', item.type].join('')}
                                              checked={choices.value[item.type] ?? false}
                                              onCheckedChange={(checked) => toggle(item.type, checked)}
                                              label={t.value('settings.notifications.type.' + item.type)}
                                              class="mt-0.5"
                                            />
                                          )}
                                          <div>
                                            <span className="text-sm text-foreground">
                                              {t.value('settings.notifications.type.' + item.type)}
                                            </span>
                                            {item.locked ? (
                                              <p className="text-xs text-muted-foreground">
                                                {t.value(lockedHint(item))}
                                              </p>
                                            ) : null}
                                          </div>
                                        </li>
                                      }
                                    </View.Fragment>
                                  ))}
                                </ul>
                              )}
                            />
                          }
                        </View.Fragment>
                      ))}
                      <SettingsSection
                        title={t.value('settings.notifications.reminder.heading')}
                        description={t.value('settings.notifications.reminder.hint', { tz: visibleData.timezone })}
                        testId="notifications-reminder-section"
                        children={() => (
                          <label className="block max-w-sm text-sm font-medium text-foreground">
                            {t.value('settings.notifications.reminder.label')}{' '}
                            <Select
                              testId="notifications-reminder"
                              ariaLabel={t.value('settings.notifications.reminder.label')}
                              options={[
                                {
                                  value: '',
                                  label: t.value('settings.notifications.reminder.default', {
                                    hour: visibleData.default_reminder_hour,
                                  }),
                                },
                                ...hours.map((hour) => ({ value: String(hour), label: `${hour}:00` })),
                              ]}
                              class="mt-1.5"
                              value={reminderHour.value}
                              bind_value={(__next) => {
                                reminderHour.value = __next;
                              }}
                            />
                          </label>
                        )}
                      />
                      <div className="flex justify-end border-t border-border pt-5">
                        <Button
                          type="submit"
                          testId="notifications-submit"
                          loading={saving.value}
                          variant="primary"
                          size="lg"
                          children={() => <>{t.value('settings.notifications.submit')}</>}
                        />
                      </div>
                    </form>
                  ) : null}
                </>
              )}
            </>
          )}
        </div>
      </>
    );
  };
});
export default NotificationPrefsView;
