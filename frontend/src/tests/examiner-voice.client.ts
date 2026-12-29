import { afterEach, describe, it, expect, vi } from 'vitest';
import { mount, unmount, flushSync } from '../lib/react/testing';
import { ExaminerMotion } from '../lib/examiner/ExaminerMotion';
import ExamSpeech from '../lib/components/site/ExamSpeech';

describe('Examiner voice', () => {
  let instance: ReturnType<typeof mount> | undefined;
  afterEach(async () => {
    if (instance) await unmount(instance);
    instance = undefined;
    vi.unstubAllGlobals();
    document.body.replaceChildren();
  });
  it('waits on cold start, then reuses the same English voice on replay and a new prompt', async () => {
    const spoken: SpeechSynthesisUtterance[] = [];
    let voices: SpeechSynthesisVoice[] = [];
    const synth = Object.assign(new EventTarget(), {
      getVoices: () => voices,
      cancel: vi.fn(),
      resume: vi.fn(),
      speak: (u: SpeechSynthesisUtterance) => spoken.push(u),
    });
    vi.stubGlobal('speechSynthesis', synth);
    vi.stubGlobal(
      'SpeechSynthesisUtterance',
      class {
        constructor(public text: string) {}
      },
    );
    const motion = new ExaminerMotion();
    const target = document.createElement('div');
    document.body.appendChild(target);
    function show(transcript: string) {
      instance = mount(ExamSpeech, { target, props: { transcript, motion, compact: true } });
      flushSync();
    }
    show('Where do you live?');
    expect(target.querySelector<HTMLInputElement>('input[type=checkbox]')?.checked).toBe(true);
    expect(spoken).toHaveLength(0);
    voices = [
      { name: 'local', lang: 'zh-CN', localService: true },
      { name: 'Zira', lang: 'en-US', localService: true },
    ] as SpeechSynthesisVoice[];
    synth.dispatchEvent(new Event('voiceschanged'));
    expect(spoken).toHaveLength(1);
    spoken[0]!.onend?.(new Event('end') as SpeechSynthesisEvent);
    flushSync();
    voices.unshift({ name: 'Kate', lang: 'en-GB', localService: true } as SpeechSynthesisVoice);
    target.querySelector<HTMLButtonElement>('button.primary')!.click();
    expect(spoken).toHaveLength(2);
    await unmount(instance!);
    show('What do you study?');
    expect(spoken.map((item) => [item.lang, item.voice?.name])).toEqual(Array(3).fill(['en-US', 'Zira']));
    target.querySelector<HTMLInputElement>('input[type=checkbox]')!.click();
    flushSync();
    expect(motion.autoRead).toBe(false);
    await unmount(instance!);
    show('What do you enjoy?');
    expect(spoken).toHaveLength(3);
  });
});
