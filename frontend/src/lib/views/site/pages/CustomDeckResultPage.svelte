<script lang="ts">
  import { ArrowLeft, RotateCcw } from '@lucide/svelte';
  import { localeStore } from '../../../i18n';
  import { siteText as s } from '../../../i18n/site';
  import { navigate } from '../../../router';
  import { links } from '../../../site/navigation';
  import { isDueToday } from '../../../site/fsrs';
  import type { ExtendedSiteState } from '../../../site/types';

  let { ext }: { ext: ExtendedSiteState } = $props();
  const isZh = $derived($localeStore.startsWith('zh'));
  const totalCards = $derived(ext.customDecks.reduce((sum, d) => sum + d.cards.length, 0));
  const reviewedCards = $derived(ext.customDecks.reduce((sum, d) => sum + d.cards.filter((c) => c.fsrs.reps > 0).length, 0));
  const totalReps = $derived(ext.customDecks.reduce((sum, d) => sum + d.cards.reduce((s, c) => s + c.fsrs.reps, 0), 0));
  const totalLapses = $derived(ext.customDecks.reduce((sum, d) => sum + d.cards.reduce((s, c) => s + c.fsrs.lapses, 0), 0));
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <button class="site-btn sm" style="margin-bottom:8px;" onclick={() => navigate(links.customCards)}>
        <ArrowLeft size={14} />{$s.customCards}
      </button>
      <h1>{isZh ? '自定义记忆卡学习结算' : 'Custom Deck Study Summary'}</h1>
      <p>{isZh ? '汇总本机自定义卡组复习状态（正式账号 FSRS 6 调度请前往 /review）。' : 'Local summary for custom decks. Authenticated FSRS 6 review lives at /review.'}</p>
    </div>
    <button class="site-btn primary sm" onclick={() => navigate(links.customCards)}><RotateCcw size={14} />{$s.studyDeck}</button>
  </div>

  <div class="site-stat-bar">
    <div class="site-stat"><span>{isZh ? '卡组数量' : 'Decks'}</span><strong>{ext.customDecks.length}</strong></div>
    <div class="site-stat"><span>{isZh ? '总卡片数' : 'Total cards'}</span><strong>{totalCards}</strong></div>
    <div class="site-stat"><span>{isZh ? '已复习卡片' : 'Reviewed'}</span><strong>{reviewedCards}</strong></div>
    <div class="site-stat"><span>{isZh ? '复习 / 遗忘次数' : 'Reps / Lapses'}</span><strong>{totalReps} / {totalLapses}</strong></div>
  </div>

  <div class="site-list">
    {#each ext.customDecks as deck (deck.id)}
      <div class="site-list-row">
        <div>
          <strong>{deck.title}</strong>
          <div class="site-note">{deck.description || '—'}</div>
        </div>
        <span class="site-pill blue">{deck.cards.filter((c) => !isDueToday(c.fsrs)).length} / {deck.cards.length}</span>
      </div>
    {/each}
  </div>
</section>
