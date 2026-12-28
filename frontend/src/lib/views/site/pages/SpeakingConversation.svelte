<script lang="ts">
  import { onDestroy, tick, type Snippet } from 'svelte';
  import { ArrowLeft, ArrowRight, Check, Mic, Send, Square } from '@lucide/svelte';
  import ExamSpeech from '../../../components/site/ExamSpeech.svelte';
  import { siteText as s } from '../../../i18n/site';
  import { examText as t } from '../../../i18n/SpeakingMock';
  import type { SpeakingSessionRecord } from '../../../site/types';
  import { answersFor, appendAnswer, currentPrompt, openPrompt, usedTargets } from './SpeakingSession';
  import { clockText } from '../../teacher/exams';

  let { session = $bindable(), busy = false, onAnswer, children }: {
    session: SpeakingSessionRecord;
    busy?: boolean;
    onAnswer?: () => void;
    children: Snippet<[boolean]>;
  } = $props();

  const index = $derived(currentPrompt(session));
  const prompt = $derived(session.prompts[index] ?? '');
  const longTurn = $derived(session.mode === 'exam' && (session.part === 'part2' ||
    (session.part === 'full' && /^Part 2\b/i.test(prompt))));
  const used = $derived(usedTargets(session));
  const hasDraft = $derived(Boolean(session.transcriptNotes.trim()));
  let recording = $state(false);
  let error = $state('');
  let audio = $state('');
  let phase = $state<'prep' | 'speak' | 'ready' | ''>('');
  let remaining = $state(0);
  let elapsed = $state(0);
  let messages: HTMLDivElement;
  let timer: ReturnType<typeof setInterval> | undefined;
  let recordTimer: ReturnType<typeof setInterval> | undefined;
  let recorder: MediaRecorder | undefined;
  let disposed = false;
  let captureId = 0;
  const locked = $derived(recording || busy || hasDraft);

  function releaseAudio() {
    if (audio) URL.revokeObjectURL(audio);
    audio = '';
  }

  function stopRecording() {
    clearInterval(recordTimer);
    if (recorder?.state === 'recording') recorder.stop();
    recorder?.stream.getTracks().forEach((track) => track.stop());
    recording = false;
  }

  async function record() {
    if (recording) { stopRecording(); return; }
    error = '';
    recording = true;
    elapsed = 0;
    const id = ++captureId;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (disposed || id !== captureId || !recording) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (disposed || id !== captureId || !event.data.size) return;
        releaseAudio();
        audio = URL.createObjectURL(event.data);
      };
      recorder.onerror = () => {
        if (id !== captureId) return;
        stopRecording();
        error = $s.micError;
      };
      recorder.start();
      releaseAudio();
      const start = Date.now();
      recordTimer = setInterval(() => {
        elapsed = Date.now() - start;
        if (elapsed >= 120000) stopRecording();
      }, 250);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (id !== captureId || disposed) return;
      recording = false;
      error = $s.micError;
    }
  }

  function countdown(kind: typeof phase) {
    clearInterval(timer);
    phase = kind;
    if (!kind) return;
    remaining = kind === 'prep' ? 60000 : kind === 'speak' ? 120000 : 5000;
    const deadline = Date.now() + remaining;
    timer = setInterval(() => {
      remaining = Math.max(0, deadline - Date.now());
      if (remaining > 0) return;
      clearInterval(timer);
      if (phase === 'speak' && recording) stopRecording();
    }, 250);
  }

  function changeQuestion(target: number) {
    if (locked) return;
    countdown('');
    openPrompt(session, target);
  }

  async function send() {
    if (busy || recording || !hasDraft) return;
    countdown('');
    appendAnswer(session);
    onAnswer?.();
    await tick();
    if (!disposed) messages.scrollTop = messages.scrollHeight;
  }

  onDestroy(() => {
    disposed = true;
    clearInterval(timer);
    stopRecording();
    releaseAudio();
  });
</script>

