import * as View from '../../react/view';
import { authStore } from '../../auth';
import { updateWallet } from '../../site/backend';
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
  const today = todayIsoDate();
  const checkedSet = View.computed(() => new Set(ext.value.checkins.map((c) => c.date)));
  const streak = View.computed(() => computeStreak(checkedSet.value, today));
  const makeupCount = View.computed(() => ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD')?.count ?? 0);

  const last7Missed = View.computed(() => {
    const out: string[] = [];
    for (let i = 1; i <= 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = todayIsoDate(d);
      if (!checkedSet.value.has(iso)) out.push(iso);
    }
    return out;
  });

  function grantMakeupCard(amount: number) {
    const item = ext.value.backpack.find((b) => b.itemType === 'MAKEUP_CARD');
    if (item) item.count += amount;
    else ext.value.backpack.push({ itemType: 'MAKEUP_CARD', count: amount });
  }

  let purchaseKey = crypto.randomUUID();
  let purchaseItems = '';

  async function submit(command: object, clearCart = false) {
    errorMsg.value = statusMsg.value = '';
    try {
      const difference = await updateWallet(ext.value, command);
      if (difference === null) return;
      if (clearCart) ext.value.cart = [];
      purchaseKey = crypto.randomUUID();
      statusMsg.value = difference > 0 ? '+' + difference.toLocaleString() + ' AT' : s.value.done;
    } catch {
      errorMsg.value = isZh.value
        ? '交易未确认，请刷新后核对余额。'
        : 'Transaction unconfirmed. Refresh to check your balance.';
    }
  }
  function buy(items: ExtendedSiteState['cart'], clearCart = false) {
    const next = JSON.stringify(items);
    if (purchaseItems !== next) purchaseKey = crypto.randomUUID();
    purchaseItems = next;
    void submit({ action: 'store', key: purchaseKey, items }, clearCart);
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
    const existing = ext.value.cart.find((c) => c.productId === productId);
    if (existing) existing.quantity += 1;
    else ext.value.cart.push({ productId, quantity: 1 });
  }

  function checkoutCart() {
    errorMsg.value = '';
    let totalAt = 0;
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
      if (prod.priceCurrency === 'AT_COIN') totalAt += prod.priceAmount * item.quantity;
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
            <button disabled={checkedSet.value.has(today)} onClick={checkinToday} className="site-btn primary">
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
                      <button onClick={() => makeup(d)} className="site-btn sm">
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
                  {View.items(ext.value.transactions).map((tx, __index) => (
                    <View.Fragment key={View.keyFor(tx.id)}>
                      {
                        <tr>
                          <td>{new Date(tx.createdAt).toLocaleString(localeStore.value)}</td>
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
                      <button onClick={() => purchase(prod.id)} className="site-btn primary sm">
                        {prod.priceCurrency === 'CNY'
                          ? localeStore.value.startsWith('zh')
                            ? '暂未开放'
                            : 'Unavailable'
                          : s.value.buyNow}
                      </button>
                      <button onClick={() => addToCart(prod.id)} className="site-btn sm">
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
                <button onClick={checkoutCart} className="site-btn primary" style={View.style('margin-top:12px;')}>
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
