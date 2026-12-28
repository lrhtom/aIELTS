<script lang="ts">
  import { onDestroy } from 'svelte';
  import { AudioLines, Check, LoaderCircle, Mic, Square, WandSparkles } from '@lucide/svelte';
  import { apiClient } from '../../api';
  import { teacherText as t } from '../../i18n/teacher';
  import { attempt as newAttempt, repeatAttempt, type Attempt, type Skill } from './study';
  import { generate, assess, checkLocalAnswer } from './transport';

  let { skill, attempt = $bindable(), exam = false, replace }: {
    skill: Skill; attempt: Attempt; exam?: boolean; replace?: (next: Attempt) => void;
  } = $props();
  let error = $state('');
  let busy = $state(false);
  let playing = $state(false);
  let recording = $state(false);
  let audioURL = $state('');
  let recorder: MediaRecorder | undefined;
  let recordingId = 0;
  let request: AbortController | undefined;
  let autoStop: ReturnType<typeof setTimeout>;
  let disposed = false;
  const exercise = $derived(attempt.exercise);
  const count = $derived(attempt.response.trim().split(/\s+/).filter(Boolean).length);

  function releaseAudio() {
    if (audioURL) URL.revokeObjectURL(audioURL);
    audioURL = '';
  }

  function endRecording() {
    clearTimeout(autoStop);
    if (recorder?.state === 'recording') recorder.stop();
    recorder?.stream.getTracks().forEach(track => track.stop());
    recording = false;
  }

  async function record() {
    error = '';
    const id = ++recordingId;
    let stream: MediaStream | undefined;
    try {
      recording = true;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (disposed || !recording || id !== recordingId) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = event => {
        if (disposed || id !== recordingId || !event.data.size) return;
        releaseAudio();
        audioURL = URL.createObjectURL(event.data);
      };
      recorder.start();
      autoStop = setTimeout(endRecording, 120000);
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (id !== recordingId) return;
      recording = false;
      error = $t.micError;
    }
  }

  function play() {
    error = '';
    if (!window.speechSynthesis) { error = $t.failed; return; }
    if (playing) { speechSynthesis.cancel(); playing = false; return; }
    const speech = new SpeechSynthesisUtterance(exercise.passage);
    speech.lang = 'en-GB';
    speech.onend = () => playing = false;
    speech.onerror = () => { if (playing) error = $t.failed; playing = false; };
    playing = true;
    speechSynthesis.speak(speech);
  }

  async function run(operation: 'generate' | 'assess') {
    if (busy || recording) return;
    if (operation === 'generate' && (attempt.response || audioURL) && !confirm($t.leaveDraft)) return;
    error = '';
    busy = true;
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const token = apiClient.getCsrfToken();
      if (operation === 'generate') {
        const next = await generate(skill, attempt.topic.trim(), token, signal);
        signal.throwIfAborted();
        if (playing) play();
        replace?.({ ...newAttempt(next), topic: attempt.topic.trim(), generated: true });
      } else {
        const result = await assess(skill, exercise, attempt.response.trim(), token, signal);
        signal.throwIfAborted();
        attempt.feedback = result;
      }
    } catch {
      if (!request.signal.aborted) error = $t.workflowError;
    } finally {
      busy = false;
    }
  }

  onDestroy(() => {
    disposed = true;
    request?.abort();
    endRecording();
    releaseAudio();
    if (playing) speechSynthesis.cancel();
  });
</script>

<section class:study-page={!exam}>
  {#if !exam}
  <h1>{$t[skill]}<small>{attempt.generated ? 'Workflow' : $t.bank}</small></h1>
  <div class="study-row">
    <input placeholder={$t.question} aria-label={$t.question} bind:value={attempt.topic} disabled={busy} maxlength="150" />
    <button class="stroke" onclick={() => run('generate')} disabled={busy || recording}><WandSparkles />{$t.generate}</button>
  </div>
  {#if busy}
    <div class="study-row" role="status"><LoaderCircle class="animate-spin" />Workflow · {$t.pending}
      <button class="stroke" onclick={() => request?.abort()}>{$t.cancel}</button>
    </div>
  {/if}
  {/if}
  {#if error}<p class="warning" role="alert">{error}</p>{/if}
  <article>
    {#if skill === 'listening'}
      <button class="stroke" onclick={play}><AudioLines />{playing ? $t.stop : $t.audio}</button>
      {#if !exam}
      {#key exercise}
        <details><summary>{$t.transcript}</summary>{exercise.passage}</details>
      {/key}
      {/if}
    {:else if exercise.passage}
      <p class="passage">{exercise.passage}</p>
    {/if}
    <h2>{exercise.prompt}</h2>
    {#if exercise.table}
      <table>
        {#each exercise.table as row, i}
          <tbody><tr>{#each row as cell}{#if i === 0}<th>{cell}</th>{:else}<td>{cell}</td>{/if}{/each}</tr></tbody>
        {/each}
      </table>
    {/if}
    {#if skill === 'speaking'}
      <button class="stroke" disabled={busy} onclick={() => recording ? endRecording() : record()}>
        {#if recording}<Square />{$t.finish}{:else}<Mic />{$t.record}{/if}
      </button>
      {#if audioURL}<audio controls src={audioURL}></audio>{/if}
      <p class="muted">{exam ? $t.recordingHint : $t.offline}</p>
    {/if}
    {#if exercise.choices}
      {#each exercise.choices as choice, index}
        <label class="choice">
          <input type="radio" name={attempt.id} value={String(index)} bind:group={attempt.response} disabled={busy || !!attempt.feedback} /> {choice}
        </label>
      {/each}
      {#if !exam && !attempt.feedback}
        <button class="solid" disabled={!attempt.response || busy}
          onclick={() => attempt.feedback = checkLocalAnswer(exercise, attempt.response)}>
          <Check />{$t.check}
        </button>
      {:else if !exam}
        <p><strong>{attempt.feedback === 'correct' ? $t.correct : $t.wrong}</strong> · {exercise.explanation}</p>
      {/if}
    {:else}
      <textarea rows={skill === 'writing' ? 10 : 5} bind:value={attempt.response} disabled={busy || !!attempt.feedback}
        oninput={() => attempt.feedback = ''} placeholder={$t.draft} aria-label={$t.draft}></textarea>
      <div class="study-row">
        {#if !exam && !attempt.feedback}
          <button class="solid" disabled={busy || recording || !attempt.response.trim()} onclick={() => run('assess')}>{$t.assess}</button>
        {/if}
        <span class="muted">{count} {$t.count}{exam ? '' : ' · Workflow'}</span>
      </div>
      {#if attempt.feedback}<h2>{$t.feedback}</h2><p class="text-body">{attempt.feedback}</p>{/if}
    {/if}
    {#if !exam && attempt.feedback}<button class="stroke" disabled={busy || recording} onclick={() => replace?.(repeatAttempt(attempt))}>{$t.reset}</button>{/if}
  </article>
</section>

<style>
  table { width: 100%; margin-bottom: 20px; text-align: left; }
  td, th { padding: 6px 12px; border: 1px solid #dfe4ec; }
  th { background: #f4f7fb; }
  article { margin-top: 26px; line-height: 1.85; font-size: 16px; }
  h2 { margin: 24px 0 16px; font-size: 18px; font-weight: 600; }
  .passage { padding: 18px 22px; border-left: 3px solid #4577ce; background: #f5f8ff; }
  .choice { display: flex; gap: 12px; margin: 8px 0; cursor: pointer; }
  details, article p, audio { margin: 16px 0; }
  audio { max-width: 100%; }
  summary { cursor: pointer; }
</style>
