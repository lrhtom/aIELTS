import { afterEach, expect, it, vi } from 'vitest';
import { mount, unmount, flushSync } from '../lib/react/testing';
import ListeningPlayer from '../lib/components/site/ListeningPlayer';
import { speechAt, speechTimeline } from '../lib/site/listeningTime';

vi.mock('../lib/auth', () => ({ authStore: { value: { user: { id: 'fixture' } } } }));
vi.mock('../lib/api', () => ({ apiClient: { getCsrfToken: () => 'fixture' } }));
vi.mock('../lib/site/speechAudio', () => ({
  voices: ['nova'],
  validLength: () => true,
  requestSpeech: async () => new Blob(['test'], { type: 'audio/mpeg' }),
}));

let player: ReturnType<typeof mount> | undefined;
afterEach(async () => {
  if (player) await unmount(player);
  player = undefined;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  document.body.replaceChildren();
  localStorage.clear();
});

function renderPlayer() {
  const target = document.createElement('div');
  document.body.appendChild(target);
  player = mount(ListeningPlayer, {
    target,
    props: { transcript: 'One two three four five six seven eight nine ten. Next sentence.' },
  });
  return {
    clock: () => target.querySelector('.playback-time span')!.textContent!,
    toggle: () => flushSync(() => target.querySelector<HTMLButtonElement>('[data-listen-toggle]')!.click()),
  };
}

it('uses a normal-speed timeline for seeking and replaces estimated segments with measured time', () => {
  const timeline = speechTimeline(['one two three four', 'last sentence'], [4, 2]);
  expect(timeline.duration).toBe(6);
  expect(speechAt(timeline, 2)?.text).toBe('three four');
  expect(speechAt(timeline, 4)?.text).toBe('last sentence');
  expect(speechAt(timeline, 6)).toBeUndefined();
});

it('shows elapsed time, excludes a pause and stops the clock between utterances', () => {
  vi.useFakeTimers();
  const spoken: SpeechSynthesisUtterance[] = [];
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(public text: string) {} });
  vi.stubGlobal('speechSynthesis', {
    cancel: vi.fn(), pause: vi.fn(), resume: vi.fn(),
    speak: (utterance: SpeechSynthesisUtterance) => spoken.push(utterance),
  });
  const { clock, toggle } = renderPlayer();
  const tick = (ms: number) => flushSync(() => vi.advanceTimersByTime(ms));
  const event = new Event('speech') as SpeechSynthesisEvent;
  expect(clock()).toBe('00:00 / 00:05');
  toggle();
  spoken[0]!.onstart?.(event);
  tick(1200);
  expect(clock()).toBe('00:01 / 00:05');
  toggle();
  tick(8000);
  expect(clock()).toBe('00:01 / 00:05');
  toggle();
  tick(1000);
  flushSync(() => spoken[0]!.onend?.(event));
  tick(5000);
  expect(clock()).toBe('00:02 / 00:03');
  spoken[1]!.onstart?.(event);
  tick(2000);
  flushSync(() => spoken[1]!.onend?.(event));
  expect(clock()).toBe('00:04 / 00:04');
  toggle();
  expect(clock()).toBe('00:00 / 00:04');
});

it('uses recording metadata and currentTime for generated audio', async () => {
  const audio = {
    duration: 127.4, currentTime: 62.5, play: vi.fn(), pause: vi.fn(), removeAttribute: vi.fn(),
    onloadedmetadata: null as (() => void) | null, ontimeupdate: null as (() => void) | null,
  };
  vi.stubGlobal('Audio', class { constructor() { return audio; } });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:fixture');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
  const { clock, toggle } = renderPlayer();
  const voice = document.querySelector('select')!;
  voice.value = 'nova';
  flushSync(() => voice.dispatchEvent(new Event('change', { bubbles: true })));
  toggle();
  await vi.waitFor(() => expect(audio.play).toHaveBeenCalled());
  flushSync(() => audio.onloadedmetadata?.());
  expect(clock()).toBe('00:00 / 02:07');
  flushSync(() => audio.ontimeupdate?.());
  expect(clock()).toBe('01:02 / 02:07');
  expect(document.querySelector('.playback-time small')).toBeNull();
});
