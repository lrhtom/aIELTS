import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from '../lib/react/testing';
import { createInitialExtendedState } from '../lib/site/seed';
import ModelsPanel from '../lib/components/site/ModelsPanel';

const { account, api, timezone } = await vi.hoisted(async () => {
  const { writable } = await import('../lib/react/store');
  const account = writable<{ authenticated: boolean; user: { id: string } | null }>({
    authenticated: true, user: { id: 'tester' },
  });
  return { account, api: vi.fn(), timezone: writable('UTC') };
});
vi.mock('../lib/auth', () => ({ authStore: account, timeZoneStore: timezone }));
vi.mock('../lib/site/backend', () => ({ siteRequest: api, SiteError: class extends Error {} }));

const primary = 'https://example.test/v1/chat/completions';
const other = 'https://secondary.test/v1/chat/completions';
const settings = {
  models: [
    { id: 'one', name: 'Model One', model: 'official-1', provider: 'openai', enabled: true,
      keyConfiguredOnServer: true, lastStatus: 'untested', lastTestedAt: null, baseUrl: 'server-managed' },
    { id: 'two', name: 'Model Two', model: 'custom-2', provider: 'custom', enabled: true,
      keyConfiguredOnServer: true, lastStatus: 'untested', lastTestedAt: null, baseUrl: primary },
  ],
  allowedEndpoints: [primary, other], selectedModelId: 'one', aiRetryLimit: 1,
};

describe('Models account panel', () => {
  let instance: ReturnType<typeof mount> | null;
  let target: HTMLElement;

  beforeEach(() => {
    api.mockReset().mockResolvedValue(settings);
    account.set({ authenticated: true, user: { id: 'tester' } });
    target = document.createElement('div');
    document.body.appendChild(target);
  });

  afterEach(async () => {
    if (instance) await unmount(instance);
    instance = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  async function render(owner: string | null = 'tester') {
    const ext = createInitialExtendedState();
    instance = mount(ModelsPanel, { target, props: { owner, ext } });
    flushSync();
    await tick();
    await tick();
    return ext;
  }

  function enter(control: HTMLInputElement | HTMLSelectElement, value: string) {
    control.value = value;
    const event = control instanceof HTMLSelectElement ? 'change' : 'input';
    control.dispatchEvent(new Event(event, { bubbles: true }));
    flushSync();
  }

  function save() {
    target.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  }

  it('keeps guests in local demonstration mode with no credential field', async () => {
    account.set({ authenticated: false, user: null });
    await render(null);
    expect(target.querySelector('input[type=password]')).toBeNull();
    expect(target.querySelector('form')).not.toBeNull();
    expect(api).not.toHaveBeenCalled();
  });

  it('uses server values for selection and retries, with no automatic model test', async () => {
    const ext = await render();
    expect(api).toHaveBeenCalledOnce();
    expect(api.mock.calls[0]?.slice(0, 3)).toEqual(['models', undefined, 'GET']);
    api.mockResolvedValueOnce({ ...settings, selectedModelId: 'two' });
    const buttons = target.querySelectorAll<HTMLButtonElement>('.site-list-row button[aria-pressed]');
    buttons[1]!.click();
    await tick();
    expect(api.mock.calls[1]?.[1]).toEqual({ action: 'select', id: 'two' });
    expect(ext.selectedModelId).toBe('two');
    api.mockResolvedValueOnce({ ...settings, aiRetryLimit: 2, selectedModelId: 'two' });
    enter(target.querySelector('select')!, '2');
    await tick();
    expect(api.mock.calls[2]?.[1]).toEqual({ action: 'retry', retryLimit: 2 });
    expect(ext.aiRetryLimit).toBe(2);
  });

  it('requires a new key after endpoint changes and excludes it from workspace data', async () => {
    const ext = await render();
    const buttons = target.querySelectorAll<HTMLButtonElement>('.site-list-row')[1]!.querySelectorAll('button');
    buttons[2]!.click();
    await tick();
    const key = target.querySelector<HTMLInputElement>('input[type=password]')!;
    expect(key.required).toBe(false);
    key.value = 'sample';
    enter(target.querySelector<HTMLSelectElement>('form select')!, other);
    expect(key.value).toBe('');
    expect(key.required).toBe(true);
    save();
    expect(api).toHaveBeenCalledOnce();
    key.value = 'example-credential';
    save();
    expect(key.value).toBe('');
    await tick();
    expect(api.mock.calls[1]?.[1]).toEqual({
      action: 'edit', id: 'two', baseUrl: other, name: 'Model Two', model: 'custom-2', apiKey: 'example-credential',
    });
    expect(JSON.stringify(ext)).not.toContain('example-credential');
    expect(target.textContent).not.toContain('example-credential');
  });

  it('keeps official keyless deployments available and asks before testing a saved model', async () => {
    const official = { ...settings.models[0]!, keyConfiguredOnServer: false };
    api.mockResolvedValueOnce({ ...settings, models: [official] });
    await render();
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirm);
    const test = target.querySelectorAll<HTMLButtonElement>('.site-list-row button')[1]!;
    expect(test.disabled).toBe(false);
    test.click();
    expect(api).toHaveBeenCalledOnce();
    api.mockResolvedValueOnce({ ...settings, testStatus: 'ok' });
    test.click();
    await tick();
    expect(api.mock.calls[1]?.[1]).toEqual({ action: 'test', id: 'one' });
  });

  it('edits the same approved endpoint without resending credentials and confirms deletion', async () => {
    await render();
    const buttons = target.querySelectorAll<HTMLElement>('.site-list-row')[1]!.querySelectorAll('button');
    buttons[2]!.click();
    await tick();
    const fields = target.querySelectorAll<HTMLInputElement>('form input');
    enter(fields[0]!, 'Updated');
    save();
    await tick();
    expect(api.mock.calls[1]?.[1]).toEqual({ action: 'edit', id: 'two', name: 'Updated', model: 'custom-2', baseUrl: primary });
    vi.stubGlobal('confirm', () => true);
    await tick();
    const remove = target.querySelectorAll<HTMLElement>('.site-list-row')[1]!.querySelectorAll('button')[3]!;
    expect(remove.disabled).toBe(false);
    remove.click();
    await tick();
    expect(api.mock.calls[2]?.[1]).toEqual({ action: 'delete', id: 'two' });
  });

  it('requires consent for a test and never stores a draft key, even when the request fails', async () => {
    const ext = await render();
    const fields = target.querySelectorAll<HTMLInputElement>('form input');
    enter(fields[0]!, 'Draft');
    enter(fields[1]!, 'third');
    enter(target.querySelector<HTMLSelectElement>('form select')!, primary);
    fields[2]!.value = 'draft-credential';
    const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    vi.stubGlobal('confirm', confirm);
    const test = target.querySelector<HTMLButtonElement>('form button[type=button]')!;
    test.click();
    expect(api).toHaveBeenCalledOnce();
    api.mockRejectedValueOnce(new Error('draft-credential'));
    test.click();
    await tick();
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(api.mock.calls[1]?.[1]).toEqual({ action: 'test', baseUrl: primary, model: 'third', apiKey: 'draft-credential' });
    expect(fields[2]!.value).toBe('');
    expect(JSON.stringify(ext)).not.toContain('draft-credential');
    expect(target.textContent).not.toContain('draft-credential');
  });
});
