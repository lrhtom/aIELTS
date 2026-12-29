import * as View from '../../../react/view';
import { authStore } from '../../../auth';
import { apiClient } from '../../../api';
import { speakingPractice as p } from '../../../i18n/SpeakingPractice';
import { siteText as s } from '../../../i18n/site';
import { speechText as t } from '../../../i18n/speechAudio';
import { requestSpeech } from '../../../site/speechAudio';
import { applyFilters, playNoise } from './SpeakingAudio';

type Props = { recording?: boolean; text: string; modifiers: Record<string, string[]> };

export default View.component<Props>(function SpeakingEffects(input) {
  const text = View.prop(input, 'text');
  const recording = View.prop(input, 'recording');
  const modifiers = View.prop(input, 'modifiers');
  const error = View.state('');
  const playing = View.state(false);
  const ambient = View.state(false);
  let player: AudioContext | undefined;
  let noise: AudioContext | undefined;
  let request: AbortController | undefined;
  let cached: Blob | undefined;

  function stop() {
    request?.abort();
    void player?.close().catch(() => {});
    player = undefined;
    playing.value = false;
  }
  function mute() {
    void noise?.close().catch(() => {});
    noise = undefined;
    ambient.value = false;
  }
  async function toggleNoise() {
    if (noise) return mute();
    error.value = '';
    try {
      const ctx = (noise = new AudioContext());
      ambient.value = true;
      await ctx.resume();
      if (noise === ctx) playNoise(ctx, modifiers.value.noise ?? []);
    } catch {
      mute();
      error.value = s.value.ttsUnavailable;
    }
  }
  async function play() {
    if (playing.value) return stop();
    const owner = authStore.value.user?.id;
    if (!owner) {
      error.value = t.value.login;
      return;
    }
    const controller = (request = new AbortController());
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]);
    error.value = '';
    playing.value = true;
    try {
      const ctx = (player = new AudioContext());
      await ctx.resume();
      signal.throwIfAborted();
      if (authStore.value.user?.id !== owner) return stop();
      const blob =
        cached ??
        (await requestSpeech({ text: text.value, voice: 'alloy', speed: 1 }, apiClient.getCsrfToken(), signal, () =>
          window.confirm(t.value.consent),
        ));
      signal.throwIfAborted();
      if (!blob || authStore.value.user?.id !== owner) return stop();
      cached = blob;
      const src = ctx.createBufferSource();
      src.buffer = await ctx.decodeAudioData(await blob.arrayBuffer());
      signal.throwIfAborted();
      applyFilters(ctx, src, modifiers.value.audioquality ?? []);
      src.onended = () => {
        if (player === ctx) stop();
      };
      src.start();
    } catch {
      if (!controller.signal.aborted) {
        stop();
        error.value = t.value.failure;
      }
    }
  }
  let cachedText = text.value;
  View.watch(() => {
    if (cachedText !== text.value) {
      stop();
      cached = undefined;
      cachedText = text.value;
    }
    if (recording.value) stop();
  });
  View.onDestroy(() => {
    stop();
    mute();
  });
  return () => (
    <>
      {modifiers.value.noise && (
        <button className="site-btn sm" aria-pressed={ambient.value} onClick={toggleNoise}>
          {ambient.value ? p.value.mute : p.value.ambient}
        </button>
      )}
      {modifiers.value.audioquality && (
        <button className="site-btn sm" disabled={recording.value} onClick={play}>
          {playing.value ? s.value.stopAudio : p.value.filtered}
        </button>
      )}
      {error.value && (
        <span role="alert" className="site-alert">
          {error.value}
        </span>
      )}
    </>
  );
});
