<script lang="ts">
  import { authStore } from '../../auth';
  import { updateWallet } from '../../site/backend';
  import { Backpack, CalendarCheck2, Coins, ShoppingCart, Trash2 } from '@lucide/svelte';
  import { localeStore } from '../../i18n';
  import { siteText as s } from '../../i18n/site';
  import { STORE_PRODUCTS } from '../../site/seed';
  import { claimIdempotencyKey, computeCheckinBonus, computeStreak, todayIsoDate } from '../../site/storage';
  import type { ExtendedSiteState } from '../../site/types';

  let {
    initialTab = 'assets',
    ext = $bindable(),
  }: {
    initialTab?: 'assets' | 'store';
    ext: ExtendedSiteState;
  } = $props();

  // svelte-ignore state_referenced_locally
  let tab = $state<'assets' | 'store'>(initialTab);
  $effect(() => { tab = initialTab; });

  let statusMsg = $state('');
  let errorMsg = $state('');
  const isZh = $derived($localeStore.startsWith('zh'));
  const today = todayIsoDate();
  const checkedSet = $derived(new Set(ext.checkins.map((c) => c.date)));
  const streak = $derived(computeStreak(checkedSet, today));
  const makeupCount = $derived(ext.backpack.find((b) => b.itemType === 'MAKEUP_CARD')?.count ?? 0);

  const last7Missed = $derived.by(() => {
    const out: string[] = [];
    for (let i = 1; i <= 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = todayIsoDate(d);
      if (!checkedSet.has(iso)) out.push(iso);
    }
    return out;
  });

  function grantMakeupCard(amount: number) {
    const item = ext.backpack.find((b) => b.itemType === 'MAKEUP_CARD');
    if (item) item.count += amount;
    else ext.backpack.push({ itemType: 'MAKEUP_CARD', count: amount });
  }

  let purchaseKey = crypto.randomUUID();
  let purchaseItems = '';
  async function submit(command: object, clearCart = false) {
    errorMsg = statusMsg = '';
    try {
      const difference = await updateWallet(ext, command);
      if (difference === null) return;
      if (clearCart) ext.cart = [];
      purchaseKey = crypto.randomUUID();
      statusMsg = difference > 0 ? '+' + difference.toLocaleString() + ' AT' : $s.done;
    } catch {
      errorMsg = isZh ? '交易未确认，请刷新后核对余额。' : 'Transaction unconfirmed. Refresh to check your balance.';
    }
  }
  function buy(items: ExtendedSiteState['cart'], clearCart = false) {
    const next = JSON.stringify(items);
    if (purchaseItems !== next) purchaseKey = crypto.randomUUID();
    purchaseItems = next;
    void submit({ action: 'store', key: purchaseKey, items }, clearCart);
  }

  function checkinToday() {
    if ($authStore.user) { void submit({ action: 'checkin', date: today }); return; }
    errorMsg = '';
    const key = `checkin:${today}`;
    if (checkedSet.has(today) || !claimIdempotencyKey(ext, key)) return;
    const nextStreak = streak + 1;
    const bonus = computeCheckinBonus(nextStreak);
    ext.checkins.push({ date: today, makeup: false, bonus });
    if (nextStreak % 30 === 0) grantMakeupCard(1);
    ext.atBalance += bonus;
    ext.transactions.unshift({
      id: crypto.randomUUID(), createdAt: Date.now(), delta: bonus,
      currency: 'AT_COIN', reason: `Daily check-in (streak ${nextStreak})`,
      idempotencyKey: key, source: 'checkin',
    });
    statusMsg = `+${bonus.toLocaleString()} AT`;
  }

  function makeup(dateStr: string) {
    if ($authStore.user) { void submit({ action: 'makeup', date: dateStr }); return; }
    errorMsg = '';
    if (makeupCount <= 0) { errorMsg = $s.noMakeupCard; return; }
    const key = `makeup:${dateStr}`;
    if (checkedSet.has(dateStr) || !claimIdempotencyKey(ext, key)) return;
    const item = ext.backpack.find((b) => b.itemType === 'MAKEUP_CARD')!;
    item.count -= 1;
    ext.checkins.push({ date: dateStr, makeup: true, bonus: 1000 });
    ext.atBalance += 1000;
    ext.transactions.unshift({
      id: crypto.randomUUID(), createdAt: Date.now(), delta: 1000,
      currency: 'AT_COIN', reason: `Makeup check-in (${dateStr})`,
      idempotencyKey: key, source: 'makeup',
    });
    statusMsg = `${dateStr} +1,000 AT`;
  }

  function purchase(productId: string) {
    errorMsg = '';
    const prod = STORE_PRODUCTS.find((p) => p.id === productId);
    if (!prod) return;
    if (prod.priceCurrency === 'CNY') {
      errorMsg = $s.cnyBlocked;
      return;
    }
    if (ext.atBalance < prod.priceAmount) {
      errorMsg = $s.insufficientAt;
      return;
    }
    if ($authStore.user) { buy([{ productId, quantity: 1 }]); return; }
    ext.atBalance -= prod.priceAmount;
    ext.transactions.unshift({
      id: crypto.randomUUID(), createdAt: Date.now(), delta: -prod.priceAmount,
      currency: 'AT_COIN', reason: `Store purchase: ${prod.nameEn}`,
      idempotencyKey: `store:${crypto.randomUUID()}`, source: 'store',
    });
    if (prod.rewardType === 'MAKEUP_CARD') grantMakeupCard(prod.rewardAmount);
    statusMsg = $s.done;
  }

  function addToCart(productId: string) {
    const existing = ext.cart.find((c) => c.productId === productId);
    if (existing) existing.quantity += 1;
    else ext.cart.push({ productId, quantity: 1 });
  }

  function checkoutCart() {
    errorMsg = '';
    let totalAt = 0;
    for (const item of ext.cart) {
      const prod = STORE_PRODUCTS.find((p) => p.id === item.productId);
      if (!prod) { errorMsg = $s.unavailableProduct; return; }
      if (prod.priceCurrency === 'CNY') {
        errorMsg = $s.cnyBlocked;
        return;
      }
      if (prod.priceCurrency === 'AT_COIN') totalAt += prod.priceAmount * item.quantity;
    }
    if (totalAt > ext.atBalance) { errorMsg = $s.insufficientAt; return; }
    if ($authStore.user) { buy(ext.cart, true); return; }
    for (const item of [...ext.cart]) {
      for (let i = 0; i < item.quantity; i++) purchase(item.productId);
    }
    ext.cart = [];
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>{tab === 'assets' ? $s.assets : $s.store}</h1>
      <p>{tab === 'assets' ? $s.assetsSubtitle : $s.storeSubtitle}</p>
    </div>
    <span class="site-pill blue"><Coins size={13} />{ext.atBalance.toLocaleString()} AT</span>
  </div>

  <div class="site-tabs">
    <button class="site-tab" aria-pressed={tab === 'assets'} onclick={() => (tab = 'assets')}>{$s.assets}</button>
    <button class="site-tab" aria-pressed={tab === 'store'} onclick={() => (tab = 'store')}>{$s.store} ({ext.cart.length})</button>
  </div>

  {#if statusMsg}<div class="site-alert info" role="status">{statusMsg}</div>{/if}
  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}

  {#if tab === 'assets'}
    <div class="site-stat-bar">
      <div class="site-stat"><span>{$s.currentBalance}</span><strong>{ext.atBalance.toLocaleString()}</strong></div>
      <div class="site-stat"><span>{$s.streakDays}</span><strong>{streak}{$s.daysUnit}</strong></div>
      <div class="site-stat"><span><Backpack size={13} style="display:inline;margin-right:4px;" />{$s.makeupCards}</span><strong>{makeupCount}</strong></div>
      <div class="site-stat"><span>{$s.txHistory}</span><strong>{ext.transactions.length}</strong></div>
    </div>

    <div class="site-row" style="margin-bottom:16px;">
      <button class="site-btn primary" disabled={checkedSet.has(today)} onclick={checkinToday}>
        <CalendarCheck2 size={15} />{checkedSet.has(today) ? $s.checkedIn : $s.checkinNow}
      </button>
      <span class="site-note">{$s.checkinRewardHint}</span>
    </div>

    {#if last7Missed.length}
      <div class="site-section">
        <h2>{$s.makeupAction} (7d)</h2>
        <div class="site-row">
          {#each last7Missed as d}
            <button class="site-btn sm" onclick={() => makeup(d)}>{d} · {$s.makeupAction}</button>
          {/each}
        </div>
      </div>
    {/if}

    <div class="site-section">
      <h2>{$s.txHistory}</h2>
      <div class="site-table-wrap">
        <table class="site-table">
          <thead><tr><th>Time</th><th>Reason</th><th>Delta</th><th>Source</th></tr></thead>
          <tbody>
            {#each ext.transactions as tx (tx.id)}
              <tr>
                <td>{new Date(tx.createdAt).toLocaleString($localeStore)}</td>
                <td>{tx.reason}</td>
                <td><span class="site-pill" class:green={tx.delta > 0} class:red={tx.delta < 0}>{tx.delta > 0 ? `+${tx.delta}` : tx.delta} AT</span></td>
                <td>{tx.source}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </div>
  {:else}
    <div class="site-grid-2" style="margin-bottom:20px;">
      {#each STORE_PRODUCTS as prod (prod.id)}
        <article class="site-panel" style="display:grid;gap:10px;">
          <div class="site-row" style="justify-content:space-between;">
            <strong>{isZh ? prod.nameZh : prod.nameEn}</strong>
            <span class="site-pill" class:blue={prod.priceCurrency === 'AT_COIN'} class:amber={prod.priceCurrency === 'CNY'}>
              {prod.priceCurrency === 'AT_COIN' ? `${prod.priceAmount} AT` : `¥${prod.priceAmount}`}
            </span>
          </div>
          <p class="site-note">{isZh ? prod.descZh : prod.descEn}</p>
          <div class="site-row">
        <button class="site-btn primary sm" onclick={() => purchase(prod.id)}>
              {prod.priceCurrency === 'CNY' ? ($localeStore.startsWith('zh') ? '暂未开放' : 'Unavailable') : $s.buyNow}
            </button>
            <button class="site-btn sm" onclick={() => addToCart(prod.id)}><ShoppingCart size={13} />{$s.addToCart}</button>
          </div>
        </article>
      {/each}
    </div>

    <div class="site-section">
      <h2>{$s.cart} ({ext.cart.length})</h2>
      {#if ext.cart.length}
        <div class="site-list">
          {#each ext.cart as ci (ci.productId)}
            {@const prod = STORE_PRODUCTS.find((p) => p.id === ci.productId)}
            <div class="site-list-row">
                <span>{prod ? (isZh ? prod.nameZh : prod.nameEn) : $s.unavailableProduct} × {ci.quantity}</span>
                <button class="site-btn sm" onclick={() => (ext.cart = ext.cart.filter((x) => x.productId !== ci.productId))}><Trash2 size={13} /></button>
            </div>
          {/each}
        </div>
        <button class="site-btn primary" style="margin-top:12px;" onclick={checkoutCart}>{$s.checkout}</button>
      {:else}
        <div class="site-empty">{$s.noData}</div>
      {/if}
    </div>
  {/if}
</section>
