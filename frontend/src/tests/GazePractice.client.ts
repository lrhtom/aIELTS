import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, unmount, flushSync } from '../lib/react/testing';
import { gazeText } from '../lib/i18n/Gaze';
import { siteText } from '../lib/i18n/site';
import GazePractice from '../lib/views/site/pages/GazePractice';

describe('Local gaze camera lifecycle', () => {
  let instance: ReturnType<typeof mount> | undefined;

  function show() {
    const target = document.createElement('div');
    document.body.appendChild(target);
    instance = mount(GazePractice, { target, props: {
      labels: gazeText.value, site: siteText.value, word: { word: 'test' },
      cardId: 'test', revealed: false, reviewOnly: false, intervals: {}, reveal: vi.fn(), rate: vi.fn(), speak: vi.fn(),
    } });
    return (label: string) => {
      const button = Array.from(target.querySelectorAll('button')).find((element) => element.textContent === label);
      expect(button).toBeDefined();
      flushSync(() => button!.click());
    };
  }

  afterEach(async () => {
    if (instance) await unmount(instance);
    instance = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    document.body.replaceChildren();
  });

  it('never opens a camera from mode selection and releases a late permission grant', async () => {
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] };
    let grant!: (value: typeof stream) => void;
    const getUserMedia = vi.fn(() => new Promise<typeof stream>((resolve) => { grant = resolve; }));
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    const click = show();
    click(gazeText.value.mouse);
    click(gazeText.value.eye);
    expect(getUserMedia).not.toHaveBeenCalled();
    click(gazeText.value.start);
    expect(getUserMedia).toHaveBeenCalledWith(expect.objectContaining({ audio: false }));
    click(gazeText.value.manual);
    grant(stream);
    await Promise.resolve();
    expect(stop).toHaveBeenCalledOnce();
    expect(fetcher).not.toHaveBeenCalled();
  });
});
