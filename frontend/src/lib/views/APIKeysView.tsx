import * as View from '../react/view';
import SettingsNav from './SettingsNav';
import { askConfirm } from '../components/ui/confirm';
import Skeleton from '../components/ui/Skeleton';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import SettingsSection from '../components/ui/SettingsSection';
import { listClasses } from '../components/ui/variants';
import { toast } from '../components/ui/toast';
import { Ban, Copy, Plus, X } from 'lucide-react';
import { onMount } from '../react/view';
import { t, localeStore } from '../i18n';
import { formatDate } from '../format';
import { timeZoneStore } from '../auth';
import { dayIn, zonedInstant } from '../timezones';
import { apiClient, getApiErrorMessageKey, type APIKeyRecord } from '../api';
import Checkbox from '../components/ui/Checkbox';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import Select from '../components/ui/Select';
import type { SelectOption } from '../components/ui/options';
type ViewProps = {};
const APIKeysView = View.component<ViewProps>(function APIKeysView(__input) {
  const DAY_MS = 24 * 60 * 60 * 1000;

  /** Days added to "now" for each fixed preset; the key offers a day count, not a calendar date. */
  const EXPIRY_PRESET_DAYS: Record<string, number> = { '7d': 7, '30d': 30, '90d': 90, '1y': 365 };

  const keys = View.state<APIKeyRecord[]>([]);
  const name = View.state('');
  const scopes = View.state<string[]>(['read']);
  const expiryPreset = View.state('never');
  const customDate = View.state('');
  const expiryError = View.state('');
  const plaintext = View.state<string | null>(null);
  const loading = View.state(true);
  const saving = View.state(false);
  const revokingId = View.state<string | null>(null);

  // The list returned by the server **includes revoked keys** (with revoked_at). The UI renders groups by state,
  // instead of deleting entries from the local array — a local delete only lasts this session, and they come back after a refresh.
  //
  // State precedence mirrors the server's APIKeyState: revoked beats expired, so a key that is both is listed as revoked
  // and never appears twice. Expiry is judged against the same boundary as the server: expires_at <= now means expired.
  function isExpired(key: APIKeyRecord, at: number): boolean {
    if (key.revoked_at || !key.expires_at) return false;
    const expiresAt = new Date(key.expires_at).getTime();
    return Number.isFinite(expiresAt) && expiresAt <= at;
  }

  const activeKeys = View.computed(() => keys.value.filter((k) => !k.revoked_at && !isExpired(k, Date.now())));
  const expiredKeys = View.computed(() => keys.value.filter((k) => isExpired(k, Date.now())));
  const revokedKeys = View.computed(() => keys.value.filter((k) => k.revoked_at));

  const expiryOptions = View.computed<SelectOption[]>(() => [
    { value: 'never', label: t.value('keys.expiry.never') },
    { value: '7d', label: t.value('keys.expiry.days_7') },
    { value: '30d', label: t.value('keys.expiry.days_30') },
    { value: '90d', label: t.value('keys.expiry.days_90') },
    { value: '1y', label: t.value('keys.expiry.year_1') },
    { value: 'custom', label: t.value('keys.expiry.custom') },
  ]);

  /**
   * Resolves the chosen expiry into the UTC instant sent to the server.
   * Returns null for "never", a string for a valid choice, and undefined when the input is invalid (the error is set instead).
   *
   * A custom date means the end of the chosen day in the account's timezone: the user picks a day, not a time, and the
   * key stays usable through that whole day. The instant is therefore 23:59:59 on the account's clock, the same clock the
   * expiry date is shown in afterwards.
   */
  function resolveExpiresAt(): string | null | undefined {
    expiryError.value = '';
    if (expiryPreset.value === 'never') return null;
    if (expiryPreset.value === 'custom') {
      if (!customDate.value) {
        expiryError.value = 'keys.expiry.error_required';
        return undefined;
      }
      const [year, month, day] = customDate.value.split('-').map(Number);
      if (!year || !month || !day) {
        expiryError.value = 'keys.expiry.error_required';
        return undefined;
      }
      const endOfDay = zonedInstant(year, month, day, 23, 59, 59, timeZoneStore.value);
      if (!(endOfDay.getTime() > Date.now())) {
        expiryError.value = 'keys.expiry.error_past';
        return undefined;
      }
      return endOfDay.toISOString();
    }
    const days = EXPIRY_PRESET_DAYS[expiryPreset.value];
    if (!days) return null;
    return new Date(Date.now() + days * DAY_MS).toISOString();
  }

  /** When silent is true it only swaps the data without setting loading, used for the in-place refresh after revoking (avoids the whole list flashing). */
  async function load(silent = false): Promise<void> {
    if (!silent) loading.value = true;
    try {
      keys.value = (await apiClient.getAPIKeys()).keys;
    } catch (err) {
      toast.error(t.value(getApiErrorMessageKey(err)));
    } finally {
      if (!silent) loading.value = false;
    }
  }

  async function create(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    const expiresAt = resolveExpiresAt();
    // undefined means the custom date was invalid; the reason is already shown under the field.
    if (expiresAt === undefined) return;
    saving.value = true;
    plaintext.value = null;
    try {
      // An explicit null would also mean "no expiry" to the server, but omitting the field keeps the request identical
      // to the one the page sent before expiry existed.
      const result = await apiClient.createAPIKey({
        name: name.value.trim(),
        scopes: scopes.value,
        expires_at: expiresAt ?? undefined,
      });
      keys.value = [...keys.value, result.key];
      plaintext.value = result.plaintext;
      name.value = '';
      scopes.value = ['read'];
      expiryPreset.value = 'never';
      customDate.value = '';
    } catch (err) {
      toast.error(t.value(getApiErrorMessageKey(err)));
    } finally {
      saving.value = false;
    }
  }

  async function copyText(text: string, okKey: string): Promise<void> {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t.value(okKey));
    } catch {
      toast.error(t.value('notes.copy_failed'));
    }
  }

  async function copyKey(): Promise<void> {
    if (plaintext.value) await copyText(plaintext.value, 'keys.copied');
  }

  // The access address is taken from the site address the browser is currently visiting: behind a reverse proxy this is exactly
  // the address external clients can reach, and it does not depend on the server's BASE_URL being configured correctly. During server-side rendering (tests) there is no window, so the address is left empty.
  const origin = typeof window !== 'undefined' && window.location ? window.location.origin : '';
  const restUrl = `${origin}/api/v1`;
  const mcpUrl = `${origin}/mcp`;

  // MCP client config snippet: the format matches the README. A freshly created key is visible only at this moment, so it is filled into the snippet right away,
  // the rest of the time a placeholder is used, reminding the user to swap in the key they saved.
  const mcpConfig = View.computed(() =>
    JSON.stringify(
      {
        mcpServers: {
          engram: { url: mcpUrl, headers: { Authorization: `Bearer ${plaintext.value ?? 'YOUR_API_KEY'}` } },
        },
      },
      null,
      2,
    ),
  );

  const scopeOptions = ['read', 'write', 'review', 'keys'];

  async function revoke(key: APIKeyRecord): Promise<void> {
    if (
      !(await askConfirm({
        title: t.value('keys.confirm_revoke', { name: key.name }),
        confirmLabel: t.value('keys.revoke'),
        destructive: true,
      }))
    )
      return;
    revokingId.value = key.id;
    try {
      await apiClient.deleteAPIKey(key.id);
      // Refetch so the "revoked" fact comes from the server, instead of only changing the local array.
      await load(true);
    } catch (err) {
      toast.error(t.value(getApiErrorMessageKey(err)));
    } finally {
      revokingId.value = null;
    }
  }

  onMount(() => load());
  return () => (
    <Page
      children={() => (
        <>
          <SettingsNav />
          <PageHeader
            title={t.value('settings.api.heading')}
            testId="api-title"
            description={t.value('settings.api.intro')}
          />
          <SettingsSection
            title={t.value('settings.api.endpoints.heading')}
            description={t.value('settings.api.endpoints.hint')}
            testId="api-endpoints"
            children={() => (
              <dl className="max-w-2xl space-y-4">
                {View.items([
                  {
                    label: 'settings.api.endpoints.mcp',
                    value: mcpUrl,
                    testId: 'api-mcp-url',
                    note: 'settings.api.endpoints.mcp_note',
                  },
                  {
                    label: 'settings.api.endpoints.rest',
                    value: restUrl,
                    testId: 'api-rest-url',
                    note: 'settings.api.endpoints.rest_note',
                  },
                ]).map((row, __index) => (
                  <View.Fragment key={View.keyFor(row.testId)}>
                    {
                      <div>
                        <dt className="text-sm font-medium text-foreground">{t.value(row.label)}</dt>
                        <dd className="mt-1.5 flex items-center gap-2">
                          <code
                            data-testid={row.testId}
                            className="min-w-0 flex-1 select-all truncate rounded-md bg-surface px-3 py-2 font-mono text-[13px] text-foreground"
                          >
                            {row.value}
                          </code>
                          <Button
                            variant="outline"
                            size="icon"
                            label={t.value('deck.sharing.copy')}
                            title={t.value('deck.sharing.copy')}
                            onclick={() => copyText(row.value, 'settings.api.copied')}
                            class="size-9"
                            children={() => <Copy aria-hidden="true" className="size-4" />}
                          />
                        </dd>
                        <p className="mt-1 text-xs text-muted-foreground">{t.value(row.note)}</p>
                      </div>
                    }
                  </View.Fragment>
                ))}
              </dl>
            )}
          />
          <SettingsSection
            title={t.value('settings.api.client.heading')}
            description={t.value('settings.api.client.hint')}
            testId="api-client-config"
            children={() => (
              <>
                <div className="relative max-w-2xl">
                  <pre
                    data-testid="api-mcp-config"
                    className="overflow-x-auto rounded-lg border border-border bg-surface p-4 pr-14 font-mono text-[13px] leading-relaxed text-foreground"
                  >
                    {mcpConfig.value}
                  </pre>
                  <Button
                    variant="ghost"
                    size="icon"
                    label={t.value('deck.sharing.copy')}
                    title={t.value('deck.sharing.copy')}
                    onclick={() => copyText(mcpConfig.value, 'settings.api.copied')}
                    class="absolute right-2 top-2"
                    children={() => <Copy aria-hidden="true" className="size-4" />}
                  />
                </div>
                {plaintext.value ? (
                  <p className="mt-2 text-xs text-warning">{t.value('settings.api.client.key_filled')}</p>
                ) : null}
              </>
            )}
          />
          <SettingsSection
            title={t.value('keys.create')}
            description={t.value('keys.create_hint')}
            children={() => (
              <>
                <form onSubmit={create} className="max-w-xl space-y-4">
                  <label className="block text-sm font-medium text-foreground">
                    {t.value('keys.name')}{' '}
                    <input
                      required={true}
                      maxLength={100}
                      className="field-input mt-1.5 block w-full text-sm font-normal"
                      value={name.value ?? ''}
                      onInput={(__event) => {
                        name.value = View.inputValue(__event.currentTarget, name.value);
                      }}
                    />
                  </label>
                  <fieldset>
                    <legend className="block text-sm font-medium text-foreground">{t.value('keys.scopes')}</legend>{' '}
                    <div className="mt-2 space-y-2.5">
                      {View.items(scopeOptions).map((scope, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <label className="flex cursor-pointer items-start gap-2.5">
                              <Checkbox
                                testId={['keys-scope-', scope].join('')}
                                checked={scopes.value.includes(scope)}
                                onCheckedChange={(checked) =>
                                  (scopes.value = checked
                                    ? [...scopes.value, scope]
                                    : scopes.value.filter((item) => item !== scope))
                                }
                                label={scope}
                                class="mt-0.5"
                              />
                              <span className="text-sm">
                                <span className="font-mono text-[13px] font-medium text-foreground">{scope}</span>
                                <span className="text-muted-foreground">
                                  {' — '}
                                  {t.value('settings.api.scope.' + scope)}
                                </span>
                              </span>
                            </label>
                          }
                        </View.Fragment>
                      ))}
                    </div>
                  </fieldset>
                  <div>
                    <span className="block text-sm font-medium text-foreground">{t.value('keys.expiry.label')}</span>
                    <Select
                      value={expiryPreset.value}
                      onValueChange={(value) => {
                        expiryPreset.value = value;
                        expiryError.value = '';
                      }}
                      options={expiryOptions.value}
                      allowDeselect={false}
                      ariaLabel={t.value('keys.expiry.label')}
                      testId="keys-expiry-preset"
                      class="mt-1.5"
                    />
                    {expiryPreset.value === 'custom' ? (
                      <>
                        {' '}
                        <input
                          type="date"
                          min={dayIn(timeZoneStore.value)}
                          onInput={(__event) => {
                            customDate.value = View.inputValue(__event.currentTarget, customDate.value);
                            (() => (expiryError.value = ''))?.();
                          }}
                          aria-label={t.value('keys.expiry.custom_label')}
                          data-testid="keys-expiry-date"
                          className="field-input mt-2 block w-full text-sm font-normal"
                          value={customDate.value ?? ''}
                        />
                      </>
                    ) : null}
                    {expiryError.value ? (
                      <p
                        role="alert"
                        data-testid="keys-expiry-error"
                        className="mt-1.5 text-sm text-destructive-foreground"
                      >
                        {t.value(expiryError.value)}
                      </p>
                    ) : null}
                  </div>
                  <Button
                    type="submit"
                    size="lg"
                    testId="keys-create"
                    loading={saving.value}
                    children={() => (
                      <>
                        <Plus aria-hidden="true" className="size-4" />
                        <span>{t.value('keys.create')}</span>
                      </>
                    )}
                  />
                </form>
                {plaintext.value ? (
                  <>
                    {' '}
                    <div
                      role="status"
                      className="mt-5 max-w-xl rounded-lg border border-warning/40 bg-warning/5 p-3 animate-in fade-in-0 slide-in-from-top-1 duration-200"
                    >
                      <p className="text-xs text-muted-foreground">{t.value('keys.created_once')}</p>
                      <div className="mt-2 flex items-center gap-2">
                        <input
                          readOnly={true}
                          value={plaintext.value}
                          aria-label={t.value('keys.title')}
                          className="field-input min-w-0 flex-1 font-mono text-xs"
                        />
                        <Button
                          variant="outline"
                          size="lg"
                          onclick={copyKey}
                          children={() => (
                            <>
                              <Copy aria-hidden="true" className="size-4" />
                              {t.value('deck.sharing.copy')}
                            </>
                          )}
                        />
                        <Button
                          variant="ghost"
                          size="icon"
                          label={t.value('keys.dismiss')}
                          onclick={() => (plaintext.value = null)}
                          children={() => <X aria-hidden="true" className="size-4" />}
                        />
                      </div>
                    </div>
                  </>
                ) : null}
              </>
            )}
          />
          <SettingsSection
            title={t.value('keys.list_heading')}
            children={() => (
              <>
                {loading.value ? (
                  <Skeleton testId="keys-loading" label={t.value('common.loading')} lines={2} />
                ) : (
                  <>
                    {keys.value.length === 0 ? (
                      <p className="text-sm text-muted-foreground">{t.value('keys.empty')}</p>
                    ) : (
                      <ul className={listClasses.root}>
                        {View.items(activeKeys.value).map((key, __index) => (
                          <View.Fragment key={View.keyFor(key.id)}>
                            {
                              <li className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-medium text-foreground">{key.name}</p>
                                  <p className="truncate font-mono text-xs text-muted-foreground">
                                    {key.prefix}
                                    {' · '}
                                    {key.scopes}
                                  </p>
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    {key.expires_at
                                      ? t.value('keys.expiry.expires_on', {
                                          date: formatDate(key.expires_at, localeStore.value, timeZoneStore.value),
                                        })
                                      : t.value('keys.expiry.never_expires')}
                                  </p>
                                </div>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  testId={['keys-revoke-', key.id].join('')}
                                  loading={revokingId.value === key.id}
                                  onclick={() => revoke(key)}
                                  class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                  children={() => (
                                    <>
                                      <Ban aria-hidden="true" className="size-4" />
                                      <span>{t.value('keys.revoke')}</span>
                                    </>
                                  )}
                                />
                              </li>
                            }
                          </View.Fragment>
                        ))}
                        {expiredKeys.value.length > 0 ? (
                          <>
                            {' '}
                            <li className="border-b border-border bg-surface px-4 py-2 text-xs font-medium text-muted-foreground">
                              {t.value('keys.expiry.group_expired')}
                            </li>
                            {View.items(expiredKeys.value).map((key, __index) => (
                              <View.Fragment key={View.keyFor(key.id)}>
                                {
                                  <li className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                                    <div className="min-w-0 flex-1">
                                      <p className="truncate text-sm font-medium text-foreground">{key.name}</p>
                                      <p className="truncate font-mono text-xs text-muted-foreground">
                                        {key.prefix}
                                        {' · '}
                                        {key.scopes}
                                      </p>
                                      <p className="mt-0.5 text-xs text-muted-foreground">
                                        {key.expires_at
                                          ? t.value('keys.expiry.expired_on', {
                                              date: formatDate(key.expires_at, localeStore.value, timeZoneStore.value),
                                            })
                                          : ''}
                                      </p>
                                    </div>
                                    <Badge
                                      variant="warning"
                                      testId={`keys-expired-badge-${key.id}`}
                                      children={() => t.value('keys.state.expired')}
                                    />
                                    <Button
                                      variant="ghost"
                                      size="sm"
                                      testId={['keys-revoke-', key.id].join('')}
                                      loading={revokingId.value === key.id}
                                      onclick={() => revoke(key)}
                                      class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                      children={() => (
                                        <>
                                          <Ban aria-hidden="true" className="size-4" />
                                          <span>{t.value('keys.revoke')}</span>
                                        </>
                                      )}
                                    />
                                  </li>
                                }
                              </View.Fragment>
                            ))}
                          </>
                        ) : null}
                        {View.items(revokedKeys.value).map((key, __index) => (
                          <View.Fragment key={View.keyFor(key.id)}>
                            {
                              <li className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm text-muted-foreground line-through">{key.name}</p>
                                  <p className="truncate font-mono text-xs text-muted-foreground">
                                    {key.prefix}
                                    {' · '}
                                    {key.scopes}
                                  </p>
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    {key.expires_at
                                      ? t.value('keys.expiry.expires_on', {
                                          date: formatDate(key.expires_at, localeStore.value, timeZoneStore.value),
                                        })
                                      : t.value('keys.expiry.never_expires')}
                                  </p>
                                </div>
                                <Badge
                                  testId={`keys-revoked-badge-${key.id}`}
                                  children={() => t.value('keys.revoked')}
                                />
                              </li>
                            }
                          </View.Fragment>
                        ))}
                      </ul>
                    )}
                  </>
                )}
              </>
            )}
          />
        </>
      )}
    />
  );
});
export default APIKeysView;
