import { useState } from 'react';
import { useSignals } from '@preact/signals-react/runtime';
import { wordPracticeText } from '../../i18n/wordPractice';
import { vocabSessionText } from '../../i18n/vocabSessions';
import { countCopies, type CopyAnswer } from '../../site/planPractice';
import type { PlanWord } from '../../site/types';

type Props = {
  word: PlanWord;
  remaining: number;
  defaultDays: number;
  reviewOnly: boolean;
  submit: (copy: CopyAnswer) => void;
};

export default function VocabCopy({ word, remaining, defaultDays, reviewOnly, submit }: Props) {
  useSignals();
  const t = wordPracticeText.value;
  const [input, setInput] = useState('');
  const [hidden, setHidden] = useState(false);
  const [interval, setIntervalText] = useState(String(defaultDays));
  const days = Number(interval);
  const progress = countCopies(input, word.word);
  const validDays = interval !== '' && Number.isInteger(days) && days >= 0 && days <= 365;
  const complete = progress >= remaining && validDays;

  return (
    <form className="study-card view-vocabsystempage" onSubmit={(event) => {
      event.preventDefault();
      if (complete) submit({ input, days });
    }}>
      <strong>{word.meaning}</strong>
      <div className="site-row">
        {!hidden && <span className="site-pill">{word.word}</span>}
        <button type="button" className="site-btn sm" onClick={() => setHidden(!hidden)}>
          {hidden ? t.reveal : t.hide}
        </button>
      </div>
      <label style={{ width: 'min(100%, 34rem)' }}>
        {t.copy}
        <textarea className="inline-inp view-vocabsystempage" rows={4} value={input} autoCapitalize="none"
          autoComplete="off" spellCheck={false} style={{ width: '100%', marginTop: 8 }}
          onInput={(event) => setInput(event.currentTarget.value)} />
      </label>
      <output>{Math.min(progress, remaining)} / {remaining}</output>
      {!reviewOnly && <label className="site-row">
        {t.days}
        <input className="inline-inp view-vocabsystempage" type="number" min={0} max={365} step={1} required
          value={interval} onChange={(event) => setIntervalText(event.currentTarget.value)} />
      </label>}
      <button className="site-btn primary" type="submit" disabled={!complete}>{vocabSessionText.value.next}</button>
    </form>
  );
}
