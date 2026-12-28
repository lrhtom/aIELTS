import { describe, it, expect, afterEach, vi } from 'vitest';
import { mount, unmount, flushSync, tick } from '../lib/react/testing';
import ExamSpeech from '../lib/components/site/ExamSpeech';

vi.mock('../lib/auth', async () => {
  const { readable } = await import('../lib/react/store');
  return { authStore: readable({ user: { id: 'sample' } }) };
});
vi.mock('../lib/api', () => ({ apiClient: { getCsrfToken: () => 'token' } }));

describe('Speech controls', () => {
  let instance: ReturnType<typeof mount> | null = null;

  function render(compact: boolean) {
    const target = document.createElement('div');
    document.body.appendChild(target);
    instance = mount(ExamSpeech, { target, props: { transcript: 'Hello! Question two.', compact } });
    flushSync();
    return target;
  }

  function selectVoice(target: HTMLElement, voice: string) {
    const control = target.querySelector('select')!;
    control.value = voice;
    control.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(control.value).toBe(voice);
    if (voice !== 'browser') expect(target.querySelector('input[type=range]')).toBeNull();
  }

  afterEach(async () => {
    if (instance) await unmount(instance);
    instance = null;
    document.body.replaceChildren();
    vi.unstubAllGlobals();
  });

  it('keeps sentence navigation in browser mode and sends nothing if consent is declined', async () => {
    const fetcher = vi.fn();
    const consent = vi.fn(() => false);
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('confirm', consent);
    const target = render(false);
    expect(target.querySelector('input[type=range]')).not.toBeNull();
    expect(target.querySelector('select')!.value).toBe('browser');
    selectVoice(target, 'nova');
    expect(consent).not.toHaveBeenCalled();
    target.querySelector<HTMLButtonElement>('button.primary')!.click();
    await tick();
    expect(consent, target.textContent ?? '').toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
    selectVoice(target, 'browser');
    expect(target.querySelector('input[type=range]')).not.toBeNull();
  });

  it('aborts in-flight synthesis when switching voices or cancelling a speaking prompt', async () => {
    vi.stubGlobal('confirm', () => true);
    const signals: AbortSignal[] = [];
    vi.stubGlobal('fetch', (_url: string, options: RequestInit) => {
      const signal = options.signal!;
      signals.push(signal);
      return new Promise((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason)));
    });
    const target = render(true);
    expect(target.querySelector('input[type=range]')).toBeNull();
    selectVoice(target, 'alloy');
    target.querySelector<HTMLButtonElement>('button.primary')!.click();
    await tick();
    expect(signals[0]?.aborted, target.textContent ?? '').toBe(false);
    selectVoice(target, 'onyx');
    expect(signals[0]?.aborted).toBe(true);
    target.querySelector<HTMLButtonElement>('button.primary')!.click();
    await tick();
    target.querySelector<HTMLButtonElement>('button')!.click();
    await tick();
    expect(signals[1]?.aborted).toBe(true);
    expect(target.querySelector('button.primary')).not.toBeNull();
  });
});
