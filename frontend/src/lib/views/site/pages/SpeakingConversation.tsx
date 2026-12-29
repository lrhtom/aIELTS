import { authStore } from '../../../auth';
import { apiClient } from '../../../api';
import { transcribeClip } from './SpeakingAudio';
import SpeakingEffects from './SpeakingEffects';
import { SaveRecording } from '../../../examiner/recordings';
import * as View from '../../../react/view';
import './SpeakingConversation.css';
import { onDestroy, tick, type Snippet } from '../../../react/view';
import { ArrowLeft, ArrowRight, Check, Mic, Send, Square } from 'lucide-react';
import ExamSpeech from '../../../components/site/ExamSpeech';
import ExaminerStage from '../../../examiner/ExaminerStage';
import { ExaminerMotion } from '../../../examiner/ExaminerMotion';
import { localeStore } from '../../../i18n';
import { siteText as s } from '../../../i18n/site';
import { examText as t } from '../../../i18n/SpeakingMock';
import { speakingPractice as p } from '../../../i18n/SpeakingPractice';
import { loadTopics } from '../../../site/catalog';
import { generateInterview, createOralRun } from '../../../site/speakingWorkflow';
import { oralOptions, optionLabel } from '../../../i18n/SpeakingOptions';
import { type PartSession, partAt, answersFor, appendAnswer, currentPrompt, openPrompt, usedTargets } from './SpeakingSession';
import { captureAnswer } from './SpeakingCapture';
import { recognitionConstructor } from './SpeakingRecognition';
import { scoreRecording, type SpeakingTurn } from './SpeakingScores';
import { TurnPronunciation } from './SpeakingScoresView';
import SpeakingFeedback from './SpeakingFeedback';
import { clockText } from '../../teacher/exams';

type ViewProps = {
  session: PartSession;
  follow?: (index: number) => void;
  busy?: boolean;
  onAnswer?: () => void;
  children: Snippet<[boolean]>;
};
type Recording = { blob: Blob; url: string; durationMs: number };

