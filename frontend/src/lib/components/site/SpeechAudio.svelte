<script lang="ts">
  import { onDestroy, tick } from 'svelte';
  import AudioLines from '@lucide/svelte/icons/audio-lines';
  import Square from '@lucide/svelte/icons/square';
  import { apiClient } from '../../api';
  import { authStore } from '../../auth';
  import { siteText as s } from '../../i18n/site';
  import { speechText as t } from '../../i18n/speechAudio';
  import { requestSpeech, validLength, type SpeechVoice } from '../../site/speechAudio';

  let { text, voice, compact, useBrowser }: {
    text: string; voice: SpeechVoice; compact: boolean; useBrowser: () => void;
  } = $props();

  let speed = $state(1);
  let loading = $state(false);
  let error = $state('');
  let url = $state('');
  let player = $state<HTMLAudioElement>();
  let request: AbortController | undefined;
  const problem = $derived(!$authStore.user ? $t.login : !validLength(text) ? $t.long : error);

  function release() {
    request?.abort();
    player?.pause();
    if (url) URL.revokeObjectURL(url);
    url = '';
    loading = false;
  }

  function reset() {
    release();
    error = '';
  }

  async function generate() {
    const account = $authStore.user?.id;
    const token = apiClient.getCsrfToken();
    if (!account || !token) { error = $t.login; return; }
    if (loading || url || !validLength(text)) return;
    loading = true;
    error = '';
    const controller = new AbortController();
    request = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]);
    try {
      const blob = await requestSpeech({ text, voice, speed }, token, signal, () => window.confirm($t.consent));
      if (!blob || controller.signal.aborted || $authStore.user?.id !== account) return;
      url = URL.createObjectURL(blob);
      await tick();
      // Browsers may require a second user gesture after the network round trip.
      if (!controller.signal.aborted) await player?.play().catch(() => {});
    } catch {
      if (!controller.signal.aborted) error = $t.failure;
    } finally {
      if (request === controller) loading = false;
    }
  }

  onDestroy(release);
</script>

<select aria-label={$s.audioSpeed} value={speed}
  onchange={(event) => { reset(); speed = Number(event.currentTarget.value); }}>
  {#each [0.75, 1, 1.25] as value}<option {value}>{value}×</option>{/each}
</select>
{#if url}
  <audio controls src={url} bind:this={player} aria-label={compact ? $t.prompt : $s.playAudio}
    onerror={() => { release(); error = $t.failure; }}></audio>
{:else if loading}
  <span role="status">{$t.loading}</span>
  <button class="site-btn sm" onclick={reset}><Square size={13} />{$s.cancel}</button>
{:else if $authStore.user && validLength(text)}
  <button class="site-btn primary sm" onclick={generate}><AudioLines size={14} />{compact ? $t.prompt : $s.playAudio}</button>
{/if}
{#if problem}
  <p class="site-alert" role="status">{problem}</p>
  <button class="site-btn sm" onclick={useBrowser}>{$t.local}</button>
{/if}

<style>
  select { padding: 5px; border: 1px solid #d9dce2; border-radius: 7px; background: white; }
  audio { height: 36px; max-width: 100%; flex: 1 1 260px; min-width: 0; }
  p { flex-basis: 100%; }
</style>
