import * as View from '../../../react/view';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { localeStore } from '../../../i18n';
import { siteText as s } from '../../../i18n/site';
import { navigate } from '../../../router';
import { links } from '../../../site/navigation';
import { isDueToday } from '../../../site/fsrs';
import type { ExtendedSiteState } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const CustomDeckResultPage = View.component<ViewProps>(function CustomDeckResultPage(__input) {
  const ext = View.prop(__input, 'ext');
  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const totalCards = View.computed(() => ext.value.customDecks.reduce((sum, d) => sum + d.cards.length, 0));
  const reviewedCards = View.computed(() =>
    ext.value.customDecks.reduce((sum, d) => sum + d.cards.filter((c) => c.fsrs.reps > 0).length, 0),
  );
  const totalReps = View.computed(() =>
    ext.value.customDecks.reduce((sum, d) => sum + d.cards.reduce((s, c) => s + c.fsrs.reps, 0), 0),
  );
  const totalLapses = View.computed(() =>
    ext.value.customDecks.reduce((sum, d) => sum + d.cards.reduce((s, c) => s + c.fsrs.lapses, 0), 0),
  );
  return () => (
    <section className="site-page">
      <div className="site-head">
        <div>
          <button
            onClick={() => navigate(links.customCards)}
            className="site-btn sm"
            style={View.style('margin-bottom:8px;')}
          >
            <ArrowLeft size={14} />
            {s.value.customCards}
          </button>
          <h1>{isZh.value ? '自定义记忆卡学习结算' : 'Custom Deck Study Summary'}</h1>
          <p>
            {isZh.value
              ? '汇总本机自定义卡组复习状态（正式账号 FSRS 6 调度请前往 /review）。'
              : 'Local summary for custom decks. Authenticated FSRS 6 review lives at /review.'}
          </p>
        </div>
        <button onClick={() => navigate(links.customCards)} className="site-btn primary sm">
          <RotateCcw size={14} />
          {s.value.studyDeck}
        </button>
      </div>
      <div className="site-stat-bar">
        <div className="site-stat">
          <span>{isZh.value ? '卡组数量' : 'Decks'}</span>
          <strong>{ext.value.customDecks.length}</strong>
        </div>
        <div className="site-stat">
          <span>{isZh.value ? '总卡片数' : 'Total cards'}</span>
          <strong>{totalCards.value}</strong>
        </div>
        <div className="site-stat">
          <span>{isZh.value ? '已复习卡片' : 'Reviewed'}</span>
          <strong>{reviewedCards.value}</strong>
        </div>
        <div className="site-stat">
          <span>{isZh.value ? '复习 / 遗忘次数' : 'Reps / Lapses'}</span>
          <strong>
            {totalReps.value}
            {' / '}
            {totalLapses.value}
          </strong>
        </div>
      </div>
      <div className="site-list">
        {View.items(ext.value.customDecks).map((deck, __index) => (
          <View.Fragment key={View.keyFor(deck.id)}>
            {
              <div className="site-list-row">
                <div>
                  <strong>{deck.title}</strong>
                  <div className="site-note">{deck.description || '—'}</div>
                </div>
                <span className="site-pill blue">
                  {deck.cards.filter((c) => !isDueToday(c.fsrs)).length}
                  {' / '}
                  {deck.cards.length}
                </span>
              </div>
            }
          </View.Fragment>
        ))}
      </div>
    </section>
  );
});
export default CustomDeckResultPage;
