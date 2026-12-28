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
import type { SpeakingSessionRecord } from '../../../site/types';
import { answersFor, appendAnswer, currentPrompt, openPrompt, usedTargets } from './SpeakingSession';
import { clockText } from '../../teacher/exams';
type ViewProps = {
  session: SpeakingSessionRecord;
  busy?: boolean;
  onAnswer?: () => void;
  children: Snippet<[boolean]>;
};
const SpeakingConversation = View.component<ViewProps>(function SpeakingConversation(__input) {
  const session = View.prop(__input, 'session');
  const busy = View.prop(__input, 'busy', () => false);
  const onAnswer = View.prop(__input, 'onAnswer');
  const children = View.prop(__input, 'children');
  const examiner = new ExaminerMotion();

  const index = View.computed(() => currentPrompt(session.value));
  const prompt = View.computed(() => session.value.prompts[index.value] ?? '');
  const longTurn = View.computed(
    () =>
      session.value.mode === 'exam' &&
      (session.value.part === 'part2' || (session.value.part === 'full' && /^Part 2\b/i.test(prompt.value))),
  );
  const used = View.computed(() => usedTargets(session.value));
  const hasDraft = View.computed(() => Boolean(session.value.transcriptNotes.trim()));
  const recording = View.state(false);
  const error = View.state('');
  const audio = View.state('');
  const phase = View.state<'prep' | 'speak' | 'ready' | ''>('');
  const remaining = View.state(0);
  const elapsed = View.state(0);
  let messages: HTMLDivElement;
  let timer: ReturnType<typeof setInterval> | undefined;
  let recordTimer: ReturnType<typeof setInterval> | undefined;
  let recorder: MediaRecorder | undefined;
  let disposed = false;
  let captureId = 0;
  const locked = View.computed(() => recording.value || busy.value || hasDraft.value);

  function releaseAudio() {
    if (audio.value) URL.revokeObjectURL(audio.value);
    audio.value = '';
  }

  function stopRecording() {
    clearInterval(recordTimer);
    if (recorder?.state === 'recording') recorder.stop();
    recorder?.stream.getTracks().forEach((track) => track.stop());
    recording.value = false;
  }

  async function record() {
    if (recording.value) {
      stopRecording();
      return;
    }
    error.value = '';
    recording.value = true;
    elapsed.value = 0;
    const id = ++captureId;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (disposed || id !== captureId || !recording.value) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (disposed || id !== captureId || !event.data.size) return;
        releaseAudio();
        audio.value = URL.createObjectURL(event.data);
      };
      recorder.onerror = () => {
        if (id !== captureId) return;
        stopRecording();
        error.value = s.value.micError;
      };
      recorder.start();
      releaseAudio();
      const start = Date.now();
      recordTimer = setInterval(() => {
        elapsed.value = Date.now() - start;
        if (elapsed.value >= 120000) stopRecording();
      }, 250);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (id !== captureId || disposed) return;
      recording.value = false;
      error.value = s.value.micError;
    }
  }

  function countdown(kind: typeof phase.value) {
    clearInterval(timer);
    phase.value = kind;
    if (!kind) return;
    remaining.value = kind === 'prep' ? 60000 : kind === 'speak' ? 120000 : 5000;
    const deadline = Date.now() + remaining.value;
    timer = setInterval(() => {
      remaining.value = Math.max(0, deadline - Date.now());
      if (remaining.value > 0) return;
      clearInterval(timer);
      if (phase.value === 'speak' && recording.value) stopRecording();
    }, 250);
  }

  function changeQuestion(target: number) {
    if (locked.value) return;
    countdown('');
    openPrompt(session.value, target);
  }

  async function send() {
    if (busy.value || recording.value || !hasDraft.value) return;
    countdown('');
    appendAnswer(session.value);
    onAnswer.value?.();
    await tick();
    if (!disposed) messages.scrollTop = messages.scrollHeight;
  }

  onDestroy(() => {
    disposed = true;
    clearInterval(timer);
    stopRecording();
    releaseAudio();
  });
  return () => (
    <div className={View.classes('oral-workspace', 'view-speakingconversation')}>
      <aside className={View.classes('site-panel', 'view-speakingconversation')}>
        {session.value.mode === 'exam' && <ExaminerStage motion={examiner} locale={localeStore.value} />}
        <strong className="view-speakingconversation">{t.value.settings}</strong>
        <div className={View.classes('site-row', 'view-speakingconversation')}>
          <span className={View.classes('site-pill blue', 'view-speakingconversation')}>
            {session.value.mode === 'exam'
              ? session.value.part === 'full'
                ? t.value.full
                : session.value.part.toUpperCase()
              : session.value.mode === 'chat'
                ? s.value.spChat
                : s.value.spScenario}
          </span>
          {View.items(Object.entries(session.value.modifiers)).map(([key, options], __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {
                <span className={View.classes('site-pill', 'view-speakingconversation')}>
                  {key} {options.join(' / ')}
                </span>
              }
            </View.Fragment>
          ))}
        </div>
        <div className={View.classes('site-row', 'view-speakingconversation')}>
          <label className="view-speakingconversation">
            <input
              type="checkbox"
              className="view-speakingconversation"
              checked={session.value.showSubtitles}
              onChange={(__event) => {
                session.value.showSubtitles = __event.currentTarget.checked;
              }}
            />{' '}
            {s.value.showSubtitles}
          </label>
          <label className="view-speakingconversation">
            <input
              type="checkbox"
              className="view-speakingconversation"
              checked={session.value.voiceOnly}
              onChange={(__event) => {
                session.value.voiceOnly = __event.currentTarget.checked;
              }}
            />{' '}
            {s.value.voiceOnly}
          </label>
        </div>
        {session.value.prompts.length > 1 ? (
          <div className={View.classes('site-row', 'view-speakingconversation')}>
            {View.items(session.value.prompts).map((_, i) => (
              <View.Fragment key={View.keyFor(i)}>
                {
                  <button
                    aria-pressed={i === index.value}
                    disabled={locked.value}
                    onClick={() => changeQuestion(i)}
                    className={View.classes('site-btn sm', i === index.value && 'primary', 'view-speakingconversation')}
                  >
                    {i + 1}
                    {answersFor(session.value, i).length ? <Check size={13} /> : null}
                  </button>
                }
              </View.Fragment>
            ))}
          </div>
        ) : null}
        {session.value.targetWords?.length ? (
          <>
            <div className={View.classes('site-note', 'view-speakingconversation')}>
              {t.value.target}
              {' · '}
              {t.value.used} {used.value.length}
              {'/'}
              {session.value.targetWords.length}
            </div>
            <div className={View.classes('site-row', 'view-speakingconversation')}>
              {View.items(session.value.targetWords).map((word, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {
                    <button
                      disabled={busy.value}
                      title={t.value.insert}
                      onClick={() =>
                        (session.value.transcriptNotes += (session.value.transcriptNotes ? ' ' : '') + word)
                      }
                      className={View.classes(
                        'site-pill',
                        used.value.includes(word) && 'blue',
                        'view-speakingconversation',
                      )}
                    >
                      {used.value.includes(word) ? <>{'✓ '}</> : null}
                      {word}
                    </button>
                  }
                </View.Fragment>
              ))}
            </div>
          </>
        ) : null}
      </aside>
      <div className={View.classes('oral-main', 'view-speakingconversation')}>
        <div className={View.classes('prompt', 'view-speakingconversation')}>
          <div className={View.classes('site-row', 'view-speakingconversation')}>
            <strong className="view-speakingconversation">
              {t.value.question} {index.value + 1}
              {'/'}
              {session.value.prompts.length}
            </strong>
            {!recording.value ? (
              <View.Fragment key={View.keyFor(prompt.value)}>
                <ExamSpeech
                  transcript={prompt.value}
                  compact
                  motion={session.value.mode === 'exam' ? examiner : undefined}
                />
              </View.Fragment>
            ) : null}
            {session.value.prompts.length > 1 ? (
              <>
                <button
                  aria-label={t.value.previous}
                  disabled={locked.value || index.value === 0}
                  onClick={() => changeQuestion(index.value - 1)}
                  className={View.classes('site-btn sm', 'view-speakingconversation')}
                >
                  <ArrowLeft size={14} />
                </button>
                <button
                  aria-label={t.value.next}
                  disabled={locked.value || index.value === session.value.prompts.length - 1}
                  onClick={() => changeQuestion(index.value + 1)}
                  className={View.classes('site-btn sm', 'view-speakingconversation')}
                >
                  <ArrowRight size={14} />
                </button>
              </>
            ) : null}
          </div>
          <p className="view-speakingconversation">
            {session.value.showSubtitles || longTurn.value ? prompt.value : s.value.subtitlesHidden}
          </p>
        </div>
        <div className={View.classes('site-row', 'view-speakingconversation')}>
          {longTurn.value ? (
            <>
              <button
                onClick={() => countdown('prep')}
                className={View.classes(
                  'site-btn sm',
                  phase.value === 'prep' && 'primary',
                  'view-speakingconversation',
                )}
              >
                {s.value.prepTimer}
              </button>
              <button
                onClick={() => countdown('speak')}
                className={View.classes(
                  'site-btn sm',
                  phase.value === 'speak' && 'primary',
                  'view-speakingconversation',
                )}
              >
                {s.value.speakTimer}
              </button>
            </>
          ) : (
            <button
              onClick={() => countdown('ready')}
              className={View.classes('site-btn sm', 'view-speakingconversation')}
            >
              {t.value.ready}
              {' · 5s'}
            </button>
          )}
          {phase.value ? (
            <>
              <strong className={View.classes('clock', 'view-speakingconversation')}>
                {remaining.value ? clockText(remaining.value) : t.value.timeUp}
              </strong>
              <button
                onClick={() => countdown('')}
                className={View.classes('site-btn sm', 'view-speakingconversation')}
              >
                {s.value.cancel}
              </button>
            </>
          ) : null}
        </div>
        <div
          className={View.classes('turns', 'view-speakingconversation')}
          ref={View.refFor(__input, 'messages', (__node) => {
            messages = __node;
          })}
        >
          {View.items(session.value.turns).map((turn, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {
                <>
                  {turn.role === 'candidate' || turn.promptIndex !== undefined ? (
                    <div
                      className={View.classes('turn', turn.role === 'candidate' && 'cand', 'view-speakingconversation')}
                    >
                      <small className={View.classes('site-note', 'view-speakingconversation')}>
                        {turn.role === 'candidate' ? t.value.candidate : t.value.examiner}{' '}
                        {turn.promptIndex !== undefined ? (
                          <>
                            {' · '}
                            {turn.promptIndex + 1}
                          </>
                        ) : null}
                      </small>
                      <p className="view-speakingconversation">
                        {session.value.showSubtitles || turn.role === 'candidate' ? turn.text : s.value.subtitlesHidden}
                      </p>
                    </div>
                  ) : null}
                </>
              }
            </View.Fragment>
          ))}
        </div>
        <footer className="view-speakingconversation">
          {error.value ? (
            <p role="alert" className={View.classes('site-alert error', 'view-speakingconversation')}>
              {error.value}
            </p>
          ) : null}
          <div className={View.classes('site-row', 'view-speakingconversation')}>
            <button
              disabled={busy.value}
              onClick={record}
              className={View.classes('site-btn sm', recording.value && 'primary', 'view-speakingconversation')}
            >
              {recording.value ? (
                <>
                  <Square size={14} />
                  {s.value.stopRecording} {clockText(elapsed.value)}
                </>
              ) : (
                <>
                  <Mic size={14} />
                  {s.value.startRecording}
                </>
              )}
            </button>
            {audio.value ? <audio controls={true} src={audio.value} className="view-speakingconversation" /> : null}
          </div>
          <p className={View.classes('site-note', 'view-speakingconversation')}>
            {s.value.recordingHint} {session.value.voiceOnly ? t.value.voiceHint : s.value.draftKeptHint}
          </p>
          {!session.value.voiceOnly || audio.value || error.value || hasDraft.value ? (
            <div className={View.classes('site-row', 'view-speakingconversation')}>
              <textarea
                rows={2}
                maxLength={4000}
                disabled={busy.value || recording.value}
                placeholder={session.value.voiceOnly ? t.value.note : s.value.speakingPlaceholder}
                aria-label={t.value.answer}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                className="view-speakingconversation"
                value={session.value.transcriptNotes ?? ''}
                onInput={(__event) => {
                  session.value.transcriptNotes = View.inputValue(__event.currentTarget, session.value.transcriptNotes);
                }}
              />
              <button
                disabled={busy.value || recording.value || !hasDraft.value}
                onClick={send}
                className={View.classes('site-btn sm primary', 'view-speakingconversation')}
              >
                <Send size={14} />
                {s.value.appendTurn}
              </button>
            </div>
          ) : null}
          {hasDraft.value ? (
            <p className={View.classes('site-note', 'view-speakingconversation')}>{t.value.pending}</p>
          ) : null}
          <div className={View.classes('site-row', 'view-speakingconversation')}>{children.value(locked.value)}</div>
        </footer>
      </div>
    </div>
  );
});
export default SpeakingConversation;
