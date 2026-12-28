<script lang="ts">
  import { onDestroy } from 'svelte';
  import AudioLines from '@lucide/svelte/icons/audio-lines';
  import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
  import SkipBack from '@lucide/svelte/icons/skip-back';
  import SkipForward from '@lucide/svelte/icons/skip-forward';
  import Square from '@lucide/svelte/icons/square';
  import { siteText as s } from '../../i18n/site';
  import { examText as e } from '../../i18n/exam';
  import { speechText as a } from '../../i18n/speechAudio';
  import { voices, type SpeechVoice } from '../../site/speechAudio';
  import SpeechAudio from './SpeechAudio.svelte';

  let { transcript, compact = false }: { transcript: string; compact?: boolean } = $props();
  let voice = $state<'browser' | SpeechVoice>('browser');
  const sentences = $derived(transcript.trim().split(/(?<=[.!?])\s+|\n+/).filter(Boolean));
  let rate = $state(1);
  let position = $state(0);
  let playing = $state(false);
  let paused = $state(false);
  let warning = $state('');
  let current: SpeechSynthesisUtterance | undefined;

  function selectVoice(value: string) {
    stop();
    warning = '';
    position = 0;
    voice = voices.find((name) => name === value) ?? 'browser';
  }

  function stop() {
    if (current) {
      current.onend = null;
      current.onerror = null;
      current = undefined;
      window.speechSynthesis.cancel();
    }
    playing = false;
    paused = false;
  }

  function start() {
    stop();
    const text = sentences[position];
    if (!text || !window.speechSynthesis || !window.SpeechSynthesisUtterance) {
      warning = $s.ttsUnavailable;
      return;
    }
    warning = '';
    const utterance = new SpeechSynthesisUtterance(text);
    current = utterance;
    utterance.lang = 'en-GB';
    utterance.rate = rate;
    utterance.onend = () => {
      if (current !== utterance) return;
      current = undefined;
      if (position + 1 < sentences.length) {
        position += 1;
        start();
      } else {
        stop();
        position = 0;
      }
    };
    utterance.onerror = () => {
      if (current !== utterance) return;
      current = undefined;
      stop();
      warning = $s.ttsUnavailable;
    };
    playing = true;
    window.speechSynthesis.resume();
    window.speechSynthesis.speak(utterance);
  }

  function seek(next: number) {
    const resume = playing && !paused;
    stop();
    position = Math.max(0, Math.min(next, sentences.length - 1));
    if (resume) start();
  }

  function toggle() {
    if (!playing) return start();
    if (paused) window.speechSynthesis.resume();
    else window.speechSynthesis.pause();
    paused = !paused;
  }

  onDestroy(stop);
</script>

<div class="site-row controls" class:compact>
  <select aria-label={$a.voice} value={voice} onchange={(event) => selectVoice(event.currentTarget.value)}>
    <option value="browser">{$a.browser}</option>
    {#each voices as name}
      <option value={name}>{$a.remote} · {name}</option>
    {/each}
  </select>
  {#if voice !== 'browser'}
    {#key voice + transcript}
      <SpeechAudio text={transcript} {voice} {compact} useBrowser={() => voice = 'browser'} />
    {/key}
  {:else}
    {#if !compact}
      <span class="site-pill" title={$e.speech} class:blue={playing && !paused}>
        {!playing ? $s.audioIdle : paused ? $s.audioPaused : $s.audioPlaying}
      </span>
      <button class="site-btn sm" disabled={!position} aria-label={$e.previous} onclick={() => seek(position - 1)}>
        <SkipBack size={14} />
      </button>
    {/if}
    <button class="site-btn primary sm" onclick={toggle}>
      <AudioLines size={14} />{playing && !paused ? $s.pauseAudio : compact ? $a.prompt : $s.playAudio}
    </button>
    {#if !compact}
      <button class="site-btn sm" disabled={position + 1 >= sentences.length} aria-label={$e.next}
        onclick={() => seek(position + 1)}><SkipForward size={14} /></button>
      <button class="site-btn sm" onclick={() => { position = 0; start(); }}>
        <RotateCcw size={13} />{$s.replayAudio}
      </button>
    {/if}
    {#if playing}
      <button class="site-btn sm" onclick={stop}><Square size={13} />{$s.stopAudio}</button>
    {/if}
    <select aria-label={$s.audioSpeed} value={rate} onchange={(event) => { rate = Number(event.currentTarget.value); seek(position); }}>
      {#each [0.75, 1, 1.25, 1.5] as value}<option {value}>{value}×</option>{/each}
    </select>
    {#if !compact}
      <label class="site-row">
        <input type="range" min="0" max={Math.max(0, sentences.length - 1)} value={position}
          aria-label={$e.progress} onchange={(event) => seek(event.currentTarget.valueAsNumber)} />
        {position + 1} / {sentences.length}
      </label>
    {/if}
    {#if warning}<div class="site-alert" role="status">{warning}</div>{/if}
  {/if}
</div>

<style>
  .controls { font-size: 12px; gap: 6px; flex: 1 1 auto; min-width: 0; max-width: 100%; flex-wrap: wrap; }
  .controls.compact { flex-basis: 240px; }
  label { min-width: 138px; flex: 1; white-space: nowrap; font-variant-numeric: tabular-nums; }
  input { flex: 1; width: 72px; accent-color: #2563d9; }
  select { padding: 5px; border: 1px solid #d9dce2; border-radius: 7px; }
</style>
