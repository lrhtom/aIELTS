import { afterEach, expect, it, vi } from 'vitest';
import { mount, unmount, tick, state, flushSync } from '../lib/react/testing';
import { createInitialExtendedState, STORE_PRODUCTS } from '../lib/site/seed';
import { accountDate } from '../lib/site/platformStats';
import { shiftDate } from '../lib/site/assetHistory';
import AssetsStorePage from '../lib/views/site/AssetsStorePage';

const { account, route, update, timezone } = await vi.hoisted(async () => {
  const { writable } = await import('../lib/react/store');
  return {
    account: writable({ authenticated: true, user: { id: 'wallet-test', timezone: 'Asia/Shanghai' } }),
    route: writable({ query: { panel: '' } }),
    timezone: writable('Asia/Shanghai'),
    update: vi.fn(),
  };
});
vi.mock('../lib/auth', () => ({ authStore: account, timeZoneStore: timezone }));
vi.mock('../lib/router', () => ({ routeStore: route }));
vi.mock('../lib/site/backend', () => ({
  siteRequest: vi.fn(async () => ({ archive: { cash: [], days: {}, after: {} } })),
  updateWallet: update,
  SiteError: class extends Error {},
}));

let instance: ReturnType<typeof mount> | undefined;
afterEach(async () => {
  if (instance) await unmount(instance);
  instance = undefined;
  document.body.replaceChildren();
  update.mockReset();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  localStorage.removeItem('aielts:purchase:wallet-test');
});

function render(panel: string, initialTab: 'assets' | 'store' = 'assets') {
  const target = document.createElement('div');
  document.body.appendChild(target);
  route.set({ query: { panel } });
  const today = accountDate(new Date(), 'Asia/Shanghai');
  const registeredOn = shiftDate(today, -2);
  const ext = state({ ...createInitialExtendedState(), registeredOn }).value;
  ext.atBalance = 1000000;
  ext.cart = [];
  ext.backpack = [{ itemType: 'MAKEUP_CARD', count: 1 }];
  ext.checkins = [{ date: shiftDate(today, -1), makeup: false, bonus: 1000 }];
  update.mockResolvedValue(null);
  instance = mount(AssetsStorePage, { target, props: { ext, initialTab } });
  return { target, ext, registeredOn };
}

async function click(target: Element, selector: string) {
  const button = target.querySelector<HTMLButtonElement>(selector);
  expect(button).toBeTruthy();
  flushSync(() => button!.click());
  await tick();
}

it('only offers eligible check-ins and requires confirmation before submitting one wallet command', async () => {
  const { target, ext, registeredOn } = render('backpack');
  const confirm = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
  vi.stubGlobal('confirm', confirm);
  expect(target.querySelector('.asset-statement')).toBeNull();
  await click(target, '.asset-pack [aria-expanded]');
  expect(target.querySelectorAll('.asset-pack .site-row button')).toHaveLength(1);
  await click(target, '.asset-pack .site-row button');
  expect(update).not.toHaveBeenCalled();
  await click(target, '.asset-pack .site-row button');
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(ext, { action: 'makeup', date: registeredOn });
  expect(ext.backpack[0]!.count).toBe(1);
});

it('renders the registered study days and responds to the ledger subpage', async () => {
  const { target } = render('calendar');
  expect(target.querySelectorAll('.asset-week button')).toHaveLength(3);
  expect(target.querySelectorAll('.asset-week button.checked')).toHaveLength(1);
  expect(target.querySelectorAll('.asset-week button[tabindex="0"]')).toHaveLength(1);
  const selected = target.querySelector<HTMLButtonElement>('.asset-week button[tabindex="0"]')!;
  flushSync(() => selected.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })));
  expect(document.activeElement).toBe(target.querySelector('.asset-week button.checked'));
  flushSync(() => route.set({ query: { panel: 'ledger' } }));
  await tick();
  expect(target.querySelector('.asset-calendar')).toBeNull();
  expect(target.querySelector('.asset-statement')).toBeTruthy();
  expect(update).not.toHaveBeenCalled();
});

it('updates the basket identity on a change, then submits the updated quantity and no local debit', async () => {
  const { target, ext } = render('', 'store');
  const product = STORE_PRODUCTS.find((row) => row.priceCurrency === 'AT_COIN')!;
  const card = target.querySelectorAll('article')[STORE_PRODUCTS.indexOf(product)]!;
  await click(card, 'button:last-child');
  const prior = JSON.stringify(ext.cart);
  await click(target, '.site-list-row button:nth-of-type(2)');
  expect(ext.cart[0]!.quantity).toBe(2);
  expect(JSON.stringify(ext.cart)).not.toBe(prior);
  await click(target, '.site-list-row button:nth-of-type(1)');
  expect(ext.cart[0]!.quantity).toBe(1);
  expect(JSON.stringify(ext.cart)).not.toBe(prior);
  await click(target, '.site-section .asset-title button');
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(ext, { action: 'store', items: ext.cart, key: expect.any(String) });
  expect(ext.atBalance).toBe(1000000);
});
