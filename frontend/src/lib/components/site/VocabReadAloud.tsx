import { useEffect, useRef, useState } from 'react';
import { useSignals } from '@preact/signals-react/runtime';
import { wordPracticeText } from '../../i18n/wordPractice';
import { vocabSessionText } from '../../i18n/vocabSessions';
import { siteText } from '../../i18n/site';
import type { Rating } from '../../site/fsrs';
import type { PlanWord } from '../../site/types';
import { recognitionConstructor, transcriptOf } from '../../views/site/pages/SpeakingRecognition';

type Props = {
  word: PlanWord;
  intervals: Record<Rating, string>;
  reviewOnly: boolean;
  rate: (rating: Rating) => void;
};
type Stage = 'word' | 'meaning' | 'done' | 'manual';
type Engine = InstanceType<NonNullable<ReturnType<typeof recognitionConstructor>>>;

function english(text: string) {
  return text.toLowerCase().replace(/[’']/g, '').match(/[a-z0-9]+/g) ?? [];
}

export function matchesWord(text: string, target: string) {
  const spoken = english(text);
  const words = english(target);
  if (!spoken.length || !words.length) return false;
  if (words.length === 1) return spoken.some((token) => similarToken(token, words[0]!));
  let at = 0;
  for (const token of spoken) {
    if (token === words[at]) at++;
    if (at === words.length) return true;
  }
  return false;
}

// Allow common dictation errors within a single word. Keep complete token
// boundaries so "concatenate" never passes for "cat".
function similarToken(token: string, word: string) {
  if (word === token) return true;
  const tolerance = Math.max(1, Math.floor(word.length * 0.2));
  if (Math.abs(token.length - word.length) > tolerance || word.length > 128) return false;
  const row = Array.from({ length: word.length + 1 }, (_, index) => index);
  for (let i = 1; i <= token.length; i++) {
    let diagonal = row[0]!;
    row[0] = i;
    for (let j = 1; j <= word.length; j++) {
      const before = row[j]!;
      const substitution = diagonal + Number(token[i - 1] !== word[j - 1]);
      row[j] = Math.min(substitution, before + 1, row[j - 1]! + 1);
      diagonal = before;
    }
  }
  return row[word.length]! <= tolerance;
}

export function matchesMeaning(text: string, target: string) {
  const spoken = text.replace(/[^\p{Script=Han}]/gu, '');
  const chinese = /\p{Script=Han}/u.test(target);
  return target.split(/[;,；，、/\n]/).some((part) => {
    if (!chinese) return matchesWord(text, part.replace(/^\s*[a-z]+\.\s+/i, ''));
    const gloss = part.replace(/[^\p{Script=Han}]/gu, '');
    if (!gloss) return false;
    if (spoken.includes(gloss)) return true;
    // The gloss may contain several synonymous characters or a homophone.
    const chars = Array.from(gloss);
    return chars.length >= 2 && chars.filter((ch) => spoken.includes(ch)).length >= chars.length / 2;
  });
}

// Each card has a fresh instance. Only an explicit start enables its microphone.
export default function VocabReadAloud({ word, intervals, reviewOnly, rate }: Props) {
  useSignals();
  const t = wordPracticeText.value;
  const site = siteText.value;
  const Constructor = recognitionConstructor();
  const hasMeaning = !!word.meaning.trim();
  const chinese = /\p{Script=Han}/u.test(word.meaning);
  const [stage, setStage] = useState<Stage>('word');
  const [listening, setListening] = useState(false);
  const [heard, setHeard] = useState('');
  const [error, setError] = useState<'failure' | 'noMatch'>();
  const engine = useRef<Engine | null>(null);
  const pronunciation = useRef<SpeechSynthesisUtterance | null>(null);
  const ready = stage === 'done' || stage === 'manual';

  function silence() {
    if (!pronunciation.current) return;
    pronunciation.current = null;
    window.speechSynthesis?.cancel();
  }

  function release() {
    const active = engine.current;
    if (!active) return;
    engine.current = null;
    active.onend = active.onerror = active.onresult = null;
    try { active.abort(); } catch { /* Already closed by the browser. */ }
  }

  function pronounce() {
    if (!window.speechSynthesis || !window.SpeechSynthesisUtterance) return;
    silence();
    const voice = new SpeechSynthesisUtterance(word.word);
    voice.lang = 'en-GB';
    voice.onend = voice.onerror = () => {
      if (pronunciation.current === voice) pronunciation.current = null;
    };
    pronunciation.current = voice;
    window.speechSynthesis.speak(voice);
  }

  useEffect(() => {
    pronounce();
    function pause() {
      if (document.hidden) {
        release();
        silence();
        setListening(false);
      }
    }
    document.addEventListener('visibilitychange', pause);
    return () => {
      document.removeEventListener('visibilitychange', pause);
      release();
      silence();
    };
  }, [word.word]);

  function listen(step: 'word' | 'meaning') {
    if (!Constructor) return;
    silence();
    release();
    setStage(step);
    setHeard('');
    setError(undefined);
    try {
      const current = new Constructor();
      engine.current = current;
      current.lang = step === 'meaning' && chinese ? 'zh-CN' : 'en-US';
      current.continuous = false;
      current.interimResults = true;
      let matched = false;
      current.onresult = ({ results }) => {
        if (engine.current !== current) return;
        setHeard(transcriptOf(results));
        const final = Array.from(results).filter((item) => item.isFinal).map((item) => item[0]?.transcript).join(' ');
        matched = step === 'word' ? matchesWord(final, word.word) : matchesMeaning(final, word.meaning);
      };
      current.onerror = () => {
        if (engine.current !== current) return;
        release();
        setListening(false);
        setError('failure');
      };
      current.onend = () => {
        if (engine.current !== current) return;
        engine.current = null;
        setListening(false);
        if (!matched) setError('noMatch');
        else if (step === 'word' && hasMeaning) listen('meaning');
        else setStage('done');
      };
      setListening(true);
      current.start();
    } catch {
      release();
      setListening(false);
      setError('failure');
    }
  }

  function stop() {
    release();
    setListening(false);
    setError(undefined);
  }

  return (
    <section className="study-card view-vocabsystempage" aria-label={site.modeReadAloud}>
      <div className="site-row">
        <strong style={{fontSize: '1.6rem'}}>{word.word}</strong>
        {word.phonetic && <span className="site-note">{word.phonetic}</span>}
        <button type="button" className="site-btn sm" onClick={pronounce} disabled={listening}>{t.listen}</button>
      </div>
      {hasMeaning && <strong>{word.meaning}</strong>}
      <div className="site-row">
        <span className={'site-pill' + (stage === 'word' ? ' blue' : '')}>
          {stage === 'meaning' || stage === 'done' ? '✓' : '1'} {t.sayWord}
        </span>
        {hasMeaning && <span className={'site-pill' + (stage === 'meaning' ? ' blue' : '')}>
          {stage === 'done' ? '✓' : '2'} {chinese ? t.sayMeaning : t.sayEnglish}
        </span>}
      </div>
      <span className="site-note" role="status">
        {error ? t[error] : listening ? t.listening : stage === 'done' ? t.passed : !Constructor ? t.unavailable : t.notice}
        {heard && <span> · {heard}</span>}
      </span>
      <div className="site-row">
        {Constructor && (listening
          ? <button type="button" className="site-btn sm" onClick={stop}>{t.stop}</button>
          : <button type="button" className="site-btn sm" onClick={() => listen(stage === 'meaning' ? 'meaning' : 'word')}>
              {error || ready ? t.retry : t.start}
            </button>)}
        {!ready && <button type="button" className="site-btn sm" onClick={() => {
          stop(); silence(); setStage('manual');
        }}>{t.manual}</button>}
      </div>
      {ready && word.example && <p className="site-note">{word.example}</p>}
      <div className="site-row">
        {reviewOnly ? <button type="button" className="site-btn primary" disabled={!ready}
          onClick={() => rate(3)}>{vocabSessionText.value.next}</button>
          : ([1, 2, 3, 4] as const).map((rating) => (
            <button key={rating} type="button" className="site-btn sm" disabled={!ready} onClick={() => rate(rating)}>
              {[site.rateAgain, site.rateHard, site.rateGood, site.rateEasy][rating - 1]} ({intervals[rating]})
            </button>
          ))}
      </div>
    </section>
  );
}
