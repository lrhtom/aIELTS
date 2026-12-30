import { expect, it, vi } from 'vitest';
import { mount, unmount } from '../lib/react/testing';
import { classrooms } from '../lib/site/backend';
import { createInitialExtendedState } from '../lib/site/seed';
import StudentClassPage from '../lib/views/site/StudentClassPage';
import { siteText } from '../lib/i18n/site';

vi.mock('../lib/auth', async () => {
  const { writable } = await import('../lib/react/store');
  return { authStore: writable({ user: { id: 'student' } }) };
});

vi.mock('../lib/site/backend', async (load) => ({
  ...(await load<typeof import('../lib/site/backend')>()),
  classrooms: vi.fn(async () => []),
}));

it('accepts a full teacher invitation and sends the normalized code to the server', async () => {
  const target = document.createElement('div');
  const app = mount(StudentClassPage, { target, props: { ext: createInitialExtendedState() } });
  try {
    await vi.waitFor(() => expect(classrooms).toHaveBeenCalledWith(false, undefined));
    expect(target.textContent).toContain(siteText.value.classInviteHelp);
    const input = target.querySelector('form input') as HTMLInputElement;
    const code = '0abc1234def56789';
    expect(input.maxLength).toBeGreaterThanOrEqual(code.length);
    input.value = code;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    const submit = target.querySelector('form button') as HTMLButtonElement;
    await vi.waitFor(() => expect(submit.disabled).toBe(false));
    input.form!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await vi.waitFor(() =>
      expect(classrooms).toHaveBeenCalledWith(false, { action: 'join', code: code.toUpperCase() }),
    );
    await vi.waitFor(() => expect(input.value).toBe(''));
  } finally {
    await unmount(app);
  }
});
