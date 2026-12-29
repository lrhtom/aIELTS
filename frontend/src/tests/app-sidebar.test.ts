import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { render } from '../lib/react/testing';
import AppSidebar from '../lib/components/shell/AppSidebar';
import { authStore } from '../lib/auth';
import { routeStore, matchRoute } from '../lib/router';
import { setLocale } from '../lib/i18n';
import type { User } from '../lib/api';

function signIn(role: string): void {
  const user: User = { id: '1', username: 'demo', email: 'demo@example.com', role, locale: 'zh-CN', timezone: 'UTC', has_password: true };
  authStore.set({ initialized: true, loading: false, authenticated: true, user, error: null });
}

describe('AppSidebar', () => {
  beforeEach(() => {
    setLocale('zh-CN');
    routeStore.set(matchRoute('/'));
  });

  afterEach(() => {
    authStore.set({ initialized: false, loading: false, authenticated: false, user: null, error: null });
  });

  it('hides the admin entry from a non-admin user', () => {
    signIn('user');
    const { html } = render(AppSidebar);
    expect(html).not.toContain('href="/admin/users"');
    expect(html).toContain('href="/settings"');
  });

  it('shows the admin entry to an admin, pointing at the first admin page', () => {
    signIn('admin');
    const { html } = render(AppSidebar);
    expect(html).toContain('href="/admin/users"');
  });

  it('has no flashcard routes in the account sidebar',()=>{
    signIn('user');
    for (const collapsed of [false,true]) {
      const {html}=render(AppSidebar,{props:{collapsed}});
      expect(html).toContain('href="/settings"');
      expect(html).not.toMatch(/href="\/(decks|review|stats|media|today|presets|import)/);
    }
  });
});
