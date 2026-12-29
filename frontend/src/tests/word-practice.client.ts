import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, unmount } from '../lib/react/testing';
import VocabReadAloud from '../lib/components/site/VocabReadAloud';
import VocabCopy from '../lib/components/site/VocabCopy';

const word = { word: 'forest', meaning: 'n. 森林；树林' };
const target = document.createElement('div');
let instance: object | undefined;

class Engine {
  static active: Engine[] = [];
  lang = '';
  start = () => Engine.active.push(this);
  abort = vi.fn();
  onresult?: (event: unknown) => void;
  onerror?: () => void;
  onend?: () => void;
  say(transcript: string, isFinal = true) {
    const results = [Object.assign([{transcript}], { isFinal })];
    flushSync(() => this.onresult?.({ results }));
  }
}

function open(recognizer: typeof Engine | undefined) {
  vi.stubGlobal('SpeechRecognition', recognizer);
  vi.stubGlobal('webkitSpeechRecognition', undefined);
  const rate = vi.fn();
  instance = mount(VocabReadAloud, {target, props: { word, intervals: {}, reviewOnly: false, rate }});
  return rate;
}

function buttons() {
  return target.querySelectorAll<HTMLButtonElement>('button');
}

afterEach(async () => {
  if (instance) await unmount(instance);
  instance = undefined;
  vi.unstubAllGlobals();
  Engine.active = [];
});

describe('word practice', () => {
  it('starts only by request, requires final results in both languages and unlocks ratings afterwards', () => {
    const rate = open(Engine);
    expect(Engine.active).toHaveLength(0);
    expect(buttons()[3]!.disabled).toBe(true);
    flushSync(() => buttons()[1]!.click());
    const first = Engine.active[0]!;
    expect(first.lang).toBe('en-US');
    first.say('forest', false);
    expect(Engine.active).toHaveLength(1);
    first.say('forest');
    flushSync(() => first.onend!());
    const next = Engine.active[1]!;
    expect(next.lang).toBe('zh-CN');
    expect(buttons()[3]!.disabled).toBe(true);
    next.say('树林');
    flushSync(() => next.onend!());
    flushSync(() => buttons()[2]!.click());
    expect(rate).toHaveBeenCalledWith(1);
  });

  it('allows a manual rating after access denial and releases the engine on navigation', async () => {
    const rate = open(Engine);
    flushSync(() => buttons()[1]!.click());
    const first = Engine.active[0]!;
    flushSync(() => first.onerror!());
    expect(first.abort).toHaveBeenCalledOnce();
    flushSync(() => buttons()[2]!.click());
    flushSync(() => buttons()[2]!.click());
    expect(rate).toHaveBeenCalledWith(1);
    flushSync(() => buttons()[1]!.click());
    const retry = Engine.active[1]!;
    await unmount(instance!);
    instance = undefined;
    expect(retry.abort).toHaveBeenCalledOnce();
    expect(retry.onend).toBeNull();
  });

  it('still allows self-rating without an installed speech engine', () => {
    const rate = open(undefined);
    flushSync(() => buttons()[1]!.click());
    flushSync(() => buttons()[1]!.click());
    expect(rate).toHaveBeenCalledWith(1);
  });

  it('keeps the copy submission locked until all repetitions are present', () => {
    const submit = vi.fn();
    instance = mount(VocabCopy, {target, props: { word, remaining: 3, defaultDays: 2, reviewOnly: false, submit }});
    const box = target.querySelector('textarea')!;
    const form = target.querySelector('form')!;
    const enter = (input: string) => {
      box.value = input;
      flushSync(() => box.dispatchEvent(new Event('input', { bubbles: true })));
      flushSync(() => form.dispatchEvent(new Event('submit', { bubbles: true })));
    };
    enter('forest forests');
    expect(submit).not.toHaveBeenCalled();
    enter('forest forest forest');
    expect(submit).toHaveBeenCalledExactlyOnceWith({input: 'forest forest forest', days: 2});
  });
});
