import { onDestroy, onMount, component, prop, state, computed } from '../../react/view';
import { apiClient } from '../../api';
import { authStore } from '../../auth';
import { siteText as s } from '../../i18n/site';
import { examText as e } from '../../i18n/exam';
import { speechText as speech } from '../../i18n/speechAudio';
import { requestSpeech, validLength, voices, type SpeechVoice } from '../../site/speechAudio';
import { elapsedTime } from '../../site/examReview';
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
  const last = computed(() => local.value ? Math.max(0, sentences.value.length - 1) : duration.value);
  let utterance: SpeechSynthesisUtterance | undefined;
  let audio: HTMLAudioElement | undefined;
  let request: AbortController | undefined;
  let objectUrl = '';

  function stopVoice() {
    if (!utterance) return;
    utterance.onend = utterance.onerror = null;
    utterance = undefined;
    window.speechSynthesis.cancel();
  }

  function release() {
    request?.abort();
    request = undefined;
    stopVoice();
    if (audio) {
      audio.onended = audio.ontimeupdate = audio.onerror = audio.onloadedmetadata = null;
      audio.onplay = audio.onpause = null;
      audio.pause();
      audio.removeAttribute('src');
      audio = undefined;
    }
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = '';
    position.value = duration.value = 0;
    playing.value = started.value = busy.value = false;
    warning.value = '';
  }

  function speak() {
    stopVoice();
    const sentence = sentences.value[position.value];
    if (!sentence || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      warning.value = s.value.ttsUnavailable;
      return;
    }
    const next = new SpeechSynthesisUtterance(sentence);
    next.lang = 'en-GB';
    next.rate = rate.value;
    next.onend = () => {
      if (utterance !== next) return;
      utterance = undefined;
      if (position.value < last.value) {
        position.value++;
        speak();
      } else {
        position.value = 0;
        playing.value = false;
      }
    };
    next.onerror = () => {
      if (utterance !== next) return;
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
      player.onloadedmetadata = () => { duration.value = Number.isFinite(player.duration) ? player.duration : 0; };
      player.ontimeupdate = () => { position.value = player.currentTime; };
      player.onplay = () => { playing.value = true; };
      player.onpause = () => { playing.value = false; };
      player.onended = () => { playing.value = false; position.value = 0; };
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
    } else {
      if (playing.value) window.speechSynthesis.pause();
      else window.speechSynthesis.resume();
      playing.value = !playing.value;
    }
  }

  function seek(value: number) {
    const next = Math.max(0, Math.min(last.value, value));
    if (audio) audio.currentTime = next;
    position.value = next;
    if (local.value) {
      stopVoice();
      if (playing.value) speak();
    }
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
      {!hidden.value && (
        <div className="playback-track">
          <button className="site-btn sm" disabled={position.value <= 0}
            onClick={() => seek(position.value - (local.value ? 1 : 5))}>
            {local.value ? e.value.previous : e.value.backFive}
          </button>
          <input type="range" min={0} max={last.value} step={local.value ? 1 : 0.1}
            aria-label={e.value.progress} disabled={!last.value} value={position.value}
            onChange={(event) => seek(event.currentTarget.valueAsNumber)} />
          <button className="site-btn sm" disabled={position.value >= last.value}
            onClick={() => seek(position.value + (local.value ? 1 : 5))}>
            {local.value ? e.value.next : e.value.forwardFive}
          </button>
          <span>{local.value ? (position.value + 1) + ' / ' + sentences.value.length
            : elapsedTime(Math.floor(position.value)) + ' / ' + elapsedTime(Math.floor(duration.value))}</span>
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
      <button className="site-btn sm" aria-expanded={!hidden.value} onClick={() => {
        hidden.value = !hidden.value;
        remember(hiddenKey, String(hidden.value));
      }}>
        {hidden.value ? e.value.showControls : e.value.hideControls}
      </button>
      {warning.value && <span role="status" className="site-note">{warning.value}</span>}
    </div>
  );
});

export default ListeningPlayer;
