import { describe, it, expect, beforeEach } from 'vitest';
import { render } from '../lib/react/testing';
import AppSidebar from '../lib/components/shell/AppSidebar';
import SettingsView from '../lib/views/SettingsView';
import SecurityView from '../lib/views/SecurityView';
import EmailSettingsView from '../lib/views/EmailSettingsView';
import { setLocale } from '../lib/i18n';
import { matchRoute, routeStore } from '../lib/router';
import { routes } from '../lib/router/routes';

describe('Account navigation', () => {
  beforeEach(() => { setLocale('zh-CN'); });
  it('does not expose legacy keys or sharing',()=>{
    expect(matchRoute('/settings/keys',routes).route).toBeNull();
    const {html}=render(SettingsView,{props:{initialLoading:false}});
    expect(html).not.toContain('settings-nav-keys');
    expect(html).not.toContain('settings-share-policy');
  });

  it('highlights only the general tab on /settings, not every settings tab', () => {
    routeStore.set(matchRoute('/settings'));
    const { html } = render(SettingsView, { props: { initialLoading: false } });
    expect(html).toMatch(/href="\/settings"[^>]*data-testid="settings-nav-general"[^>]*aria-current="page"/);
    expect(html).not.toMatch(/data-testid="settings-nav-keys"[^>]*aria-current="page"/);
  });

  it('no longer offers an API keys link in the main navigation', () => {
    const { html } = render(AppSidebar);
    expect(html).not.toContain('href="/settings/keys"');
    // The settings entry itself is still in the main nav: otherwise the negative assertion above would "pass" even if the whole nav were deleted.
    expect(html).toContain('href="/settings"');
  });

});

describe('settings tabs after the merge', () => {
  beforeEach(() => {
    setLocale('zh-CN');
  });

  it('offers exactly three tabs for profile, security and email', () => {
    const { html } = render(SettingsView, { props: { initialLoading: false } });
    for (const id of ['general', 'security', 'email']) {
      expect(html).toContain(`data-testid="settings-nav-${id}"`);
    }
    expect(html).not.toContain('data-testid="settings-nav-totp"');
    expect(html).not.toContain('data-testid="settings-nav-notifications"');
  });

  it('moves the password form off the general page onto the security page', () => {
    expect(render(SettingsView, { props: { initialLoading: false } }).html).not.toContain('data-testid="settings-password"');
    routeStore.set(matchRoute('/settings/security'));
    const { html } = render(SecurityView);
    expect(html).toContain('data-testid="settings-password"');
    expect(html).toContain('data-testid="totp-view"');
    expect(html).toMatch(/data-testid="settings-nav-security"[^>]*aria-current="page"/);
  });

  it('shows notification preferences on the email page', () => {
    const { html } = render(EmailSettingsView);
    expect(html).toContain('data-testid="notifications-view"');
  });
});