<div class="oral-workspace">
  <aside class="site-panel">
    <strong>{$t.settings}</strong>
    <div class="site-row">
      <span class="site-pill blue">{session.mode === 'exam' ? session.part === 'full' ? $t.full : session.part.toUpperCase() : session.mode === 'chat' ? $s.spChat : $s.spScenario}</span>
      {#each Object.entries(session.modifiers) as [key, options]}
        <span class="site-pill">{key} {options.join(' / ')}</span>
      {/each}
    </div>
    <div class="site-row">
      <label><input type="checkbox" bind:checked={session.showSubtitles} /> {$s.showSubtitles}</label>
      <label><input type="checkbox" bind:checked={session.voiceOnly} /> {$s.voiceOnly}</label>
    </div>
    {#if session.prompts.length > 1}
      <div class="site-row">
        {#each session.prompts as _, i}
          <button class="site-btn sm" class:primary={i === index} aria-pressed={i === index}
            disabled={locked} onclick={() => changeQuestion(i)}>
            {i + 1}{#if answersFor(session, i).length}<Check size={13} />{/if}
          </button>
        {/each}
      </div>
    {/if}
    {#if session.targetWords?.length}
      <div class="site-note">{$t.target} · {$t.used} {used.length}/{session.targetWords.length}</div>
      <div class="site-row">
        {#each session.targetWords as word}
          <button class="site-pill" class:blue={used.includes(word)} disabled={busy}
            title={$t.insert} onclick={() => session.transcriptNotes += (session.transcriptNotes ? ' ' : '') + word}>
            {#if used.includes(word)}✓ {/if}{word}
          </button>
        {/each}
      </div>
    {/if}
  </aside>
  <div class="oral-main">
    <div class="prompt">
      <div class="site-row">
        <strong>{$t.question} {index + 1}/{session.prompts.length}</strong>
        {#if !recording}
          {#key prompt}
            <ExamSpeech transcript={prompt} compact />
          {/key}
        {/if}
        {#if session.prompts.length > 1}
          <button class="site-btn sm" aria-label={$t.previous} disabled={locked || index === 0} onclick={() => changeQuestion(index - 1)}><ArrowLeft size={14} /></button>
          <button class="site-btn sm" aria-label={$t.next} disabled={locked || index === session.prompts.length - 1} onclick={() => changeQuestion(index + 1)}><ArrowRight size={14} /></button>
        {/if}
      </div>
      <p>{session.showSubtitles || longTurn ? prompt : $s.subtitlesHidden}</p>
    </div>
    <div class="site-row">
      {#if longTurn}
        <button class="site-btn sm" class:primary={phase === 'prep'} onclick={() => countdown('prep')}>{$s.prepTimer}</button>
        <button class="site-btn sm" class:primary={phase === 'speak'} onclick={() => countdown('speak')}>{$s.speakTimer}</button>
      {:else}
        <button class="site-btn sm" onclick={() => countdown('ready')}>{$t.ready} · 5s</button>
      {/if}
      {#if phase}
        <strong class="clock">{remaining ? clockText(remaining) : $t.timeUp}</strong>
        <button class="site-btn sm" onclick={() => countdown('')}>{$s.cancel}</button>
      {/if}
    </div>
    <div class="turns" bind:this={messages}>
      {#each session.turns as turn}
        {#if turn.role === 'candidate' || turn.promptIndex !== undefined}
          <div class="turn" class:cand={turn.role === 'candidate'}>
            <small class="site-note">{turn.role === 'candidate' ? $t.candidate : $t.examiner}
              {#if turn.promptIndex !== undefined} · {turn.promptIndex + 1}{/if}
            </small>
            <p>{session.showSubtitles || turn.role === 'candidate' ? turn.text : $s.subtitlesHidden}</p>
          </div>
        {/if}
      {/each}
    </div>
    <footer>
      {#if error}<p role="alert" class="site-alert error">{error}</p>{/if}
      <div class="site-row">
        <button class="site-btn sm" class:primary={recording} disabled={busy} onclick={record}>
          {#if recording}<Square size={14} />{$s.stopRecording} {clockText(elapsed)}{:else}<Mic size={14} />{$s.startRecording}{/if}
        </button>
        {#if audio}<audio controls src={audio}></audio>{/if}
      </div>
      <p class="site-note">{$s.recordingHint} {session.voiceOnly ? $t.voiceHint : $s.draftKeptHint}</p>
      {#if !session.voiceOnly || audio || error || hasDraft}
        <div class="site-row">
          <textarea rows="2" maxlength="4000" disabled={busy || recording}
            placeholder={session.voiceOnly ? $t.note : $s.speakingPlaceholder} aria-label={$t.answer}
            bind:value={session.transcriptNotes}
            onkeydown={(event) => {
              if (event.key === 'Enter' && !event.isComposing && !event.shiftKey) {
                event.preventDefault();
                void send();
              }
            }}></textarea>
          <button class="site-btn sm primary" disabled={busy || recording || !hasDraft} onclick={send}><Send size={14} />{$s.appendTurn}</button>
        </div>
      {/if}
      {#if hasDraft}<p class="site-note">{$t.pending}</p>{/if}
      <div class="site-row">{@render children(locked)}</div>
    </footer>
  </div>
</div>

<style>
  .oral-workspace, .oral-main, aside, footer, .turns, .turn { min-width: 0; overflow-wrap: anywhere; }
  .oral-workspace { font-size: 14px; }
  .prompt { border: 1px solid #d1e0fb; background: #f6f9ff; border-radius: 12px; padding: 12px 14px; }
  p { white-space: pre-line; line-height: 1.6; }
  .prompt p { margin-top: 8px; }
  .turns { display: grid; gap: 8px; overflow-y: auto; }
  .turn { border: 1px solid #eef0f3; background: #fafbfc; }
  .turn.cand { background: #eff4ff; border-color: #d1e0fb; }
  .clock { font-variant-numeric: tabular-nums; }
  textarea { min-width: 0; flex: 1; resize: vertical; border: 1px solid #d9dce2; border-radius: 8px; padding: 8px 10px; }
  audio { max-width: 100%; height: 34px; }
  @media(max-width: 600px) {
    textarea { flex-basis: 100%; font-size: 16px; }
    aside.site-panel { padding: 12px; }
    .oral-main footer { padding-bottom: env(safe-area-inset-bottom); }
  }
</style>
