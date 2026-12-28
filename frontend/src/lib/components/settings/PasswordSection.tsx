import * as View from '../../react/view';
import { t } from '../../i18n';
import { apiClient, ApiClientError, getApiErrorMessageKey } from '../../api';
import { authStore, markPasswordSet } from '../../auth';
import Button from '../ui/Button';
import { toast } from '../ui/toast';
import SettingsSection from '../ui/SettingsSection';
type ViewProps = {};
const PasswordSection = View.component<ViewProps>(function PasswordSection(__input) {
  /**
   * Password section (security page). Carries its own state and submission and does not depend on other forms on the page.
   * The server's stable error codes map to specific messages; unlisted codes fall back to the generic API error copy.
   *
   * An account created through OIDC has no password to change, so it gets the "set first password" variant: one field and no
   * old password, because there is nothing to prove. `has_password === undefined` only happens with an older payload and keeps
   * the change form, which the server rejects rather than silently accepting a missing old password.
   */
  const oldPassword = View.state('');
  const newPassword = View.state('');
  const saving = View.state(false);

  const passwordless = View.computed(() => authStore.value.user?.has_password === false);

  const errorKeys: Record<string, string> = {
    invalid_current_password: 'settings.password.current_wrong',
    password_rejected: 'settings.password.rejected',
    password_unchanged: 'settings.password.unchanged',
    password_unavailable: 'settings.password.unavailable',
    password_already_set: 'settings.password.already_set',
    invalid_request: 'settings.password.invalid',
  };

  async function submit(event: React.SyntheticEvent): Promise<void> {
    event.preventDefault();
    saving.value = true;
    try {
      if (passwordless.value) {
        await apiClient.changePassword({ new_password: newPassword.value });
        newPassword.value = '';
        markPasswordSet();
        toast.success(t.value('settings.password.set_done'));
      } else {
        await apiClient.changePassword({ old_password: oldPassword.value, new_password: newPassword.value });
        oldPassword.value = '';
        newPassword.value = '';
        toast.success(t.value('settings.password.changed'));
      }
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : '';
      // Another request set the password between this page's read and this write. The store still says "no password",
      // so without this the form would keep offering the first-password variant and fail the same way on every retry.
      if (code === 'password_already_set' && passwordless.value) {
        markPasswordSet();
      }
      toast.error(t.value(errorKeys[code] || getApiErrorMessageKey(err)));
    } finally {
      saving.value = false;
    }
  }
  return () => (
    <>
      {passwordless.value ? (
        <SettingsSection
          title={t.value('settings.password.set_heading')}
          description={t.value('settings.password.set_intro')}
          testId="settings-password"
          children={() => (
            <form onSubmit={submit} className="space-y-5">
              <label className="block max-w-sm text-sm font-medium text-foreground">
                {t.value('settings.password.new_label')}{' '}
                <input
                  type="password"
                  autoComplete="new-password"
                  required={true}
                  className="field-input mt-1.5 w-full text-sm font-normal"
                  value={newPassword.value ?? ''}
                  onInput={(__event) => {
                    newPassword.value = View.inputValue(__event.currentTarget, newPassword.value);
                  }}
                />
              </label>
              <Button
                type="submit"
                loading={saving.value}
                variant="outline"
                size="lg"
                children={() => t.value('settings.password.set_submit')}
              />
            </form>
          )}
        />
      ) : (
        <SettingsSection
          title={t.value('settings.password.heading')}
          testId="settings-password"
          children={() => (
            <form onSubmit={submit} className="space-y-5">
              <div className="grid max-w-2xl gap-5 sm:grid-cols-2">
                <label className="block text-sm font-medium text-foreground">
                  {t.value('settings.password.old_label')}{' '}
                  <input
                    type="password"
                    autoComplete="current-password"
                    required={true}
                    className="field-input mt-1.5 w-full text-sm font-normal"
                    value={oldPassword.value ?? ''}
                    onInput={(__event) => {
                      oldPassword.value = View.inputValue(__event.currentTarget, oldPassword.value);
                    }}
                  />
                </label>
                <label className="block text-sm font-medium text-foreground">
                  {t.value('settings.password.new_label')}{' '}
                  <input
                    type="password"
                    autoComplete="new-password"
                    required={true}
                    className="field-input mt-1.5 w-full text-sm font-normal"
                    value={newPassword.value ?? ''}
                    onInput={(__event) => {
                      newPassword.value = View.inputValue(__event.currentTarget, newPassword.value);
                    }}
                  />
                </label>
              </div>
              <Button
                type="submit"
                loading={saving.value}
                variant="outline"
                size="lg"
                children={() => t.value('settings.password.submit')}
              />
            </form>
          )}
        />
      )}
    </>
  );
});
export default PasswordSection;
