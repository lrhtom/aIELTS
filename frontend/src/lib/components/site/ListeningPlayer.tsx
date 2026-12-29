import { onDestroy, onMount, component, prop, state, computed } from '../../react/view';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { apiClient } from '../../api';
import { authStore } from '../../auth';
import { siteText as s } from '../../i18n/site';
import { examText as e } from '../../i18n/exam';
import { speechText as speech } from '../../i18n/speechAudio';
import { requestSpeech, validLength, voices, type SpeechVoice } from '../../site/speechAudio';
import { elapsedTime } from '../../site/examReview';
import { speechAt, speechTimeline } from '../../site/listeningTime';
import './ListeningPlayer.css';

const speeds = [0.75, 1, 1.25, 1.5, 2];
const speedKey = 'listening_playback_rate';
const hiddenKey = 'listening_controls_hidden';

function preference(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function remember(key: string, value: string) {
  // Private browsing may block storage. Playback should still work for this session.
  try { localStorage.setItem(key, value); } catch { /* Keep the in-memory preference. */ }
}

const ListeningPlayer = component<{ transcript: string }>(function ListeningPlayer(input) {
  const transcript = prop(input, 'transcript');
  const text = computed(() => transcript.value.replace(/\*\*/g, '').trim());
  const sentences = computed(() => text.value.split(/(?<=[.!?])\s+|\n+/).filter(Boolean));
  const savedRate = Number(preference(speedKey));
  const rate = state(speeds.includes(savedRate) ? savedRate : 1);
  const hidden = state(preference(hiddenKey) === 'true');
  const voice = state<SpeechVoice | 'browser'>('browser');
  const local = computed(() => voice.value === 'browser');
  const playing = state(false);
  const started = state(false);
  const busy = state(false);
  const warning = state('');
  const position = state(0);
  const duration = state(0);
  const measured = state<number[]>([]);
  const timeline = computed(() => speechTimeline(sentences.value, measured.value));
  const last = computed(() => duration.value || timeline.value.duration);
  const estimated = computed(() => local.value
    ? sentences.value.some((_, i) => !measured.value[i])
    : !duration.value);
  const timeLabel = computed(() => {
    const current = elapsedTime(Math.floor(position.value));
    const total = elapsedTime(Math.max(last.value > 0 ? 1 : 0, Math.floor(last.value)));
    return current + ' / ' + total;
  });
  let pulse: ReturnType<typeof setInterval> | undefined;
  let beganAt = 0;
  let startedAt = 0;
  let sentenceEnd = 0;
  let voiceReady = false;

  function stopClock() {
    if (pulse !== undefined) clearInterval(pulse);
    pulse = undefined;
  }

  function elapsedPosition() {
    if (pulse === undefined) return position.value;
    return startedAt + (performance.now() - beganAt) * rate.value / 1000;
  }

  function startClock() {
    if (!playing.value || !voiceReady || pulse !== undefined) return;
    beganAt = performance.now();
    startedAt = position.value;
    pulse = setInterval(() => {
      // Leave the transition to the next sentence to the voice's end event.
      position.value = Math.min(sentenceEnd - 0.001, elapsedPosition());
    }, 200);
  }

  let utterance: SpeechSynthesisUtterance | undefined;
  let audio: HTMLAudioElement | undefined;
  let request: AbortController | undefined;
  let objectUrl = '';

  function stopVoice() {
    stopClock();
    voiceReady = false;
    if (!utterance) return;
    utterance.onstart = utterance.onend = utterance.onerror = null;
    utterance = undefined;
    window.speechSynthesis.cancel();
  }

  function release() {
    request?.abort();
    request = undefined;
    stopVoice();
    if (audio) {
      audio.onended = audio.ontimeupdate = audio.onerror = audio.onloadedmetadata = audio.ondurationchange = null;
      audio.onplay = audio.onpause = null;
      audio.pause();
      audio.removeAttribute('src');
      audio = undefined;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
    position.value = duration.value = 0;
    measured.value = [];
    playing.value = started.value = busy.value = false;
    warning.value = '';
  }

  function speak() {
    stopVoice();
    if (position.value >= last.value) position.value = 0;
    const cursor = speechAt(timeline.value, position.value);
    if (!cursor || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      playing.value = false;
      warning.value = s.value.ttsUnavailable;
      return;
    }
    const { index, segment } = cursor;
    const fullSentence = position.value === segment.start;
    sentenceEnd = segment.end;
    const next = new SpeechSynthesisUtterance(cursor.text);
    next.lang = 'en-GB';
    next.rate = rate.value;
    next.onstart = () => {
      if (utterance !== next) return;
      voiceReady = true;
      startClock();
    };
    next.onend = () => {
      if (utterance !== next) return;
      const seconds = elapsedPosition() - segment.start;
      stopClock();
      utterance = undefined;
      voiceReady = false;
      if (fullSentence && seconds > 0.1) measured.value[index] = seconds;
      const following = timeline.value.segments[index + 1];
      position.value = following?.start ?? last.value;
      if (following && playing.value) speak();
      else playing.value = false;
    };
    next.onerror = () => {
      if (utterance !== next) return;
      stopClock();
      voiceReady = false;
      utterance = undefined;
      playing.value = false;
      warning.value = s.value.ttsUnavailable;
    };
    utterance = next;
    playing.value = started.value = true;
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(next);
  }

  async function playAudio(player: HTMLAudioElement) {
    player.playbackRate = rate.value;
    try { await player.play(); }
    catch {
      // A second user gesture may be necessary after the synthesis request.
      if (player === audio) playing.value = false;
    }
  }

  async function generate(selected: SpeechVoice) {
    const owner = authStore.value.user?.id;
    if (!owner || !apiClient.getCsrfToken()) {
      warning.value = speech.value.login;
      return;
    }
    if (!validLength(text.value)) {
      warning.value = speech.value.long;
      return;
    }
    const controller = new AbortController();
    request = controller;
    busy.value = true;
    try {
      // Keep a normal-speed recording. Changing playback speed must never incur a second charge.
      const blob = await requestSpeech(
        { text: text.value, voice: selected, speed: 1 },
        apiClient.getCsrfToken(),
        AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]),
        () => window.confirm(speech.value.consent),
      );
      if (!blob || controller.signal.aborted || authStore.value.user?.id !== owner) return;
      objectUrl = URL.createObjectURL(blob);
      const player = new Audio(objectUrl);
      audio = player;
      player.onloadedmetadata = player.ondurationchange = () => {
        if (Number.isFinite(player.duration) && player.duration > 0) duration.value = player.duration;
      };
      player.ontimeupdate = () => { position.value = player.currentTime; };
      player.onplay = () => { playing.value = true; };
      player.onpause = () => { playing.value = false; };
      player.onended = () => { playing.value = false; position.value = duration.value; };
      player.onerror = () => { release(); warning.value = speech.value.failure; };
      started.value = true;
      await playAudio(player);
    } catch {
      if (!controller.signal.aborted) {
        release();
        warning.value = speech.value.failure;
      }
    } finally {
      if (request === controller) {
        request = undefined;
        busy.value = false;
      }
    }
  }

  function toggle() {
    if (busy.value) return;
    warning.value = '';
    if (voice.value !== 'browser') {
      if (!audio) void generate(voice.value);
      else if (audio.paused) void playAudio(audio);
      else audio.pause();
    } else if (!utterance) {
      speak();
    } else if (playing.value) {
      position.value = Math.min(sentenceEnd - 0.001, elapsedPosition());
      stopClock();
      playing.value = false;
      window.speechSynthesis.pause();
    } else {
      playing.value = true;
      window.speechSynthesis.resume();
      startClock();
    }
  }

  function seek(value: number) {
    const next = Math.max(0, Math.min(last.value, value));
    if (audio) audio.currentTime = next;
    position.value = next;
    if (local.value) {
      stopVoice();
      if (next >= last.value) playing.value = false;
      else if (playing.value) speak();
    }
  }

  function skip(direction: -1 | 1) {
    if (!local.value) {
      seek(position.value + direction * 5);
      return;
    }
    const segments = timeline.value.segments;
    const index = speechAt(timeline.value, position.value)?.index ?? segments.length;
    seek(segments[Math.max(0, index + direction)]?.start ?? last.value);
  }

  function stopPlayback() {
    playing.value = false;
    audio?.pause();
    seek(0);
  }

  function setRate(value: number) {
    rate.value = value;
    remember(speedKey, String(value));
    if (audio) audio.playbackRate = value;
    else if (utterance) seek(position.value);
  }

  function shortcut(event: KeyboardEvent) {
    if (event.code !== 'Space' || event.repeat || event.defaultPrevented || !started.value ||
        event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const target = event.target;
    if (target instanceof HTMLElement && (target.isContentEditable ||
        target.closest('input,textarea,select,[role="textbox"],[role="dialog"],button:not([data-listen-toggle])'))) return;
    event.preventDefault();
    toggle();
  }

  onMount(() => {
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  });
  onDestroy(release);

  return () => (
    <div className="listening-player">
      <select aria-label={speech.value.voice} value={voice.value} onChange={(event) => {
        release();
        voice.value = voices.find((item) => item === event.currentTarget.value) ?? 'browser';
      }}>
        <option value="browser">{speech.value.browser}</option>
        {voices.map((name) => <option key={name} value={name}>{speech.value.remote} · {name}</option>)}
      </select>
      {busy.value ? (
        <button className="site-btn sm" onClick={release}>{speech.value.loading} · {s.value.cancel}</button>
      ) : (
        <button data-listen-toggle className="site-btn primary sm" onClick={toggle} aria-keyshortcuts="Space">
          {playing.value ? s.value.pauseAudio : s.value.playAudio}
        </button>
      )}
      <span className="playback-time" title={estimated.value ? speech.value.estimateHint : undefined}>
        <span>{timeLabel.value}</span>
        {estimated.value && <small>{speech.value.estimated}</small>}
      </span>
      {!hidden.value && (
        <div className="playback-track">
          <button className="site-btn sm" disabled={position.value <= 0 || (!local.value && !duration.value)}
            onClick={() => skip(-1)}>
            {local.value ? e.value.previous : e.value.backFive}
          </button>
          <input type="range" min={0} max={last.value} step={0.1}
            aria-label={e.value.progress} aria-valuetext={timeLabel.value}
            disabled={!last.value || (!local.value && !duration.value)} value={position.value}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)} />
          <button className="site-btn sm" disabled={position.value >= last.value || (!local.value && !duration.value)}
            onClick={() => skip(1)}>
            {local.value ? e.value.next : e.value.forwardFive}
          </button>
          <select aria-label={s.value.audioSpeed} value={rate.value} onChange={(event) => setRate(Number(event.currentTarget.value))}>
            {speeds.map((item) => <option key={item} value={item}>{item}×</option>)}
          </select>
        </div>
      )}
      {started.value && (
        <>
          <button className="site-btn sm" onClick={() => { seek(0); if (!playing.value) toggle(); }}>
            {s.value.replayAudio}
          </button>
          <button className="site-btn sm" onClick={stopPlayback}>{s.value.stopAudio}</button>
        </>
      )}
      <button className="site-btn sm playback-collapse" aria-expanded={!hidden.value}
        aria-label={hidden.value ? e.value.showControls : e.value.hideControls} onClick={() => {
        hidden.value = !hidden.value;
        remember(hiddenKey, String(hidden.value));
      }}>
        {hidden.value ? <ChevronDown size={15} /> : <ChevronUp size={15} />}
        <span>{hidden.value ? e.value.showControls : e.value.hideControls}</span>
      </button>
      {warning.value && <span role="status" className="site-note">{warning.value}</span>}
    </div>
  );
});

export default ListeningPlayer;
