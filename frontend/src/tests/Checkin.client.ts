import { it, expect, vi } from 'vitest';
import { mount, unmount } from '../lib/react/testing';
import { DailyCheckin, nextMilestone } from '../lib/components/site/DailyCheckin';
import { createInitialExtendedState } from '../lib/site/seed';
import { updateWallet } from '../lib/site/backend';

vi.mock('../lib/site/backend', () => ({ updateWallet: vi.fn() }));

it('shows milestone hints only within the five-day window', () => {
  expect([1, 2, 6, 7, 26, 1000].map(nextMilestone)).toEqual([undefined, 7, 7, undefined, 30, undefined]);
});

it('prevents double submission and displays the credited check-in amount, not the net wallet delta', async () => {
  const ext = createInitialExtendedState();
  const today = '2026-02-02';
  ext.checkins = [];
  const target = document.createElement('div');
  vi.mocked(updateWallet).mockImplementationOnce(async () => {
    ext.checkins.push({ date: today, bonus: 11000, makeup: false });
    return 42;
  });
  const app = mount(DailyCheckin, { target, props: { ext, today, streak: 6 } });
  try {
    const button = target.querySelector('button')!;
    button.click();
    button.click();
    await vi.waitFor(() => expect(target.textContent).toContain('+' + (11000).toLocaleString()));
    expect(button.disabled).toBe(true);
    expect(updateWallet).toHaveBeenCalledTimes(1);
    expect(target.textContent).not.toContain('+42');
  } finally {
    await unmount(app);
  }
});
