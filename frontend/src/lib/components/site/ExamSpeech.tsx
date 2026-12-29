import * as View from '../../react/view';
import './ExamSpeech.css';
import { onDestroy, onMount } from '../../react/view';
import type { ExaminerMotion } from '../../examiner/ExaminerMotion';
import { examinerText } from '../../examiner/labels';
import { localeStore } from '../../i18n';
import AudioLines from 'lucide-react/icons/audio-lines';
import RotateCcw from 'lucide-react/icons/rotate-ccw';
import SkipBack from 'lucide-react/icons/skip-back';
import SkipForward from 'lucide-react/icons/skip-forward';
import Square from 'lucide-react/icons/square';
import { siteText as s } from '../../i18n/site';
import { examText as e } from '../../i18n/exam';
import { speechText as a } from '../../i18n/speechAudio';
import { voices, type SpeechVoice } from '../../site/speechAudio';
import SpeechAudio from './SpeechAudio';
type ViewProps = { transcript: string; compact?: boolean; motion?: ExaminerMotion; onFinished?: () => void; onStart?: () => void };
const ExamSpeech = View.component<ViewProps>(function ExamSpeech(__input) {
  const transcript = View.prop(__input, 'transcript');
  const compact = View.prop(__input, 'compact', () => false);
  const motion = View.prop(__input, 'motion');
  const onFinished = View.prop(__input, 'onFinished');
  const onStart = View.prop(__input, 'onStart');
  const autoRead = View.state(motion.value?.autoRead ?? false);
  const voice = View.state<'browser' | SpeechVoice>('browser');
  const sentences = View.computed(() =>
    transcript.value
      .trim()
      .split(/(?<=[.!?])\s+|\n+/)
      .filter(Boolean),
  );
  const rate = View.state(1);
  const position = View.state(0);
  const playing = View.state(false);
  const paused = View.state(false);
  const warning = View.state('');
  let current: SpeechSynthesisUtterance | undefined;

  let cancelVoiceWait: (() => void) | undefined;

  function selectVoice(value: string) {
    stop();
    // Never initiate a paid request automatically or silently switch back to autoplay.
    if (motion.value) motion.value.autoRead = false;
    autoRead.value = false;
    warning.value = '';
    position.value = 0;
    voice.value = voices.find((name) => name === value) ?? 'browser';
  }

  function stop() {
    cancelVoiceWait?.();
    cancelVoiceWait = undefined;
    motion.value?.talk(false);
    if (current) {
      current.onstart = null;
      current.onboundary = null;
      current.onpause = null;
      current.onresume = null;
      current.onend = null;
      current.onerror = null;
      current = undefined;
      window.speechSynthesis.cancel();
    }
    playing.value = false;
    paused.value = false;
  }

  function start() {
    stop();
    onStart.value?.();
    const text = sentences.value[position.value];
    if (!text || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      warning.value = s.value.ttsUnavailable;
      return;
    }
    warning.value = '';
    const synth = window.speechSynthesis;
    const examiner = motion.value;
    const preferred = examiner?.preferredVoice(synth.getVoices());
    if (examiner && !preferred) {
      // On a cold page getVoices can initially be empty. Do not let the OS
      // choose a non-English voice just because the first question arrived early.
      const retry = () => {
        if (examiner.preferredVoice(synth.getVoices())) start();
      };
      const timeout = window.setTimeout(() => {
        stop();
        warning.value = examinerText(localeStore.value).noVoice;
      }, 2500);
      synth.addEventListener('voiceschanged', retry);
      cancelVoiceWait = () => {
        window.clearTimeout(timeout);
        synth.removeEventListener('voiceschanged', retry);
      };
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    current = utterance;
    utterance.lang = preferred?.lang.replace('_', '-') ?? 'en-GB';
    utterance.rate = rate.value;
    if (motion.value) {
      if (preferred) utterance.voice = preferred;
      motion.value.lastPrompt = transcript.value;
      utterance.onstart = utterance.onresume = () => {
        if (current === utterance) motion.value?.talk(true);
      };
      utterance.onpause = () => {
        if (current === utterance) motion.value?.talk(false);
      };
      utterance.onboundary = (event) => {
        if (current === utterance) motion.value?.boundary(text.charAt(event.charIndex));
      };
    }
    utterance.onend = () => {
      if (current !== utterance) return;
      current = undefined;
      if (position.value + 1 < sentences.value.length) {
        position.value += 1;
        start();
      } else {
        stop();
        position.value = 0;
        onFinished.value?.();
      }
    };
    utterance.onerror = () => {
      if (current !== utterance) return;
      current = undefined;
      stop();
      warning.value = s.value.ttsUnavailable;
    };
    playing.value = true;
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utterance);
  }

  function seek(next: number) {
    const resume = playing.value && !paused.value;
    stop();
    position.value = Math.max(0, Math.min(next, sentences.value.length - 1));
    if (resume) start();
  }

  function toggle() {
    if (!playing.value) return start();
    if (paused.value) window.speechSynthesis.resume();
    else window.speechSynthesis.pause();
    paused.value = !paused.value;
    motion.value?.talk(!paused.value);
  }

  onMount(() => {
    if (autoRead.value && motion.value?.lastPrompt !== transcript.value) start();
  });
  onDestroy(stop);
  return () => (
    <div className={View.classes('site-row controls', compact.value && 'compact', 'view-examspeech')}>
      <select
        aria-label={a.value.voice}
        value={voice.value}
        onChange={(event) => selectVoice(event.currentTarget.value)}
        className="view-examspeech"
      >
        <option value="browser" className="view-examspeech">
          {a.value.browser}
        </option>
        {View.items(voices).map((name, __index) => (
          <View.Fragment key={View.keyFor(__index)}>
            {
              <option value={name} className="view-examspeech">
                {a.value.remote}
                {' · '}
                {name}
              </option>
            }
          </View.Fragment>
        ))}
      </select>
      {motion.value && voice.value === 'browser' && (
        <label className={View.classes('site-row', 'view-examspeech')}>
          <input
            type="checkbox"
            checked={autoRead.value}
            onChange={(event) => {
              autoRead.value = event.currentTarget.checked;
              if (motion.value) motion.value.autoRead = autoRead.value;
              if (autoRead.value) start();
              else stop();
            }}
          />
          {examinerText(localeStore.value).auto}
        </label>
      )}
      {voice.value !== 'browser' ? (
        <View.Fragment key={View.keyFor(voice.value + transcript.value)}>
          {
            <SpeechAudio
              onStart={onStart.value}
              onFinished={onFinished.value}
              text={transcript.value}
              voice={voice.value}
              compact={compact.value}
              motion={motion.value}
              useBrowser={() => (voice.value = 'browser')}
            />
          }
        </View.Fragment>
      ) : (
        <>
          {!compact.value ? (
            <>
              <span
                title={e.value.speech}
                className={View.classes('site-pill', playing.value && !paused.value && 'blue', 'view-examspeech')}
              >
                {!playing.value ? s.value.audioIdle : paused.value ? s.value.audioPaused : s.value.audioPlaying}
              </span>
              <button
                disabled={!position.value}
                aria-label={e.value.previous}
                onClick={() => seek(position.value - 1)}
                className={View.classes('site-btn sm', 'view-examspeech')}
              >
                <SkipBack size={14} />
              </button>
            </>
          ) : null}
          <button onClick={toggle} className={View.classes('site-btn primary sm', 'view-examspeech')}>
            <AudioLines size={14} />
            {playing.value && !paused.value ? s.value.pauseAudio : compact.value ? a.value.prompt : s.value.playAudio}
          </button>
          {!compact.value ? (
            <>
              <button
                disabled={position.value + 1 >= sentences.value.length}
                aria-label={e.value.next}
                onClick={() => seek(position.value + 1)}
                className={View.classes('site-btn sm', 'view-examspeech')}
              >
                <SkipForward size={14} />
              </button>
              <button
                onClick={() => {
                  position.value = 0;
                  start();
                }}
                className={View.classes('site-btn sm', 'view-examspeech')}
              >
                <RotateCcw size={13} />
                {s.value.replayAudio}
              </button>
            </>
          ) : null}
          {playing.value ? (
            <button onClick={stop} className={View.classes('site-btn sm', 'view-examspeech')}>
              <Square size={13} />
              {s.value.stopAudio}
            </button>
          ) : null}
          <select
            aria-label={s.value.audioSpeed}
            value={rate.value}
            onChange={(event) => {
              rate.value = Number(event.currentTarget.value);
              seek(position.value);
            }}
            className="view-examspeech"
          >
            {View.items([0.75, 1, 1.25, 1.5]).map((value, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {
                  <option value={value} className="view-examspeech">
                    {value}
                    {'×'}
                  </option>
                }
              </View.Fragment>
            ))}
          </select>
          {!compact.value ? (
            <label className={View.classes('site-row', 'view-examspeech')}>
              <input
                type="range"
                min="0"
                max={Math.max(0, sentences.value.length - 1)}
                value={position.value}
                aria-label={e.value.progress}
                onChange={(event) => seek(event.currentTarget.valueAsNumber)}
                className="view-examspeech"
              />{' '}
              {position.value + 1}
              {' / '}
              {sentences.value.length}
            </label>
          ) : null}
          {warning.value ? (
            <div role="status" className={View.classes('site-alert', 'view-examspeech')}>
              {warning.value}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
});
export default ExamSpeech;
