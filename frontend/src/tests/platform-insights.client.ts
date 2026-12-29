import { it, expect } from 'vitest';
import { mount, unmount, flushSync } from '../lib/react/testing';
import PracticeInsights from '../lib/components/site/PracticeInsights';
import { profileBackground, profileImage } from '../lib/components/site/ProfileControls';
import { createInitialExtendedState } from '../lib/site/seed';
import { blankStudy } from '../lib/views/teacher/study';
import { practiceResults } from '../lib/site/platformStats';

it('opens submitted reading and listening reports from the same statistics view', async () => {
  const target = document.createElement('div');
  document.body.appendChild(target);
  const data = createInitialExtendedState();
  data.readingPassages[0]!.submitted = true;
  data.listeningSections[0]!.submitted = true;
  const props = { results: practiceResults(blankStudy(), data), plans: data.plans, exams: [] };
  const instance = mount(PracticeInsights, { target, props });
  try {
    flushSync();
    expect(target.querySelector('a[href^="/reading/result?bankId="]')).toBeTruthy();
    target.querySelector('button')!.click();
    for (let i = 0; i < 20; i++) await Promise.resolve();
    flushSync();
    expect(target.querySelector('a[href^="/listening/result?bankId="]')).toBeTruthy();
  } finally {
    unmount(instance);
    target.remove();
  }
});

it('accepts only known background presets and safe inline images', () => {
  const sky = 'linear-gradient(135deg,#e0f2fe 0%,#bfdbfe 100%)';
  expect(profileBackground(sky)).toBe(sky);
  expect(profileBackground('url(/unexpected)')).toBe('#ffffff');
  expect(profileImage('data:image/svg+xml;base64,QQ==')).toBe('');
  expect(profileImage('data:image/jpeg;base64,QQ==')).toBe('data:image/jpeg;base64,QQ==');
});
