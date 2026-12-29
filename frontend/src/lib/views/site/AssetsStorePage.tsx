import * as View from '../../react/view';
import { authStore } from '../../auth';
import { platformText as t } from '../../i18n/platform';
import { accountDate } from '../../site/platformStats';
import { routeStore } from '../../router';
import { assetText as a } from '../../i18n/assetHistory';
import { makeupDates, type ActivityArchive } from '../../site/assetHistory';
import { AssetBackpack, AssetCalendar } from './pages/AssetCalendar';
import AssetLedger from './pages/AssetLedger';
import './pages/AssetHistory.css';
import { siteRequest, SiteError, updateWallet } from '../../site/backend';
import { Backpack, CalendarCheck2, Coins, ShoppingCart, Trash2, Minus, Plus } from 'lucide-react';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import { STORE_PRODUCTS } from '../../site/seed';
import { claimIdempotencyKey, computeCheckinBonus, computeStreak } from '../../site/storage';
import type { ExtendedSiteState } from '../../site/types';
type ViewProps = {
  initialTab?: 'assets' | 'store';
  ext: ExtendedSiteState;
};
const AssetsStorePage = View.component<ViewProps>(function AssetsStorePage(__input) {
  const initialTab = View.prop(__input, 'initialTab', () => 'assets' as const);
  const ext = View.prop(__input, 'ext');

  const tab = View.state<'assets' | 'store'>(initialTab.value);

  View.watch(() => {
    tab.value = initialTab.value;
  });

  const archive = View.rawState<ActivityArchive | undefined>(undefined);
  const historyFailed = View.state(false);
  View.watch(() => {
    const account = authStore.value.user?.id;
    archive.value = undefined;
    historyFailed.value = false;
    if (!account || tab.value !== 'assets') return;
    const abort = new AbortController();
    void siteRequest<{archive: ActivityArchive}>('wallet/history', undefined, 'GET', abort.signal)
      .then((result) => {
        if (!abort.signal.aborted && authStore.value.user?.id === account) archive.value = result.archive;
      })
      .catch(() => { if (!abort.signal.aborted) historyFailed.value = true; });
    return () => abort.abort();
  });
  const statusMsg = View.state('');
  const errorMsg = View.state('');
  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const timezone = View.computed(() => authStore.value.user?.timezone);
  const now = View.state(Date.now());
  View.onMount(() => {
    const timer = window.setInterval(() => { now.value = Date.now(); }, 30000);
    return () => window.clearInterval(timer);
  });
  const day = View.computed(() => accountDate(new Date(now.value), timezone.value));
  const panel = View.computed(() => {
    const value = routeStore.value.query.panel;
    return value === 'calendar' || value === 'backpack' || value === 'ledger' ? value : 'overview';
  });
  const registered = View.computed(() => authStore.value.user
    ? (ext.value as ExtendedSiteState & { registeredOn?: string }).registeredOn ?? '' : undefined);
  const busy = View.state(false);
  const checkedSet = View.computed(() => new Set(ext.value.checkins.map((c) => c.date)));
  const streak = View.computed(() => computeStreak(checkedSet.value, day.value));
  const makeupCount = View.computed(() => ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD')?.count ?? 0);

  const last7Missed = View.computed(() => makeupDates(day.value, checkedSet.value, registered.value));

  function grantMakeupCard(amount: number) {
    const item = ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD');
    if (item) item.count += amount;
    else ext.value.backpack.push({ itemType: 'MAKEUP_CARD', count: amount });
  }

  const pendingKey = 'aielts:purchase:' + authStore.value.user?.id;
  type Line = ExtendedSiteState['cart'][number] & { orderId?: string };
  // Retain a checkout identity in the synced cart until the server confirms the debit.
  // A stale cart on another device can then be reconciled against the authoritative ledger.
  function confirmed(key?: string) {
    return !!key && ext.value.transactions.some((row) => row.idempotencyKey === 'store:' + key);
  }
  View.onMount(() => {
    if (!authStore.value.user) return;
    try {
      const pending = JSON.parse(localStorage.getItem(pendingKey) || 'null');
      if (
        confirmed((ext.value.cart[0] as Line | undefined)?.orderId) ||
        (pending?.clearCart && confirmed(pending.key) && pending.basket === JSON.stringify(ext.value.cart))
      )
        ext.value.cart = [];
      if (confirmed(pending?.key)) localStorage.removeItem(pendingKey);
    } catch {
      errorMsg.value = t.value.storage;
    }
  });
  async function submit(
    command: {
      action: string;
      date?: string;
      key?: string;
      items?: ExtendedSiteState['cart'];
    },
    clearCart = false,
  ) {
    if (busy.value) return;
    busy.value = true;
    errorMsg.value = statusMsg.value = '';
    try {
      const difference = await updateWallet(ext.value, command);
      if (difference === null) return;
      if (clearCart && JSON.stringify(ext.value.cart) === JSON.stringify(command.items)) ext.value.cart = [];
      if (command.key) localStorage.removeItem(pendingKey);
      statusMsg.value = difference > 0 ? '+' + difference.toLocaleString() + ' AT' : s.value.done;
    } catch (error) {
      if (command.key && error instanceof SiteError && error.status === 400) localStorage.removeItem(pendingKey);
      errorMsg.value = t.value.unknown;
    } finally {
      busy.value = false;
    }
  }
  function buy(items: ExtendedSiteState['cart'], clearCart = false) {
    if (busy.value) return;
    try {
      const basket = JSON.stringify(items);
      const pending = JSON.parse(localStorage.getItem(pendingKey) || 'null');
      if (pending && pending.basket !== basket && !window.confirm(t.value.pendingPurchase)) {
        errorMsg.value = t.value.pendingPurchase;
        return;
      }
      const key =
        (pending?.basket === basket ? pending?.key : undefined) ??
        (items[0] as Line | undefined)?.orderId ??
        crypto.randomUUID();
      localStorage.setItem(pendingKey, JSON.stringify({ key, basket, clearCart }));
      void submit({ action: 'store', key, items: JSON.parse(basket) }, clearCart);
    } catch {
      errorMsg.value = t.value.storage;
    }
  }

  function checkinToday() {
    const today = day.value;
    if (authStore.value.user) {
      void submit({ action: 'checkin', date: today });
      return;
    }
    errorMsg.value = '';
    const key = `checkin:${today}`;
    if (checkedSet.value.has(today) || !claimIdempotencyKey(ext.value, key)) return;
    const nextStreak = streak.value + 1;
    const bonus = computeCheckinBonus(nextStreak);
    ext.value.checkins.push({ date: today, makeup: false, bonus });
    if (nextStreak % 30 === 0) grantMakeupCard(1);
    ext.value.atBalance += bonus;
    ext.value.transactions.unshift({
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      delta: bonus,
      currency: 'AT_COIN',
      reason: `Daily check-in (streak ${nextStreak})`,
      idempotencyKey: key,
      source: 'checkin',
    });
    statusMsg.value = `+${bonus.toLocaleString()} AT`;
  }

  function makeup(dateStr: string) {
    if (busy.value || !last7Missed.value.includes(dateStr)) return;
    if (authStore.value.user) {
      void submit({ action: 'makeup', date: dateStr });
      return;
    }
    errorMsg.value = '';
    if (makeupCount.value <= 0) {
      errorMsg.value = s.value.noMakeupCard;
      return;
    }
    const key = `makeup:${dateStr}`;
    if (checkedSet.value.has(dateStr) || !claimIdempotencyKey(ext.value, key)) return;
    const item = ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD')!;
    item.count -= 1;
    ext.value.checkins.push({ date: dateStr, makeup: true, bonus: 1000 });
    ext.value.atBalance += 1000;
    ext.value.transactions.unshift({
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      delta: 1000,
      currency: 'AT_COIN',
      reason: `Makeup check-in (${dateStr})`,
      idempotencyKey: key,
      source: 'makeup',
    });
    statusMsg.value = `${dateStr} +1,000 AT`;
  }

  function purchase(productId: string) {
    errorMsg.value = '';
    const prod = STORE_PRODUCTS.find((p) => p.id === productId);
    if (!prod) return;
    if (prod.priceCurrency === 'CNY') {
      errorMsg.value = s.value.cnyBlocked;
      return;
    }
    if (ext.value.atBalance < prod.priceAmount) {
      errorMsg.value = s.value.insufficientAt;
      return;
    }
    if (authStore.value.user) {
      buy([{ productId, quantity: 1 }]);
      return;
    }
    ext.value.atBalance -= prod.priceAmount;
    ext.value.transactions.unshift({
      id: crypto.randomUUID(),
      createdAt: Date.now(),
      delta: -prod.priceAmount,
      currency: 'AT_COIN',
      reason: `Store purchase: ${prod.nameEn}`,
      idempotencyKey: `store:${crypto.randomUUID()}`,
      source: 'store',
    });
    if (prod.rewardType === 'MAKEUP_CARD') grantMakeupCard(prod.rewardAmount);
    statusMsg.value = s.value.done;
  }

  const basket = View.computed(() => {
    let cards = 0;
    let cost = 0;
    let quantity = 0;
    let valid = true;
    for (const line of ext.value.cart) {
      const product = STORE_PRODUCTS.find((item) => item.id === line.productId);
      quantity += line.quantity;
      if (!product || product.priceCurrency !== 'AT_COIN') {
        valid = false;
        continue;
      }
      cards += product.rewardAmount * line.quantity;
      cost += product.priceAmount * line.quantity;
    }
    return { cards, cost, quantity, valid };
  });

  function changeQuantity(productId: string, delta: number) {
    if (busy.value) return;
    const product = STORE_PRODUCTS.find((item) => item.id === productId);
    const existing = ext.value.cart.find((line) => line.productId === productId);
    if (delta > 0) {
      if (!product || product.priceCurrency !== 'AT_COIN') return;
      if (basket.value.cards + product.rewardAmount * delta > 100) {
        errorMsg.value = t.value.limit;
        return;
      }
    }
    const quantity = (existing?.quantity ?? 0) + delta;
    errorMsg.value = statusMsg.value = '';
    if (quantity <= 0) ext.value.cart = ext.value.cart.filter((line) => line.productId !== productId);
    else if (existing) existing.quantity = quantity;
    else ext.value.cart.push({ productId, quantity });
    const orderId = crypto.randomUUID();
    for (const item of ext.value.cart as Line[]) item.orderId = orderId;
  }

  function checkoutCart() {
    errorMsg.value = '';
    let totalAt = 0,
      cards = 0;
    const seen = new Set<string>();
    for (const item of ext.value.cart) {
      const prod = STORE_PRODUCTS.find((p) => p.id === item.productId);
      if (!prod) {
        errorMsg.value = s.value.unavailableProduct;
        return;
      }
      if (prod.priceCurrency === 'CNY') {
        errorMsg.value = s.value.cnyBlocked;
        return;
      }
      cards += item.quantity * prod.rewardAmount;
      if (!Number.isInteger(item.quantity) || item.quantity < 1 || cards > 100 || seen.has(item.productId)) {
        errorMsg.value = t.value.limit;
        return;
      }
      seen.add(item.productId);
      totalAt += prod.priceAmount * item.quantity;
    }
    if (totalAt > ext.value.atBalance) {
      errorMsg.value = s.value.insufficientAt;
      return;
    }
    if (authStore.value.user) {
      buy(ext.value.cart, true);
      return;
    }
    for (const item of [...ext.value.cart]) {
      for (let i = 0; i < item.quantity; i++) purchase(item.productId);
    }
    ext.value.cart = [];
  }
  return () => (
    <section className="site-page">
      <div className="site-head">
        <div>
          <h1>{tab.value === 'assets' ? s.value.assets : s.value.store}</h1>
          <p>{tab.value === 'assets' ? s.value.assetsSubtitle : s.value.storeSubtitle}</p>
        </div>
        <span className="site-pill blue">
          <Coins size={13} />
          {ext.value.atBalance.toLocaleString()}
          {' AT'}
        </span>
      </div>
      <nav className="site-tabs">
        {(['overview', 'calendar', 'backpack', 'ledger'] as const).map((key) => {
          const active = tab.value === 'assets' && panel.value === key;
          return (
            <a key={key} className={active ? 'site-tab active' : 'site-tab'}
              aria-current={active ? 'page' : undefined}
              href={key === 'overview' ? '/assets' : '/assets?panel=' + key}>
              {key === 'ledger' ? a.value.finance : a.value[key]}
            </a>
          );
        })}
        <a href="/store" className={tab.value === 'store' ? 'site-tab active' : 'site-tab'}
          aria-current={tab.value === 'store' ? 'page' : undefined}>
          {s.value.store} ({basket.value.quantity})
        </a>
        <a href="/profile" className="site-tab">{a.value.back}</a>
      </nav>
      {historyFailed.value && <p role="status" className="site-note">{a.value.unavailableHistory}</p>}
      {statusMsg.value ? (
        <div role="status" className="site-alert info">
          {statusMsg.value}
        </div>
      ) : null}
      {errorMsg.value ? (
        <div role="alert" className="site-alert error">
          {errorMsg.value}
        </div>
      ) : null}
      {tab.value === 'assets' ? (
        <>
          <div className="site-stat-bar">
            <div className="site-stat">
              <span>{s.value.currentBalance}</span>
              <strong>{ext.value.atBalance.toLocaleString()}</strong>
            </div>
            <div className="site-stat">
              <span>{s.value.streakDays}</span>
              <strong>
                {streak.value}
                {s.value.daysUnit}
              </strong>
            </div>
            <div className="site-stat">
              <span>
                <Backpack size={13} style={View.style('display:inline;margin-right:4px;')} />
                {s.value.makeupCards}
              </span>
              <strong>{makeupCount.value}</strong>
            </div>
            <div className="site-stat">
              <span>{s.value.txHistory}</span>
              <strong>{ext.value.transactions.length}</strong>
            </div>
          </div>
          <div className="site-row" style={View.style('margin-bottom:16px;')}>
            <button
              disabled={busy.value || checkedSet.value.has(day.value)}
              onClick={checkinToday}
              className="site-btn primary"
            >
              <CalendarCheck2 size={15} />
              {checkedSet.value.has(day.value) ? s.value.checkedIn : s.value.checkinNow}
            </button>
            <span className="site-note">{s.value.checkinRewardHint}</span>
          </div>
          {(panel.value === 'calendar' || panel.value === 'overview') && (
            <AssetCalendar history={archive.value?.days} today={day.value} registered={registered.value} ext={ext.value} />
          )}
          {(panel.value === 'backpack' || panel.value === 'overview') && (
            <AssetBackpack cards={makeupCount.value} missed={last7Missed.value} busy={busy.value} makeup={makeup} />
          )}
          {(panel.value === 'ledger' || panel.value === 'overview') && (
            <AssetLedger archive={archive.value} today={day.value} timezone={timezone.value} ext={ext.value} />
          )}
        </>
      ) : (
        <>
          <div className="site-grid-2" style={View.style('margin-bottom:20px;')}>
            {View.items(STORE_PRODUCTS).map((prod, __index) => (
              <View.Fragment key={View.keyFor(prod.id)}>
                {
                  <article className="site-panel" style={View.style('display:grid;gap:10px;')}>
                    <div className="site-row" style={View.style('justify-content:space-between;')}>
                      <strong>{isZh.value ? prod.nameZh : prod.nameEn}</strong>
                      <span
                        className={View.classes(
                          'site-pill',
                          prod.priceCurrency === 'AT_COIN' && 'blue',
                          prod.priceCurrency === 'CNY' && 'amber',
                        )}
                      >
                        {prod.priceCurrency === 'AT_COIN' ? `${prod.priceAmount} AT` : `¥${prod.priceAmount}`}
                      </span>
                    </div>
                    <p className="site-note">{isZh.value ? prod.descZh : prod.descEn}</p>
                    <div className="site-row">
                      <button
                        disabled={busy.value || prod.priceCurrency === 'CNY'}
                        onClick={() => purchase(prod.id)}
                        className="site-btn primary sm"
                      >
                        {prod.priceCurrency === 'CNY'
                          ? a.value.unavailable
                          : s.value.buyNow}
                      </button>
                      <button
                        disabled={busy.value || prod.priceCurrency === 'CNY'}
                        onClick={() => changeQuantity(prod.id, 1)}
                        className="site-btn sm"
                      >
                        <ShoppingCart size={13} />
                        {s.value.addToCart}
                      </button>
                    </div>
                  </article>
                }
              </View.Fragment>
            ))}
          </div>
          <div className="site-section">
            <h2>
              {s.value.cart}
              {' ('}
              {basket.value.quantity}
              {')'}
            </h2>
            {ext.value.cart.length ? (
              <>
                <div className="site-list">
                  {View.items(ext.value.cart).map((ci, __index) => (
                    <View.Fragment key={View.keyFor(ci.productId)}>
                      {(() => {
                        const prod = STORE_PRODUCTS.find((p) => p.id === ci.productId);
                        return (
                          <div className="site-list-row">
                            <span>
                              {prod ? (isZh.value ? prod.nameZh : prod.nameEn) : s.value.unavailableProduct}
                            </span>
                            <div className="site-row">
                              {prod?.priceCurrency === 'AT_COIN' && (
                                <strong>{(prod.priceAmount * ci.quantity).toLocaleString()} AT</strong>
                              )}
                              <button className="site-btn sm" aria-label={a.value.decrease}
                                disabled={busy.value || ci.quantity <= 1}
                                onClick={() => changeQuantity(ci.productId, -1)}>
                                <Minus size={14} />
                              </button>
                              <span>{ci.quantity}</span>
                              <button className="site-btn sm" aria-label={a.value.increase}
                                disabled={busy.value || prod?.priceCurrency !== 'AT_COIN'}
                                onClick={() => changeQuantity(ci.productId, 1)}>
                                <Plus size={14} />
                              </button>
                              <button className="site-btn sm" disabled={busy.value} aria-label={s.value.delete}
                                onClick={() => changeQuantity(ci.productId, -ci.quantity)}>
                                <Trash2 size={13} />
                              </button>
                            </div>
                          </div>
                        );
                      })()}
                    </View.Fragment>
                  ))}
                </div>
                <div className="asset-title">
                  {basket.value.valid && <strong>{a.value.amount} · {basket.value.cost.toLocaleString()} AT</strong>}
                  <button disabled={busy.value} onClick={checkoutCart} className="site-btn primary">
                    {s.value.checkout}
                  </button>
                </div>
              </>
            ) : (
              <div className="site-empty">{s.value.noData}</div>
            )}
          </div>
        </>
      )}
    </section>
  );
});
export default AssetsStorePage;
