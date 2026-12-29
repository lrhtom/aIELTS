import * as View from '../react/view';
import SettingsNav from './SettingsNav';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import SettingsSection from '../components/ui/SettingsSection';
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

  onMount(() => {
    loadProfile();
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
            </>
          )}
        </>
      )}
    />
  );
});
export default SettingsView;
