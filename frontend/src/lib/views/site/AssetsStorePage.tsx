import * as View from '../../react/view';
import { authStore } from '../../auth';
import { platformText as t } from '../../i18n/platform';
import { accountDate, ledger } from '../../site/platformStats';
import { SiteError, updateWallet } from '../../site/backend';
import { Backpack, CalendarCheck2, Coins, ShoppingCart, Trash2 } from 'lucide-react';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import { STORE_PRODUCTS } from '../../site/seed';
import { claimIdempotencyKey, computeCheckinBonus, computeStreak, todayIsoDate } from '../../site/storage';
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

  const statusMsg = View.state('');
  const errorMsg = View.state('');
  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const timezone = authStore.value.user?.timezone;
  const today = accountDate(new Date(), timezone);
  const from = View.state(''),
    to = View.state('');
  const invalid = View.computed(() => !!to.value && from.value > to.value);
  const totals = View.computed(() =>
    ledger(ext.value.atBalance, ext.value.transactions, from.value, to.value, timezone),
  );
  const busy = View.state(false);
  const checkedSet = View.computed(() => new Set(ext.value.checkins.map((c) => c.date)));
  const streak = View.computed(() => computeStreak(checkedSet.value, today));
  const makeupCount = View.computed(() => ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD')?.count ?? 0);

  const last7Missed = View.computed(() => {
    const out: string[] = [];
    for (let i = 1; i <= 7; i++) {
      const d = new Date(today + 'T12:00:00');
      d.setDate(d.getDate() - i);
      const iso = todayIsoDate(d);
      const registered = (ext.value as ExtendedSiteState & { registeredOn?: string }).registeredOn;
      if (authStore.value.user && (!registered || iso < registered)) continue;
      if (!checkedSet.value.has(iso)) out.push(iso);
    }
    return out;
  });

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

  function addToCart(productId: string) {
    if (busy.value || STORE_PRODUCTS.find((p) => p.id === productId)?.priceCurrency !== 'AT_COIN') return;
    const existing = ext.value.cart.find((c) => c.productId === productId);
    if (existing) existing.quantity += 1;
    else ext.value.cart.push({ productId, quantity: 1 });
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
      <div className="site-tabs">
        <button aria-pressed={tab.value === 'assets'} onClick={() => (tab.value = 'assets')} className="site-tab">
          {s.value.assets}
        </button>
        <button aria-pressed={tab.value === 'store'} onClick={() => (tab.value = 'store')} className="site-tab">
          {s.value.store}
          {' ('}
          {ext.value.cart.length}
          {')'}
        </button>
      </div>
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
              disabled={busy.value || checkedSet.value.has(today)}
              onClick={checkinToday}
              className="site-btn primary"
            >
              <CalendarCheck2 size={15} />
              {checkedSet.value.has(today) ? s.value.checkedIn : s.value.checkinNow}
            </button>
            <span className="site-note">{s.value.checkinRewardHint}</span>
          </div>
          {last7Missed.value.length ? (
            <div className="site-section">
              <h2>
                {s.value.makeupAction}
                {' (7d)'}
              </h2>
              <div className="site-row">
                {View.items(last7Missed.value).map((d, __index) => (
                  <View.Fragment key={View.keyFor(__index)}>
                    {
                      <button disabled={busy.value} onClick={() => makeup(d)} className="site-btn sm">
                        {d}
                        {' · '}
                        {s.value.makeupAction}
                      </button>
                    }
                  </View.Fragment>
                ))}
              </div>
            </div>
          ) : null}
          <div className="site-section">
            <h2>{s.value.txHistory}</h2>
            <div className="site-row">
              <label className="site-field">
                {t.value.currency}
                <select defaultValue="AT">
                  <option>AT</option>
                  <option disabled>CNY</option>
                </select>
              </label>
              <label className="site-field">
                {t.value.from}
                <input type="date" value={from.value} onChange={(e) => (from.value = e.currentTarget.value)} />
              </label>
              <label className="site-field">
                {t.value.to}
                <input type="date" value={to.value} onChange={(e) => (to.value = e.currentTarget.value)} />
              </label>
            </div>
            <p className="site-note">
              {t.value.ledger} {timezone}
            </p>
            {invalid.value ? (
              <p role="alert">{t.value.invalid}</p>
            ) : (
              <div className="site-stat-bar">
                {(['opening', 'income', 'expense', 'closing'] as const).map((key) => (
                  <div key={key} className="site-stat">
                    <span>{t.value[key]}</span>
                    <strong>{totals.value[key].toLocaleString()}</strong>
                  </div>
                ))}
              </div>
            )}
            <div className="site-table-wrap">
              <table className="site-table">
                <thead>
                  <tr>
                    <th>{'Time'}</th>
                    <th>{'Reason'}</th>
                    <th>{'Delta'}</th>
                    <th>{'Source'}</th>
                  </tr>
                </thead>
                <tbody>
                  {View.items(invalid.value ? [] : totals.value.rows).map((tx, __index) => (
                    <View.Fragment key={View.keyFor(tx.id)}>
                      {
                        <tr>
                          <td>
                            {new Date(tx.createdAt).toLocaleString(localeStore.value, {
                              timeZone: timezone === undefined ? undefined : timezone || 'UTC',
                            })}
                          </td>
                          <td>{tx.reason}</td>
                          <td>
                            <span className={View.classes('site-pill', tx.delta > 0 && 'green', tx.delta < 0 && 'red')}>
                              {tx.delta > 0 ? `+${tx.delta}` : tx.delta}
                              {' AT'}
                            </span>
                          </td>
                          <td>{tx.source}</td>
                        </tr>
                      }
                    </View.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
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
                          ? localeStore.value.startsWith('zh')
                            ? '暂未开放'
                            : 'Unavailable'
                          : s.value.buyNow}
                      </button>
                      <button
                        disabled={busy.value || prod.priceCurrency === 'CNY'}
                        onClick={() => addToCart(prod.id)}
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
              {ext.value.cart.length}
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
                              {' × '}
                              {ci.quantity}
                            </span>
                            <button
                              disabled={busy.value}
                              onClick={() =>
                                (ext.value.cart = ext.value.cart.filter((x) => x.productId !== ci.productId))
                              }
                              className="site-btn sm"
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        );
                      })()}
                    </View.Fragment>
                  ))}
                </div>
                <button
                  disabled={busy.value}
                  onClick={checkoutCart}
                  className="site-btn primary"
                  style={View.style('margin-top:12px;')}
                >
                  {s.value.checkout}
                </button>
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
