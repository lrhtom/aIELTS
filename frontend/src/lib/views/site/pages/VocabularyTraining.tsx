import * as View from '../../../react/view';
import { ArrowLeft, Volume2 } from 'lucide-react';
import { authStore } from '../../../auth';
import { navigate } from '../../../router';
import { siteText as s } from '../../../i18n/site';
import { vocabSessionText as t } from '../../../i18n/vocabSessions';
import {
  gradeWord, loadTrainingSession, readEntries, saveSession, sessionKey, trainingSession,
  type Entry, type TrainingMode, type TrainingSession,
} from '../../../site/vocabSessions';
import type { ExtendedSiteState } from '../../../site/types';
import './VocabularyTraining.css';

const home = '/vocabulary/practice';
const modes: TrainingMode[] = ['mcq', 'dictation', 'complete'];
const key = (mode: string) => sessionKey(authStore.value.user?.id, 'words:' + mode);

export const TrainingSetup = View.component<{ ext: ExtendedSiteState; pool: Entry[] }>(function TrainingSetup(input) {
  const ext = View.prop(input, 'ext');
  const pool = View.prop(input, 'pool');
  const source = View.state('manual');
  const raw = View.state('');
  const mode = View.state<TrainingMode>('mcq');
  const shuffle = View.state(true);
  const error = View.state('');
  function start() {
    const id = source.value;
    const entries = id === 'manual' ? readEntries(raw.value) : id === 'mixed' ? pool.value.slice(0, 20)
      : ext.value.plans.find((plan) => 'plan:' + plan.id === id)?.words
        ?? ext.value.notebooks.find((book) => 'book:' + book.id === id)?.entries
          .map((row) => ({ word: row.word, meaning: row.customMeaning })) ?? [];
    if (!entries.length) {
      error.value = raw.value.trim() && id === 'manual' ? t.value.invalidInput : t.value.first;
      return;
    }
    if (mode.value === 'complete' && entries.some((entry) => !/[a-z]/i.test(entry.word))) {
      error.value = t.value.noLetters;
      return;
    }
    const choices = mode.value === 'mcq' && new Set(entries.map((entry) => entry.meaning)).size < 4
      ? [...entries, ...pool.value.slice(0, 40)]
      : entries;
    const session = trainingSession(mode.value, entries, shuffle.value, choices);
    if (!session) {
      error.value = t.value.choiceHint;
      return;
    }
    saveSession(key(mode.value), session);
    navigate(home + '/' + mode.value + '/doing');
  }
  return () => (
    <form className="site-panel vocab-session" onSubmit={(event) => { event.preventDefault(); start(); }}>
      <h2>{t.value.training}</h2>
      <label className="site-field"><span>{t.value.from}</span>
        <select value={source.value} onChange={(event) => source.value = event.target.value}>
          <option value="manual">{t.value.manual}</option>
          <option value="mixed">{t.value.mixed} · {Math.min(20, pool.value.length)}</option>
          {ext.value.plans.map((plan) => <option key={plan.id} value={'plan:' + plan.id}>{s.value.plans} · {plan.name}</option>)}
          {ext.value.notebooks.map((book) => <option key={book.id} value={'book:' + book.id}>{s.value.words} · {book.title}</option>)}
        </select>
      </label>
      {source.value === 'manual' && (
        <textarea rows={7} aria-label={t.value.manual} placeholder={t.value.input} value={raw.value}
          onChange={(event) => raw.value = event.target.value} />
      )}
      <div className="site-row">
        {modes.map((name) => (
          <button type="button" className={'site-btn' + (name === mode.value ? ' primary' : '')}
            key={name} aria-pressed={mode.value === name} onClick={() => mode.value = name}>{t.value[name]}</button>
        ))}
      </div>
      <label className="site-row">
        <input type="checkbox" checked={shuffle.value} onChange={(event) => shuffle.value = event.target.checked} />
        {t.value.shuffle}
      </label>
      {error.value && <p role="alert" className="site-alert error">{error.value}</p>}
      <div className="site-row">
        <button className="site-btn primary" type="submit">{t.value.start}</button>
        {loadTrainingSession(key(mode.value), mode.value) && (
          <a className="site-btn" href={home + '/' + mode.value + '/doing'}>{t.value.resume}</a>
        )}
      </div>
    </form>
  );
});

