import * as View from '../react/view';
import SettingsNav from './SettingsNav';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import SettingsSection from '../components/ui/SettingsSection';
import { listClasses } from '../components/ui/variants';
import { Plus, X } from 'lucide-react';
import { onMount } from '../react/view';
import {
  t,
  localeStore,
  ensureCatalog,
  setLocale,
  isSupportedLocale,
  SUPPORTED_LOCALES,
  type SupportedLocale,
} from '../i18n';
import {
  apiClient,
  ApiClientError,
  getApiErrorMessageKey,
  validateProfileForm,
  DEFAULT_DAY_CUTOFF_HOUR,
  DEFAULT_LEARN_AHEAD_MINUTES,
  MAX_LEARN_AHEAD_MINUTES,
  type UserProfile,
  type ShareAllowRow,
} from '../api';
import { timezoneOptions } from '../timezones';
import { setSessionTimeZone } from '../auth';
import Select from '../components/ui/Select';
import Combobox from '../components/ui/Combobox';
import Skeleton from '../components/ui/Skeleton';
import Button from '../components/ui/Button';
import HelpTip from '../components/ui/HelpTip';
import { toast } from '../components/ui/toast';

interface Props {
  initialLoading?: boolean;
}
type ViewProps = Props;
const SettingsView = View.component<ViewProps>(function SettingsView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);

  // View reactive state (React 5 runes)
  const loading = View.state(initialLoading.value);
  const saving = View.state(false);
  const serverApiAvailable = View.state<boolean | null>(null);

  // Deck share receiving policy (consent model): who may share decks with me.
  // allowList holds the real values read back from the server (with usernames); the local side does not infer the outcome of the union operation.
  // The policy starts unread: the stored value is unknown until the server answers, so no option is preselected.
  const sharePolicy = View.state<'anyone' | 'whitelist' | 'nobody'>('anyone');
  const sharePolicyRead = View.state(false);
  const sharePolicyLoading = View.state(false);
  const allowList = View.state<ShareAllowRow[]>([]);
  const allowName = View.state('');
  const shareSaving = View.state(false);
  const fieldErrors = View.state<
    Partial<Record<'display_name' | 'locale' | 'timezone' | 'day_cutoff_hour' | 'learn_ahead_minutes', string>>
  >({});

  // Form field bindings
  const displayName = View.state('');
  const selectedLocale = View.state<SupportedLocale>(localeStore.value);
  const timezone = View.state('');

  // The day boundary must be a concrete hour: the UI offers no "unset", and old accounts whose value is NULL in the database are shown with the server default.
  const dayCutoff = View.state(String(DEFAULT_DAY_CUTOFF_HOUR));

  // Early learning window (in minutes): NULL in the database shows the default value, and it becomes an explicit value after saving; 0 means disabled.
  const learnAhead = View.state(String(DEFAULT_LEARN_AHEAD_MINUTES));

  // The language list has one source, SUPPORTED_LOCALES: this field, the header switcher and the account menu all
  // render it, so adding a language never leaves one of the three behind.
  const localeOptions = View.computed(() =>
    SUPPORTED_LOCALES.map((code) => ({ value: code, label: t.value(`language.${code}`) })),
  );

  // The candidates must be computed from the current value: the database may hold a historical timezone name this browser does not recognize, and the field would render empty if it were not merged into the list.
  const timezoneChoices = View.computed(() => timezoneOptions(timezone.value));
  const cutoffChoices = View.computed(() =>
    Array.from({ length: 24 }, (_, hour) => ({
      value: String(hour),
      label: `${String(hour).padStart(2, '0')}:00`,
    })),
  );

  /**
   * Initialize the probe and load the existing user data
   * If the server has not implemented the JSON endpoint yet (404 Not Found), switch into local state mode safely and gracefully,
   * and strictly never guess without grounds or fabricate requests to the SSR form endpoints.
   */
  async function loadProfile(): Promise<void> {
    loading.value = true;

    // Default timezone fallback: try the browser's local environment timezone first
    if (typeof Intl !== 'undefined' && Intl.DateTimeFormat) {
      try {
        timezone.value = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      } catch {
        timezone.value = 'UTC';
      }
    } else {
      timezone.value = 'UTC';
    }

    try {
      const profile: UserProfile = await apiClient.getProfile();
      serverApiAvailable.value = true;
      if (profile.display_name) {
        displayName.value = profile.display_name;
      }
      if (isSupportedLocale(profile.locale)) {
        selectedLocale.value = profile.locale;
        await ensureCatalog(profile.locale);
        setLocale(profile.locale);
      }
      if (profile.timezone) {
        timezone.value = profile.timezone;
      }
      // 0 is a legal day boundary (midnight); NULL is the unset state of old accounts, shown with the server default in the UI and becoming an explicit value after saving.
      dayCutoff.value = String(profile.day_cutoff_hour ?? DEFAULT_DAY_CUTOFF_HOUR);
      learnAhead.value = String(profile.learn_ahead_minutes ?? DEFAULT_LEARN_AHEAD_MINUTES);
    } catch (err) {
      if (err instanceof ApiClientError && err.isNotFound) {
        // The server does not provide a profile JSON endpoint yet (the API Gap report says so explicitly); degrade safely and keep the frontend's safe inputs and local application
        serverApiAvailable.value = false;
      } else if (err instanceof ApiClientError && err.isUnauthorized) {
        toast.error(t.value('error.unauthorized'));
      } else {
        toast.error(t.value(getApiErrorMessageKey(err)));
      }
    } finally {
      loading.value = false;
    }
  }

  /**
   * Switch the UI language: the frontend UI updates the reactive store immediately
   */
  async function handleLocaleChange(nextLocale: string): Promise<void> {
    if (isSupportedLocale(nextLocale)) {
      selectedLocale.value = nextLocale;
      await ensureCatalog(nextLocale);
      setLocale(nextLocale);
      // Clear any lingering per-field language validation error
      if (fieldErrors.value.locale) {
        const { locale: _, ...rest } = fieldErrors.value;
        fieldErrors.value = rest;
      }
    }
  }

  // The header switcher and this form share the same store: once it changes the language (writing straight to the database when logged in), the form field must follow,
  // otherwise pressing save on the settings page would write the old language back as-is (the UI shows the new language while the database goes back to the old one).
  View.watch(() => {
    selectedLocale.value = localeStore.value;
  });

  /**
   * Submit the profile and settings
   */
  async function handleSubmit(event: React.SyntheticEvent): Promise<void> {
    event.preventDefault();
    fieldErrors.value = {};

    const rawCutoff = dayCutoff.value;
    const validation = validateProfileForm({
      display_name: displayName.value,
      locale: selectedLocale.value,
      timezone: timezone.value,
      day_cutoff_hour: rawCutoff,
      learn_ahead_minutes: learnAhead.value,
    });

    if (!validation.valid || !validation.data) {
      fieldErrors.value = validation.errors;
      return;
    }

    saving.value = true;

    // If the server confirms the JSON API is missing, do not fabricate requests to the SSR form; give a clear notice about local application and the gap
    if (serverApiAvailable.value === false) {
      toast.warning(t.value('settings.profile.api_unavailable'));
      saving.value = false;
      return;
    }

    try {
      const updated = await apiClient.updateProfile(validation.data);
      serverApiAvailable.value = true;
      setSessionTimeZone(updated.timezone);
      if (isSupportedLocale(updated.locale)) {
        selectedLocale.value = updated.locale;
        await ensureCatalog(updated.locale);
        setLocale(updated.locale);
      }
      toast.success(t.value('settings.profile.saved'));
    } catch (err) {
      if (err instanceof ApiClientError && err.isNotFound) {
        serverApiAvailable.value = false;
        toast.warning(t.value('settings.profile.api_unavailable'));
      } else {
        toast.error(t.value(getApiErrorMessageKey(err)));
      }
    } finally {
      saving.value = false;
    }
  }

  /** Read the current receiving policy and allowlist (GET /api/v1/settings/share-policy). */
  async function loadSharePolicy(): Promise<void> {
    sharePolicyLoading.value = true;
    try {
      const res = await apiClient.getShareInvites();
      sharePolicy.value = res.policy;
      allowList.value = res.allow_list ?? [];
      sharePolicyRead.value = true;
    } catch {
      // A failed read says nothing about the stored policy, and the default is the most permissive one: showing it
      // would present a setting the user never chose as selected and let a save send that value. Keep the controls
      // out of the page until a read succeeds.
      sharePolicyRead.value = false;
    } finally {
      sharePolicyLoading.value = false;
    }
  }

  /**
   * Save the receiving policy (PUT /api/v1/settings/share-policy).
   *
   * After a successful save the policy and allowlist returned by the server are authoritative — the allowlist has union
   * semantics, and inferring it locally would drift. An unknown username comes back from the server as user_not_found,
   * translated into the matching copy here.
   */
  async function saveSharePolicy(input: {
    policy?: 'anyone' | 'whitelist' | 'nobody';
    allow_usernames?: string[];
    revoke?: string[];
  }): Promise<void> {
    shareSaving.value = true;
    try {
      const res = await apiClient.saveSharePolicy(input);
      sharePolicy.value = res.policy;
      allowList.value = res.allow_list ?? [];
      allowName.value = '';
      toast.success(t.value('settings.share_policy.saved'));
    } catch (err) {
      toast.error(
        t.value(
          err instanceof ApiClientError && err.code === 'user_not_found'
            ? 'settings.share_policy.user_not_found'
            : 'settings.share_policy.failed',
        ),
      );
    } finally {
      shareSaving.value = false;
    }
  }

  onMount(() => {
    loadProfile();
    loadSharePolicy();
  });
  return () => (
    <Page
      testId="settings-view"
      children={() => (
        <>
          <SettingsNav />
          <PageHeader title={t.value('settings.heading')} description={t.value('settings.intro')} />
          {loading.value ? (
            <Skeleton testId="settings-loading" label={t.value('common.loading')} />
          ) : (
            <>
              {' '}
              <SettingsSection
                title={t.value('settings.profile.heading')}
                children={() => (
                  <>
                    {serverApiAvailable.value === false ? (
                      <p data-testid="settings-api-unavailable" role="note" className="mb-4 text-[13px] text-warning">
                        {t.value('settings.profile.api_unavailable')}
                      </p>
                    ) : null}
                    <form onSubmit={handleSubmit} noValidate={true} className="space-y-5">
                      <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
                        <div>
                          <label htmlFor="settings-display-name" className="block text-sm font-medium text-foreground">
                            {t.value('settings.profile.display_name_label')}
                          </label>
                          <input
                            id="settings-display-name"
                            data-testid="settings-display-name"
                            type="text"
                            className="field-input mt-1.5 w-full text-sm"
                            value={displayName.value ?? ''}
                            onInput={(__event) => {
                              displayName.value = View.inputValue(__event.currentTarget, displayName.value);
                            }}
                          />
                          {fieldErrors.value.display_name ? (
                            <p
                              data-testid="settings-error-display-name"
                              className="mt-1.5 text-xs text-destructive-foreground"
                            >
                              {t.value(fieldErrors.value.display_name)}
                            </p>
                          ) : null}
                        </div>
                        <div>
                          <label htmlFor="settings-locale" className="block text-sm font-medium text-foreground">
                            {t.value('settings.profile.locale_label')}
                          </label>
                          <Select
                            id="settings-locale"
                            value={selectedLocale.value}
                            onValueChange={handleLocaleChange}
                            testId="settings-locale"
                            ariaLabel={t.value('settings.profile.locale_label')}
                            options={localeOptions.value}
                            class="mt-1.5"
                          />
                          {fieldErrors.value.locale ? (
                            <p
                              data-testid="settings-error-locale"
                              className="mt-1.5 text-xs text-destructive-foreground"
                            >
                              {t.value(fieldErrors.value.locale)}
                            </p>
                          ) : null}
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor="settings-timezone" className="block text-sm font-medium text-foreground">
                            {t.value('settings.profile.timezone_label')}
                          </label>
                          <Combobox
                            id="settings-timezone"
                            testId="settings-timezone"
                            options={timezoneChoices.value}
                            ariaLabel={t.value('settings.profile.timezone_label')}
                            class="mt-1.5"
                            value={timezone.value}
                            bind_value={(__next) => {
                              timezone.value = __next;
                            }}
                          />
                          {fieldErrors.value.timezone ? (
                            <p
                              data-testid="settings-error-timezone"
                              className="mt-1.5 text-xs text-destructive-foreground"
                            >
                              {t.value(fieldErrors.value.timezone)}
                            </p>
                          ) : null}
                        </div>
                        <div>
                          <div className="flex items-center gap-1">
                            <label htmlFor="settings-cutoff" className="text-sm font-medium text-foreground">
                              {t.value('settings.profile.cutoff_label')}
                            </label>
                            <HelpTip
                              testId="settings-cutoff-help"
                              label={t.value('settings.profile.cutoff_label')}
                              text={t.value('settings.profile.cutoff_hint')}
                            />
                          </div>
                          <Select
                            id="settings-cutoff"
                            testId="settings-cutoff"
                            options={cutoffChoices.value}
                            allowDeselect={false}
                            ariaLabel={t.value('settings.profile.cutoff_label')}
                            class="mt-1.5"
                            value={dayCutoff.value}
                            bind_value={(__next) => {
                              dayCutoff.value = __next;
                            }}
                          />
                          {fieldErrors.value.day_cutoff_hour ? (
                            <p
                              data-testid="settings-error-cutoff"
                              className="mt-1.5 text-xs text-destructive-foreground"
                            >
                              {t.value(fieldErrors.value.day_cutoff_hour)}
                            </p>
                          ) : null}
                        </div>
                        <div>
                          <div className="flex items-center gap-1">
                            <label htmlFor="settings-learn-ahead" className="text-sm font-medium text-foreground">
                              {t.value('settings.profile.learn_ahead_label')}
                            </label>
                            <HelpTip
                              testId="settings-learn-ahead-help"
                              label={t.value('settings.profile.learn_ahead_label')}
                              text={t.value('settings.profile.learn_ahead_hint')}
                            />
                          </div>{' '}
                          <input
                            id="settings-learn-ahead"
                            data-testid="settings-learn-ahead"
                            type="number"
                            min="0"
                            max={MAX_LEARN_AHEAD_MINUTES}
                            step="1"
                            value={learnAhead.value}
                            onInput={(event) => (learnAhead.value = event.currentTarget.value)}
                            className="field-input mt-1.5 w-full text-sm"
                          />
                          {fieldErrors.value.learn_ahead_minutes ? (
                            <p
                              data-testid="settings-error-learn-ahead"
                              className="mt-1.5 text-xs text-destructive-foreground"
                            >
                              {t.value(fieldErrors.value.learn_ahead_minutes)}
                            </p>
                          ) : null}
                        </div>
                      </div>
                      <Button
                        testId="settings-submit"
                        type="submit"
                        loading={saving.value}
                        variant="primary"
                        size="lg"
                        children={() => <>{t.value('settings.profile.submit')}</>}
                      />
                    </form>
                  </>
                )}
              />{' '}
              <SettingsSection
                title={t.value('settings.share_policy.heading')}
                description={t.value('settings.share_policy.intro')}
                testId="settings-share-policy"
                children={() => (
                  <>
                    {!sharePolicyRead.value ? (
                      <>
                        <p
                          data-testid="share-policy-unread"
                          role="note"
                          className="mb-3 max-w-2xl text-[13px] text-warning"
                        >
                          {t.value('settings.share_policy.unread')}
                        </p>
                        <Button
                          testId="share-policy-retry"
                          variant="outline"
                          size="lg"
                          loading={sharePolicyLoading.value}
                          onclick={loadSharePolicy}
                          children={() => <>{t.value('settings.share_policy.retry')}</>}
                        />
                      </>
                    ) : (
                      <>
                        {' '}
                        <Select
                          testId="share-policy-options"
                          allowDeselect={false}
                          ariaLabel={t.value('settings.share_policy.heading')}
                          disabled={shareSaving.value}
                          options={[
                            { value: 'anyone', label: t.value('settings.share_policy.anyone') },
                            { value: 'whitelist', label: t.value('settings.share_policy.whitelist') },
                            { value: 'nobody', label: t.value('settings.share_policy.nobody') },
                          ]}
                          onValueChange={(next) =>
                            saveSharePolicy({ policy: next as 'anyone' | 'whitelist' | 'nobody' })
                          }
                          class="max-w-sm"
                          value={sharePolicy.value}
                          bind_value={(__next) => {
                            if (__next === 'anyone' || __next === 'whitelist' || __next === 'nobody')
                              sharePolicy.value = __next;
                          }}
                        />
                        {sharePolicy.value === 'whitelist' ? (
                          <div data-testid="share-policy-whitelist" className="mt-5 max-w-2xl">
                            <span className="block text-sm font-medium text-foreground">
                              {t.value('settings.share_policy.allow_label')}
                            </span>
                            <form
                              onSubmit={(event) => {
                                event.preventDefault();
                                const name = allowName.value.trim();
                                if (name) saveSharePolicy({ allow_usernames: [name] });
                              }}
                              className="mt-1.5 flex items-center gap-2"
                            >
                              <input
                                type="text"
                                placeholder={t.value('settings.share_policy.allow_placeholder')}
                                aria-label={t.value('settings.share_policy.allow_placeholder')}
                                data-testid="share-policy-allow-input"
                                className="field-input min-w-0 flex-1 text-sm"
                                value={allowName.value ?? ''}
                                onInput={(__event) => {
                                  allowName.value = View.inputValue(__event.currentTarget, allowName.value);
                                }}
                              />
                              <Button
                                type="submit"
                                variant="outline"
                                size="lg"
                                loading={shareSaving.value}
                                testId="share-policy-allow-add"
                                children={() => (
                                  <>
                                    <Plus aria-hidden="true" className="size-4" />
                                    <span>{t.value('settings.share_policy.allow_add')}</span>
                                  </>
                                )}
                              />
                            </form>
                            {allowList.value.length === 0 ? (
                              <p className="mt-3 text-xs text-muted-foreground">
                                {t.value('settings.share_policy.allow_empty')}
                              </p>
                            ) : (
                              <ul className={[listClasses.root, ' mt-3'].join('')}>
                                {View.items(allowList.value).map((row, __index) => (
                                  <View.Fragment key={View.keyFor(row.user_id)}>
                                    {
                                      <li className="flex items-center gap-3 border-b border-border px-4 py-2 last:border-b-0">
                                        <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                                          {row.username || '#' + row.user_id}
                                        </span>
                                        <Button
                                          testId={['share-policy-remove-', row.user_id].join('')}
                                          variant="ghost"
                                          size="icon"
                                          label={t.value('settings.share_policy.allow_remove')}
                                          title={t.value('settings.share_policy.allow_remove')}
                                          disabled={shareSaving.value}
                                          onclick={() => saveSharePolicy({ revoke: [row.user_id] })}
                                          children={() => <X aria-hidden="true" className="size-4" />}
                                        />
                                      </li>
                                    }
                                  </View.Fragment>
                                ))}
                              </ul>
                            )}
                          </div>
                        ) : null}
                      </>
                    )}
                  </>
                )}
              />
            </>
          )}
        </>
      )}
    />
  );
});
export default SettingsView;