const SpeakingConversation = View.component<ViewProps>(function SpeakingConversation(input) {
  const session = View.prop(input, 'session');
  const busy = View.prop(input, 'busy', () => false);
  const onAnswer = View.prop(input, 'onAnswer');
  const follow = View.prop(input, 'follow');
  let continuation: AbortController | undefined;
  const children = View.prop(input, 'children');
  const examiner = new ExaminerMotion();
  const canRecognize = Boolean(recognitionConstructor());
  const index = View.computed(() => currentPrompt(session.value));
  const prompt = View.computed(() => session.value.prompts[index.value] ?? '');
  const longTurn = View.computed(() => session.value.mode === 'exam' &&
    ((session.value.part === 'part2' && index.value === 0) || /^Part 2\b/i.test(prompt.value)));
  const used = View.computed(() => usedTargets(session.value));
  const hasDraft = View.computed(() => Boolean(session.value.transcriptNotes.trim()));
  const status = View.state<'idle' | 'loading' | 'listening' | 'processing'>('idle');
  const active = View.computed(() => status.value !== 'idle');
  const error = View.state('');
  const warning = View.state('');
  const live = View.state('');
  const clip = View.state<Recording>();
  const clips = new Map<SpeakingTurn, Recording>();
  const phase = View.state<'prep' | 'speak' | 'ready' | ''>('');
  const remaining = View.state(0);
  const elapsed = View.state(0);
  const level = View.state(0);
  const timerVisible = View.state(true);
  const dictation = View.state(false);
  const localGrade = View.state(false);
  const adding = View.state(false);
  let upload: AbortController | undefined;
  let startedAt=0;
  let durationMs=0;
  const uploading = View.state(false);
  const locked = View.computed(() => active.value || busy.value || adding.value || uploading.value || hasDraft.value || !!clip.value);
  let messages: HTMLDivElement | null = null;
  let timer: ReturnType<typeof setInterval> | undefined;
  let capture: ReturnType<typeof captureAnswer> | undefined;

  function clearClip() {
    if (clip.value) URL.revokeObjectURL(clip.value.url);
    clip.value = undefined;
    warning.value = '';
    live.value = '';
  }

  function scrollToEnd() {
    void tick().then(() => {
      if (messages) messages.scrollTop = messages.scrollHeight;
    });
  }

  async function transcribe() {
    const item=clip.value;
    const account=authStore.value.user?.id;
    if(!item || active.value || adding.value || busy.value || uploading.value) return;
    if(!account){error.value=p.value.uploadError;return}
    upload=new AbortController();
    const signal=AbortSignal.any([upload.signal,AbortSignal.timeout(60000)]);
    uploading.value=true;
    error.value='';
    try {
      const text=await transcribeClip(item.blob,apiClient.getCsrfToken(),signal,()=>window.confirm(p.value.uploadConsent));
      signal.throwIfAborted();
      if(text && item===clip.value && account===authStore.value.user?.id){
        session.value.transcriptNotes=text;
        warning.value=p.value.correct;
      }
    } catch {
      if(!upload.signal.aborted) error.value=p.value.uploadError;
    } finally { uploading.value=false; }
  }

  function record() {
    if(uploading.value) return;
    if (active.value) { capture?.stop(); return; }
    if (busy.value || adding.value) return;
    if ((clip.value || hasDraft.value) && !window.confirm(p.value.retryAudio)) return;
    error.value = '';
    warning.value = '';
    if (phase.value === 'ready') countdown('');
    status.value = 'loading';
    elapsed.value = 0;
    level.value = 0;
    capture = captureAnswer({
      language: dictation.value ? session.value.speechLanguage ?? 'en-GB' : undefined,
      ready() {
        clearClip();
        session.value.transcriptNotes = '';
        startedAt=Date.now();
        status.value = 'listening';
        if (longTurn.value && phase.value === 'prep') countdown('speak');
      },
      progress(ms, volume) { elapsed.value = ms; level.value = volume; },
      transcript(text) { live.value = text; scrollToEnd(); },
      recognitionError() { warning.value = p.value.partial; },
      processing() { durationMs=Date.now()-startedAt; status.value = 'processing'; },
      complete(blob, text) {
        const cancelled = status.value === 'loading';
        status.value = 'idle';
        if (cancelled) return;
        session.value.transcriptNotes = text;
        live.value = '';
        if (dictation.value && !text) warning.value = p.value.partial;
        if (blob) clip.value = { blob, durationMs, url: URL.createObjectURL(blob) };
        else error.value = s.value.micError;
        scrollToEnd();
      },
      failed() {
        status.value = 'idle';
        if (live.value) session.value.transcriptNotes = live.value;
        live.value = '';
        error.value = s.value.micError;
      },
    });
  }

  const fullMock = View.computed(() => !!onAnswer.value && session.value.mode === 'exam' && session.value.part === 'full');
  function afterPrompt() {
    if (fullMock.value && !longTurn.value && !locked.value && !answersFor(session.value, index.value).length) {
      countdown('ready');
    }
  }

  function countdown(kind: typeof phase.value) {
    clearInterval(timer);
    phase.value = kind;
    if (!kind) return;
    const duration = kind === 'prep' ? 60000 : kind === 'speak' ? 120000 : 5000;
    remaining.value = duration;
    const question = index.value;
    const deadline = Date.now() + duration;
    timer = setInterval(() => {
      remaining.value = Math.max(0, deadline - Date.now());
      if (remaining.value) return;
      clearInterval(timer);
      if (phase.value === 'ready' && fullMock.value && !locked.value && question === index.value &&
          !answersFor(session.value, question).length) {
        // Missing answers are represented by the absence of a candidate turn.
        // Never create a fake transcript or count it as an answer.
        if (question + 1 < session.value.prompts.length) changeQuestion(question + 1);
        warning.value = t.value.skipped;
        onAnswer.value?.();
      }
      if (phase.value === 'speak' && active.value) capture?.stop();
      if (phase.value === 'prep') countdown('speak');
    }, 250);
  }

  // Begin preparation on first arrival at each unanswered long turn. The
  // recorder itself still requires an explicit user gesture.
  const prepared = new Set<number>();
  View.watch(() => {
    if (longTurn.value && !prepared.has(index.value) && !answersFor(session.value,index.value).length) {
      prepared.add(index.value);
      countdown('prep');
    }
  });

  function changeQuestion(target: number) {
    if (locked.value) return;
    countdown('');
    openPrompt(session.value, target);
    scrollToEnd();
  }

  function send() {
    if (uploading.value || busy.value || active.value || !hasDraft.value || adding.value) return;
    countdown('');
    const turn = appendAnswer(session.value,clip.value?.durationMs);
    if (!turn) return;
    const recorded = clip.value;
    if (recorded) {
      clips.set(turn, recorded);
      clip.value = undefined;
      if (localGrade.value) void scoreRecording(turn, recorded.blob);
    }
    warning.value = error.value = '';
    onAnswer.value?.();
    const answered = turn.promptIndex;
    if (session.value.automatic && answered !== undefined && !onAnswer.value &&
      (session.value.mode !== 'exam' || (partAt(session.value, answered) === 'part1' &&
       partAt(session.value, answered + 1) === 'part1' && currentPrompt(session.value) === answered + 1))) {
      follow.value?.(answered);
    }
    scrollToEnd();
  }

  async function continuePart3() {
    if (locked.value || session.value.continuedPart3) return;
    const current = session.value;
    adding.value = true;
    try {
      error.value = '';
      continuation = new AbortController();
      const signal = AbortSignal.any([continuation.signal, AbortSignal.timeout(180000)]);
      let questions: string[];
      if (current.cueTopic || current.source === 'workflow') {
        const owner = authStore.value.user?.id;
        if (!owner) { error.value = oralOptions.value.login; return; }
        const topic = current.cueTopic ?? current.prompts[0]!.split('\n')[0]!.trim();
        const settings = { part: 'part3' as const, part2Topic: topic, topic, targetWords: current.targetWords ?? [] };
        const run = createOralRun(owner, settings);
        run.id = current.id + '-continue';
        const next = await generateInterview(settings, run, signal, () => {}, () => {});
        questions = next.prompts;
      } else {
        const topics = await loadTopics();
        const cue = current.prompts[0]?.split('\n')[0]?.trim();
        const part2 = topics.find((topic) => topic.part === 2 && topic.cue.trim() === cue);
        const related = topics.find((topic) => topic.part === 3 && topic.title === part2?.title);
        questions = related?.questions.slice(0, 6) ?? [];
      }
      signal.throwIfAborted();
      if (!questions.length || current !== session.value) { error.value = p.value.part3Failed; return; }
      const first = current.prompts.length;
      current.prompts.push(...questions.map((text) => 'Part 3 · ' + text));
      current.continuedPart3 = true;
      delete current.submittedAt;
      current.feedback='';
      openPrompt(current, first);
      scrollToEnd();
    } catch { if (!continuation?.signal.aborted) error.value = p.value.part3Failed; }
    finally { adding.value = false; }
  }

  onDestroy(() => {
    clearInterval(timer);
    upload?.abort();
    continuation?.abort();
    capture?.abort();
    clearClip();
    for (const item of clips.values()) URL.revokeObjectURL(item.url);
    clips.clear();
  });

  function playback(item: Recording) {
    return <div className="site-row speech-playback">
      <audio controls preload="metadata" src={item.url} />
      <SaveRecording key={item.url} data={item.blob} session={session.value.id} />
    </div>;
  }

  return () => {
    const current = session.value;
    const mock = Boolean(onAnswer.value);
    const transcript = current.transcriptNotes;
    const words = current.targetWords ?? [];
    const phaseLabel = phase.value === 'prep' ? s.value.prepTimer : phase.value === 'speak' ? s.value.speakTimer : t.value.ready;
    const canContinue = !mock && current.mode === 'exam' && current.part === 'part2' && !current.continuedPart3 && answersFor(current, 0).length > 0;
    return (
      <div className="oral-workspace speaking-room">
        <aside className="site-panel">
          {current.mode === 'exam' && <ExaminerStage motion={examiner} locale={localeStore.value} />}
          <div className="site-row">
            <strong>{t.value.settings}</strong>
            <span className="site-pill blue">{current.mode === 'exam' ? current.part === 'full' ? t.value.full : current.part.toUpperCase() : current.mode === 'chat' ? s.value.spChat : s.value.spScenario}</span>
            {Object.entries(current.modifiers).map(([key, options]) => <span key={key} className="site-pill">{optionLabel(key)} {options.map(optionLabel).join(' / ')}</span>)}
          </div>
          <div className="site-row">
            <label><input type="checkbox" checked={current.showSubtitles} onChange={(e) => current.showSubtitles = e.currentTarget.checked} /> {s.value.showSubtitles}</label>
            <label><input type="checkbox" checked={current.voiceOnly} onChange={(e) => current.voiceOnly = e.currentTarget.checked} /> {s.value.voiceOnly}</label>
            <label><input type="checkbox" checked={timerVisible.value} onChange={(e) => timerVisible.value = e.currentTarget.checked} /> {p.value.showTimer}</label>
          </div>
          <div className="speech-options">
            <label><input type="checkbox" checked={dictation.value} disabled={active.value || !canRecognize}
              onChange={(event) => dictation.value = event.currentTarget.checked} /> {p.value.speech}</label>
            <p className="site-note">{canRecognize ? p.value.speechNotice : p.value.unsupported}</p>
            {dictation.value && <select aria-label={p.value.speech} disabled={active.value} value={current.speechLanguage ?? 'en-GB'}
              onChange={(event) => current.speechLanguage = event.currentTarget.value === 'en-US' ? 'en-US' : 'en-GB'}>
              <option value="en-GB">{p.value.british}</option>
              <option value="en-US">{p.value.american}</option>
            </select>}
            <label><input type="checkbox" checked={localGrade.value} onChange={(event) => localGrade.value = event.currentTarget.checked} /> {p.value.grade}</label>
            <p className="site-note">{p.value.gradeNotice}</p>
          </div>
          {current.prompts.length > 1 && <div className="site-row">
            {current.prompts.map((_, i) => (
              <button key={i} className={'site-btn sm' + (index.value === i ? ' primary' : '')}
                aria-pressed={index.value === i} disabled={locked.value} onClick={() => changeQuestion(i)}>
                {i + 1}{answersFor(current, i).length > 0 && <Check size={13} />}
              </button>
            ))}
          </div>}
          <strong>{p.value.words} · {used.value.length}/{words.length}</strong>
          <div className="site-row">
            {words.map((word) => (
              <button className={'site-pill' + (used.value.includes(word) ? ' blue' : '')}
                disabled={busy.value || active.value || uploading.value} key={word} title={t.value.insert}
                onClick={() => current.transcriptNotes += (transcript ? ' ' : '') + word}>
                {used.value.includes(word) && <Check size={12} />}{word}
              </button>
            ))}
            {!words.length && <span className="site-note">{p.value.none}</span>}
          </div>
        </aside>
        <div className="oral-main">
          <div className="site-row speech-top">
            <strong>{t.value.question} {index.value + 1}/{current.prompts.length}</strong>
            {!active.value && !busy.value && <ExamSpeech key={index.value + prompt.value} transcript={prompt.value} compact
              onStart={() => { if (phase.value === 'ready') countdown(''); }}
              onFinished={afterPrompt} motion={current.mode === 'exam' ? examiner : undefined} />}
            {current.mode==='scenario' && <SpeakingEffects recording={active.value} text={prompt.value} modifiers={current.modifiers}/>}
            {current.prompts.length > 1 && <>
              <button className="site-btn sm" aria-label={t.value.previous} disabled={locked.value || index.value === 0} onClick={() => changeQuestion(index.value - 1)}><ArrowLeft size={14} /></button>
              <button className="site-btn sm" aria-label={t.value.next} disabled={locked.value || index.value === current.prompts.length - 1} onClick={() => changeQuestion(index.value + 1)}><ArrowRight size={14} /></button>
            </>}
          </div>
          <div className="turns" ref={(node) => { messages = node; }}>
            {current.turns.map((turn, i) => {
              const candidate = turn.role === 'candidate';
              const saved = clips.get(turn);
              const show = current.showSubtitles || candidate || (longTurn.value && turn.promptIndex === index.value);
              return (
                <div key={i} className={'turn' + (candidate ? ' cand' : '')}>
                  <small className="site-note">{candidate ? t.value.candidate : t.value.examiner} · {(turn.promptIndex ?? i) + 1}</small>
                  {show ? <p>{turn.text}</p> : <details><summary>{p.value.expand}</summary><p>{turn.text}</p></details>}
                  {saved && playback(saved)}
                  {candidate && !mock && <>
                    <TurnPronunciation turn={turn} />
                    {turn.feedback && <details><summary>{p.value.score}</summary><SpeakingFeedback feedback={turn.feedback} /></details>}
                  </>}
                </div>
              );
            })}
            {live.value && <div className="turn cand speech-live"><p>{live.value}</p></div>}
            {(busy.value || adding.value) && <div className="turn" role="status">{s.value.loading}</div>}
          </div>
          <footer>
            {(error.value || warning.value) && <p className="site-alert" role="status">{error.value || warning.value}</p>}
            <div className="site-row speech-status">
              <span className="site-pill blue" role="status">{status.value === 'idle' ? p.value.ready : p.value[status.value]}</span>
              {status.value === 'listening' && <>
                {timerVisible.value && <strong>{clockText(elapsed.value)}</strong>}
                <meter min="0" max="1" value={level.value} aria-label={p.value.listening} />
              </>}
              {phase.value && <strong>{phaseLabel} · {remaining.value ? clockText(remaining.value) : t.value.timeUp}</strong>}
              {longTurn.value ? <>
                <button className="site-btn sm" disabled={active.value} onClick={() => countdown('prep')}>{s.value.prepTimer}</button>
                <button className="site-btn sm" onClick={() => countdown('speak')}>{phase.value === 'prep' ? p.value.skip : s.value.speakTimer}</button>
              </> : <button className="site-btn sm" onClick={() => countdown('ready')}>{t.value.ready} · 5s</button>}
              {phase.value && <button className="site-btn sm" onClick={() => countdown('')}>{s.value.cancel}</button>}
            </div>
            <div className="site-row">
              <button className={'site-btn speech-mic' + (active.value ? ' recording' : '')}
                disabled={uploading.value || busy.value || adding.value || status.value === 'processing'} onClick={record}>
                {active.value ? <><Square size={16} />{s.value.stopRecording}</> : <><Mic size={16} />{s.value.startRecording}</>}
              </button>
              {clip.value && <>
                {playback(clip.value)}
                <button className="site-btn sm" disabled={active.value || busy.value || uploading.value} onClick={transcribe}>{uploading.value?p.value.uploading:p.value.upload}</button>
                {uploading.value && <button className="site-btn sm" onClick={()=>upload?.abort()}>{s.value.cancel}</button>}
                <button className="site-btn sm" disabled={active.value || uploading.value} onClick={() => {
                  if (!window.confirm(p.value.abandon)) return;
                  clearClip();
                  current.transcriptNotes = '';
                }}>{p.value.discard}</button>
              </>}
            </div>
            {clip.value && <p className="site-note">{dictation.value ? p.value.correct : p.value.draft}</p>}
            {(!current.voiceOnly || clip.value || error.value || hasDraft.value) && <div className="site-row">
              <textarea rows={2} maxLength={4000} disabled={uploading.value || active.value || busy.value || adding.value}
                placeholder={current.voiceOnly ? t.value.note : s.value.speakingPlaceholder} aria-label={t.value.answer}
                value={transcript} onChange={(event) => current.transcriptNotes = event.currentTarget.value}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }} />
              <button className="site-btn primary sm" disabled={uploading.value || active.value || busy.value || adding.value || !hasDraft.value} onClick={send}>
                <Send size={14} />{s.value.appendTurn}
              </button>
            </div>}
            <div className="site-row">
              {canContinue && <button className="site-btn primary sm" disabled={locked.value} onClick={continuePart3}>{p.value.part3}</button>}
              {adding.value && <button className="site-btn sm" onClick={() => continuation?.abort()}>{s.value.cancel}</button>}
              {children.value(locked.value)}
            </div>
          </footer>
        </div>
      </div>
    );
  };
});
export default SpeakingConversation;
