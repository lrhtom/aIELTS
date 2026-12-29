import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushSync, mount, state, unmount } from '../lib/react/testing';
import { createInitialExtendedState } from '../lib/site/seed';
import { siteText } from '../lib/i18n/site';
import { oralOptions } from '../lib/i18n/SpeakingOptions';
import { counts } from '../lib/site/speakingWorkflow';
import SpeakingModule from '../lib/views/site/SpeakingModule';

const { invoke, navigate } = vi.hoisted(() => ({ invoke: vi.fn(), navigate: vi.fn() }));
vi.mock('../lib/router', () => ({ navigate, routeStore: { value: {query:{}, path:'/speaking'} } }));
vi.mock('../lib/views/site/pages/SpeakingConversation', () => ({ default: () => null }));
vi.mock('../lib/auth', () => ({ authStore: {value: { user: { id: 'tester' } }} }));
vi.mock('../lib/api', () => ({ apiClient: { getCsrfToken: () => null } }));
vi.mock('../lib/site/workflows', () => ({ runDeterministicWorkflow: invoke }));
vi.mock('../lib/components/site/WorkflowPipelineBar', () => ({default: () => null}));

const target = document.createElement('div');
function button(label: string) {
  const element = Array.from(target.querySelectorAll('button')).find((item) => item.textContent?.trim() === label);
  if (!element) throw Error('Missing button ' + label);
  return element;
}

const success = (part: keyof typeof counts) => ({
  ok:true,
  data: Array.from({length:counts[part]}, (_, i) => ({topic:'A journey',question:part+' '+i})),
});

describe('spoken exam setup', () => {
  afterEach(() => {
    vi.resetAllMocks();
    sessionStorage.clear();
  });

  it('resumes a full exam after cancelling Part 2 and does not create a partial session', async () => {
    const ext = state(createInitialExtendedState()).value;
    const instance = mount(SpeakingModule,{target,props:{ext}});
    try {
      invoke.mockResolvedValueOnce(success('part1'))
        .mockImplementationOnce(({signal}) => new Promise((_,reject) => signal.addEventListener('abort', () => reject(Error('Stopped')))))
        .mockResolvedValueOnce(success('part2'))
        .mockResolvedValueOnce(success('part3'));
      flushSync(() => button('FULL').click());
      flushSync(() => button(oralOptions.value.model).click());
      flushSync(() => button(siteText.value.startSession).click());
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledTimes(2));
      expect(button(siteText.value.startSession).disabled).toBe(true);
      flushSync(() => button(siteText.value.cancel).click());
      await vi.waitFor(() => expect(button(siteText.value.startSession).disabled).toBe(false));
      expect(ext.speakingSessions).toHaveLength(0);
      flushSync(() => button(siteText.value.startSession).click());
      await vi.waitFor(() => expect(navigate).toHaveBeenCalledOnce());
      expect(invoke).toHaveBeenCalledTimes(4);
      expect(ext.speakingSessions[0]?.prompts).toHaveLength(17);
      expect(ext.speakingSessions[0]?.turns).toHaveLength(1);
    } finally { await unmount(instance); }
  });

  it('sends all five interference groups and the East Midlands option for scenario validation', async () => {
    const ext = state(createInitialExtendedState()).value;
    const instance = mount(SpeakingModule, {target,props:{ext}});
    try {
      invoke.mockResolvedValueOnce({ok:true, data:{allowed:true,message:'Hello'}});
      flushSync(() => button(siteText.value.spScenario).click());
      for (const key of ['accent','eastmidlands','crosstalk','noise','smalltalk','audioquality','phone'] as const) {
        flushSync(() => button(oralOptions.value[key]).click());
      }
      const submit = Array.from(target.querySelectorAll('button.site-btn.primary')).at(-1)! as HTMLButtonElement;
      flushSync(() => submit.click());
      await vi.waitFor(() => expect(invoke).toHaveBeenCalledOnce());
      expect(invoke.mock.calls[0]![0].input.config).toMatchObject({
        mode:'scenario_check', modifiers:{accent:['eastmidlands'],crosstalk:[],noise:[],smalltalk:[],audioquality:['phone']},
      });
      expect(ext.speakingSessions[0]?.prompts).toEqual(['Hello']);
    } finally { await unmount(instance); }
  });
});