export const TrainingDoing = View.component<{ mode: string }>(function TrainingDoing(input) {
  const mode = input.values.mode;
  const storage = key(mode);
  const data = View.state(loadTrainingSession(storage, mode));
  const notice = View.state(false);
  function update(session: TrainingSession) {
    data.value = session;
    notice.value = !saveSession(storage, session);
  }
  function play(word: string) {
    if (typeof window.speechSynthesis === 'undefined' || !window.speechSynthesis) return;
    window.speechSynthesis.cancel();
    const voice = new SpeechSynthesisUtterance(word);
    voice.lang = 'en-GB';
    window.speechSynthesis.speak(voice);
  }
  const spoken = View.computed(() => {
    const session = data.value;
    return session?.mode === 'dictation' && !session.answers[session.index] ? session.questions[session.index]?.word : undefined;
  });
  View.watch(() => {
    const word = spoken.value;
    if (!word) return;
    const timer = window.setTimeout(() => play(word), 200);
    return () => window.clearTimeout(timer);
  });
  View.onDestroy(() => window.speechSynthesis?.cancel());

  function adjacent(field: HTMLInputElement, direction: number) {
    const inputs = Array.from(field.parentElement?.querySelectorAll('input') ?? []);
    inputs[inputs.indexOf(field) + direction]?.focus();
  }

  return () => {
    const session = data.value;
    if (!session || !modes.includes(session.mode)) return (
      <section className="site-page"><a href={home} className="site-btn">{s.value.back}</a>
        <p className="site-empty">{t.value.missing}</p></section>
    );
    const { questions, index, answers, draft } = session;
    const question = questions[index];
    const result = answers[index];
    const mistakes = questions.filter((_, i) => answers[i]?.ok === false);
    function restart(wrongOnly: boolean) {
      if (!session) return;
      const entries = wrongOnly ? mistakes : questions;
      const retry = trainingSession(session.mode, entries, session.shuffle, questions);
      update(retry ?? { ...session, questions: entries, index: 0, answers: [], draft: '' });
    }
    return (
      <section className="site-page">
        <header className="site-head">
          <div><a className="site-btn sm" href={home}><ArrowLeft size={14} />{s.value.back}</a>
            <h1>{t.value[session.mode]}</h1></div>
          <span>{Math.min(index + 1, questions.length)} / {questions.length}</span>
        </header>
        {notice.value && <p role="alert" className="site-alert error">{t.value.notice}</p>}
        {!question ? (
          <section className="site-panel vocab-session">
            <h2>{t.value.result} · {answers.length - mistakes.length} / {questions.length}</h2>
            <div className="site-row">
              <button className="site-btn primary" onClick={() => restart(false)}>{t.value.repeat}</button>
              {!!mistakes.length && <button className="site-btn" onClick={() => restart(true)}>{t.value.repeatWrong}</button>}
            </div>
            {!!mistakes.length && <h3>{t.value.mistakes}</h3>}
            {questions.map((row, i) => answers[i]?.ok === false && (
              <div className="site-list-row" key={i}>
                <strong>{row.word} · {row.meaning}</strong><span>{t.value.answer} · {answers[i]?.answer}</span>
              </div>
            ))}
          </section>
        ) : (
          <section className="site-panel vocab-session" key={index}>
            <progress aria-label={t.value.training} value={answers.length} max={questions.length} />
            {session.mode === 'mcq' ? (
              <>
                <h2>{question.word}</h2>
                {question.options?.map((option) => (
                  <button key={option} disabled={!!result} className={'site-btn' + (draft === option ? ' primary' : '')}
                    onClick={() => update(gradeWord(session, option))}>{option}</button>
                ))}
              </>
            ) : (
              <form className="vocab-answer" onSubmit={(event) => {
                event.preventDefault();
                update(gradeWord(session, draft));
              }}>
                {session.mode === 'dictation' ? (
                  <button type="button" className="site-btn" onClick={() => play(question.word)}>
                    <Volume2 size={18} />{t.value.play}
                  </button>
                ) : (
                  <>
                    <h2>{question.meaning}</h2>
                    <div className="letter-row">
                      {[...(question.mask ?? '')].map((char, i) => char === '_' ? (
                        <input key={i} lang="en" maxLength={1} disabled={!!result} autoComplete="off" aria-label={t.value.complete + ' ' + (i + 1)}
                          value={draft[i]?.trim() ?? ''}
                          onKeyDown={(event) => {
                            if (event.key === 'Backspace' && !event.currentTarget.value) {
                              adjacent(event.currentTarget, -1);
                            }
                          }}
                          onChange={(event) => {
                            const field = event.currentTarget;
                            const letters = [...(draft || question.mask!.replaceAll('_', ' '))];
                            letters[i] = field.value || ' ';
                            update({ ...session, draft: letters.join('') });
                            if (field.value) adjacent(field, 1);
                          }} />
                      ) : <span key={i}>{char}</span>)}
                    </div>
                  </>
                )}
                {session.mode === 'dictation' && <input lang="en" autoComplete="off" spellCheck={false} disabled={!!result}
                  aria-label={s.value.wordInput} value={draft} onChange={(event) => update({ ...session, draft: event.target.value })} />}
                {!result && <button className="site-btn primary" type="submit" disabled={!draft.trim()}>{s.value.submit}</button>}
              </form>
            )}
            {result && (
              <>
                <p className={'site-alert ' + (result.ok ? 'info' : 'error')} role="status">
                  {result.ok ? s.value.correctLabel : t.value.wrong} · {question.word} · {question.meaning}
                </p>
                <button className="site-btn primary" onClick={() => update({ ...session, index: index + 1, draft: '' })}>
                  {index + 1 === questions.length ? t.value.finished : t.value.next}
                </button>
              </>
            )}
          </section>
        )}
      </section>
    );
  };
});
