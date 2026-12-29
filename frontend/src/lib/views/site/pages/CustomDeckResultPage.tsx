import * as View from '../../../react/view';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import { authStore } from '../../../auth';
import { siteText as s } from '../../../i18n/site';
import { vocabSessionText as t } from '../../../i18n/vocabSessions';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { formatDelta, previewIntervals, type Rating } from '../../../site/fsrs';
import { createDeckSession, deckQuota, loadDeckSession, reviewCard, saveSession, sessionKey, undoCard } from '../../../site/vocabSessions';
import type { CustomDeck, ExtendedSiteState } from '../../../site/types';
import './VocabularyTraining.css';

type Props = { ext: ExtendedSiteState };
const deckKey = (id: string) => sessionKey(authStore.value.user?.id, 'deck:' + id);
const deckUrl = (id: string, result = false) =>
  links.customCards + (result ? '/result' : '/study') + '?deckId=' + encodeURIComponent(id);
const ratings = [1, 2, 3, 4] as const;

function names() {
  return { 1: s.value.rateAgain, 2: s.value.rateHard, 3: s.value.rateGood, 4: s.value.rateEasy };
}

export function startDeck(deck: CustomDeck, dueOnly: boolean, practice = false) {
  const session = createDeckSession(deck, dueOnly, practice);
  if (!session.queue.length) return false;
  saveSession(deckKey(deck.id), session);
  navigate(deckUrl(deck.id));
  return true;
}

export function deckResumeLink(deck: CustomDeck) {
  const session = loadDeckSession(deckKey(deck.id), deck.id);
  if (!session) return null;
  const complete = session.ratings.length === session.queue.length;
  return (
    <a className="site-btn sm" href={deckUrl(deck.id, complete)}>
      {complete ? s.value.customCardsResult : t.value.resume}
    </a>
  );
}

function Back() {
  return <a className="site-btn sm" href={links.customCards}><ArrowLeft size={14} />{s.value.customCards}</a>;
}

export const DeckStudy = View.component<Props>(function DeckStudy(input) {
  const ext = View.prop(input, 'ext');
  const id = routeStore.value.query.deckId ?? routeStore.value.query.id ?? '';
  const key = deckKey(id);
  const data = View.state(loadDeckSession(key, id));
  const revealed = View.state(false);
  const error = View.state('');
  const deck = View.computed(() => ext.value.customDecks.find((item) => item.id === id));

  function rate(rating: Rating | null) {
    const session = data.value;
    if (!deck.value || !session) return;
    const success = rating === null ? undoCard(session, deck.value) : reviewCard(session, deck.value, rating);
    if (!success) {
      error.value = t.value.changed;
      return;
    }
    revealed.value = false;
    error.value = saveSession(key, session) ? '' : t.value.notice;
    if (session.ratings.length === session.queue.length) navigate(deckUrl(id, true), true);
  }

  return () => {
    const session = data.value;
    const active = deck.value;
    const position = session?.ratings.length ?? 0;
    const next = session?.queue[position];
    const card = active?.cards.find((item) => item.id === next?.id);
    const intervals = card && previewIntervals(card.fsrs);
    return (
      <section className="site-page">
        <header className="site-head"><div><Back /><h1>{active?.title ?? s.value.customCards}</h1></div>
          {session && <span>{position} / {session.queue.length}</span>}
        </header>
        {error.value && <div role="alert" className="site-alert error">{error.value}</div>}
        {!active ? <div className="site-empty">{t.value.missing}</div>
          : !session ? (
            <div className="site-panel vocab-session">
              <button className="site-btn primary" disabled={!active.cards.length} onClick={() => {
                const created = createDeckSession(active, false);
                if (!created.queue.length) { error.value = t.value.tomorrow; return; }
                data.value = created;
                saveSession(key, created);
              }}>{s.value.studyDeck}</button>
            </div>
          ) : !next ? <a className="site-btn primary" href={deckUrl(id, true)}>{s.value.customCardsResult}</a>
          : !card || !intervals || card.fsrs.version !== next.version ? <div className="site-empty">{t.value.changed}</div>
          : (
            <article className="site-panel vocab-session">
              {session.practice && <p className="site-note">{t.value.freePractice}</p>}
              <progress aria-label={s.value.studyDeck} value={position} max={session.queue.length} />
              <h2 className="card-face">{card.front}</h2>
              {card.hint && <p className="site-note">{card.hint}</p>}
              {revealed.value ? (
                <>
                  <p className="card-face">{card.back}</p>
                  <div className="site-row">
                    {ratings.map((rating) => (
                      <button key={rating} className={'site-btn' + (rating === 3 ? ' primary' : '')}
                        onClick={() => rate(rating)}>{names()[rating]}{!session.practice && ' (' + intervals[rating] + ')'}</button>
                    ))}
                  </div>
                </>
              ) : <button className="site-btn primary" onClick={() => revealed.value = true}>{t.value.flip}</button>}
              {position > 0 && <button className="site-btn sm" onClick={() => rate(null)}>
                <RotateCcw size={14} />{s.value.undoRating}
              </button>}
            </article>
          )}
      </section>
    );
  };
});

const CustomDeckResultPage = View.component<Props>(function CustomDeckResultPage(input) {
  const ext = View.prop(input, 'ext');
  const error = View.state('');
  return () => {
    const id = routeStore.value.query.deckId ?? routeStore.value.query.id ?? '';
    const deck = ext.value.customDecks.find((item) => item.id === id);
    const session = loadDeckSession(deckKey(id), id);
    const rows = session?.ratings ?? [];
    const average = rows.length ? (rows.reduce((sum, row) => sum + row.rating, 0) / rows.length).toFixed(2) : '—';
    return (
      <section className="site-page">
        <header className="site-head"><div><Back /><h1>{s.value.customCardsResult}</h1></div></header>
        {!session || !deck ? <p className="site-empty">{t.value.missing}</p> : (
          <div className="site-panel vocab-session">
            <h2>{session.title}</h2>
            {session.practice && <p className="site-note">{t.value.freePractice}</p>}
            {!deckQuota(deck).left && <p role="status">{t.value.tomorrow}</p>}
            <div className="site-stat-bar">
              <div className="site-stat"><span>{t.value.cards}</span><strong>{rows.length} / {session.queue.length}</strong></div>
              <div className="site-stat"><span>{t.value.average}</span><strong>{average}</strong></div>
            </div>
            {error.value && <p role="status" className="site-alert info">{error.value}</p>}
            <div className="site-row">
              {rows.length < session.queue.length && <a className="site-btn" href={deckUrl(deck.id)}>{t.value.resume}</a>}
              <button className="site-btn primary" disabled={!deck.cards.length}
                onClick={() => startDeck(deck, false, true)}>{t.value.freePractice}</button>
              <button className="site-btn" onClick={() => {
                if (!startDeck(deck, true)) error.value = deckQuota(deck).left ? t.value.noDue : t.value.tomorrow;
              }}>{t.value.due}</button>
              <a className="site-btn" href="/vocabulary/plans">{s.value.plans}</a>
            </div>
            {rows.map((row) => (
              <div key={row.id} className="site-list-row">
                <div><strong>{row.front}</strong><p>{row.back}</p></div>
                <div>
                  <span className="site-pill blue">{t.value.badge} · {names()[row.rating]}</span>
                  {!session.practice && row.dueAt && <p>{t.value.nextReview} · {new Date(row.dueAt).toLocaleString()} ({formatDelta(row.intervalMs)})</p>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    );
  };
});

export default CustomDeckResultPage;
