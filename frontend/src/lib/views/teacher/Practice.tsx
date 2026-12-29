import * as View from '../../react/view';
import './Practice.css';
import { onDestroy } from '../../react/view';
import ListeningPlayer from '../../components/site/ListeningPlayer';
import WritingAnswer from '../site/pages/WritingAnswer';
import { Check, LoaderCircle, Mic, Square, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { teacherText as t } from '../../i18n/teacher';
import { attempt as newAttempt, repeatAttempt, type Attempt, type Skill } from './study';
import { generate, assess, checkLocalAnswer } from './transport';
type ViewProps = {
  skill: Skill;
  attempt: Attempt;
  replace?: (next: Attempt) => void;
};
const Practice = View.component<ViewProps>(function Practice(__input) {
  const skill = View.prop(__input, 'skill');
  const attempt = View.prop(__input, 'attempt');
  const replace = View.prop(__input, 'replace');
  const error = View.state('');
  const busy = View.state(false);
  const recording = View.state(false);
  const audioURL = View.state('');
  let recorder: MediaRecorder | undefined;
  let recordingId = 0;
  let request: AbortController | undefined;
  let autoStop: ReturnType<typeof setTimeout>;
  let disposed = false;
  const exercise = View.computed(() => attempt.value.exercise);
  const count = View.computed(() => attempt.value.response.trim().split(/\s+/).filter(Boolean).length);

  function releaseAudio() {
    if (audioURL.value) URL.revokeObjectURL(audioURL.value);
    audioURL.value = '';
  }

  function endRecording() {
    clearTimeout(autoStop);
    if (recorder?.state === 'recording') recorder.stop();
    recorder?.stream.getTracks().forEach((track) => track.stop());
    recording.value = false;
  }

  async function record() {
    error.value = '';
    const id = ++recordingId;
    let stream: MediaStream | undefined;
    try {
      recording.value = true;
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (disposed || !recording.value || id !== recordingId) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = (event) => {
        if (disposed || id !== recordingId || !event.data.size) return;
        releaseAudio();
        audioURL.value = URL.createObjectURL(event.data);
      };
      recorder.start();
      autoStop = setTimeout(endRecording, 120000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (id !== recordingId) return;
      recording.value = false;
      error.value = t.value.micError;
    }
  }

  async function run(operation: 'generate' | 'assess') {
    if (busy.value || recording.value) return;
    if (operation === 'generate' && (attempt.value.response || audioURL.value) && !confirm(t.value.leaveDraft)) return;
    error.value = '';
    busy.value = true;
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const token = apiClient.getCsrfToken();
      if (operation === 'generate') {
        const next = await generate(skill.value, attempt.value.topic.trim(), token, signal);
        signal.throwIfAborted();
        replace.value?.({ ...newAttempt(next), topic: attempt.value.topic.trim(), generated: true });
      } else {
        const result = await assess(skill.value, exercise.value, attempt.value.response.trim(), token, signal);
        signal.throwIfAborted();
        attempt.value.feedback = result;
      }
    } catch {
      if (!request.signal.aborted) error.value = t.value.workflowError;
    } finally {
      busy.value = false;
    }
  }

  onDestroy(() => {
    disposed = true;
    request?.abort();
    endRecording();
    releaseAudio();
  });
  function submit() {
    const item = attempt.value;
    if (item.feedback) return (
      <button className="site-btn" disabled={busy.value || recording.value}
        onClick={() => replace.value?.(repeatAttempt(item))}>{t.value.reset}</button>
    );
    const choice = !!item.exercise.choices?.length;
    return (
      <button className="site-btn primary" disabled={busy.value || recording.value || !item.response.trim()}
        onClick={() => {
          if (!choice) return void run('assess');
          if (item.exercise.correct === undefined) {
            error.value = t.value.failed;
            return;
          }
          item.feedback = checkLocalAnswer(item.exercise, item.response);
        }}>
        {choice ? <><Check size={15} />{t.value.check}</> : t.value.assess}
      </button>
    );
  }

  function feedback() {
    const item = attempt.value;
    if (!item.feedback) return null;
    if (item.exercise.choices?.length) {
      const correct = item.feedback === 'correct';
      return (
        <div className="single-feedback">
          <span className={View.classes('site-pill', correct ? 'green' : 'red')}>
            {correct ? t.value.correct : t.value.wrong}
          </span>
          <p>{item.exercise.explanation}</p>
        </div>
      );
    }
    return <div className="single-feedback"><strong>{t.value.feedback}</strong><p>{item.feedback}</p></div>;
  }

  function answer() {
    const item = attempt.value;
    const question = exercise.value;
    const disabled = busy.value || !!item.feedback;
    if (skill.value === 'writing' && !question.choices?.length) {
      const taskOne = question.table?.length || /\b(?:task\s*1|150 words)\b/i.test(question.prompt)
        ? true : /\b(?:task\s*2|250 words)\b/i.test(question.prompt) ? false : undefined;
      return (
        <WritingAnswer
          draft={{ prompt: question.prompt, table: question.table, topic: item.topic, customDescription: question.passage,
            subType: '', source: item.generated ? 'workflow' : 'local' }}
          taskOne={taskOne}
          response={item.response}
          disabled={disabled}
          onChange={(value) => { item.response = value; }}
          attachment={feedback()}
          submit={submit()}
        />
      );
    }

    const listening = skill.value === 'listening';
    const speaking = skill.value === 'speaking';
    return (
      <div className="split-view single-question">
        <article className="site-panel source-panel">
          <strong>{t.value[skill.value]}</strong>
          {listening && question.passage ? (
            <>
              <ListeningPlayer transcript={question.passage} />
              <details><summary>{t.value.transcript}</summary>{question.passage}</details>
            </>
          ) : question.passage && <p>{question.passage}</p>}
          {question.table && (
            <div className="site-table-wrap">
              <table className="site-table"><tbody>
                {question.table.map((row, i) => (
                  <tr key={i}>{row.map((cell, j) => i ? <td key={j}>{cell}</td> : <th key={j}>{cell}</th>)}</tr>
                ))}
              </tbody></table>
            </div>
          )}
          {(speaking || !question.passage) && <p>{question.prompt}</p>}
        </article>
        <div className="questions-pane">
          <div className="site-panel">
            {!speaking && question.passage && <strong>{question.prompt}</strong>}
            {speaking && (
              <>
                <button disabled={busy.value} className="site-btn primary"
                  onClick={() => recording.value ? endRecording() : record()}>
                  {recording.value ? <><Square size={15} />{t.value.finish}</> : <><Mic size={15} />{t.value.record}</>}
                </button>
                {audioURL.value && <audio controls src={audioURL.value} />}
                <p className="site-note">{t.value.offline}</p>
              </>
            )}
            {question.choices?.length ? question.choices.map((choice, index) => (
              <label key={index} className="site-row single-choice">
                <input type="radio" name={item.id} value={index} disabled={disabled}
                  checked={item.response === String(index)} onChange={() => { item.response = String(index); }} />
                {choice}
              </label>
            )) : (
              <label className="site-field">
                <textarea rows={5} disabled={disabled} aria-label={t.value.draft} placeholder={t.value.draft}
                  value={item.response} onChange={(event) => { item.response = event.currentTarget.value; }} />
                <span className="site-note">{count.value} {t.value.count} · Workflow</span>
              </label>
            )}
            {feedback()}
            <div className="site-row">{submit()}</div>
          </div>
        </div>
      </div>
    );
  }

  return () => (
    <>
      <div className="site-row single-toolbar">
        <strong>{t.value[skill.value]}</strong>
        <span className="site-pill blue">{attempt.value.generated ? 'Workflow' : t.value.bank}</span>
        <label className="site-field">
          <input placeholder={t.value.question} aria-label={t.value.question} disabled={busy.value}
            maxLength={150} value={attempt.value.topic ?? ''}
            onChange={(event) => { attempt.value.topic = event.currentTarget.value; }} />
        </label>
        <button className="site-btn sm" onClick={() => run('generate')} disabled={busy.value || recording.value}>
          <WandSparkles size={15} />{t.value.generate}
        </button>
        {busy.value && (
          <div role="status" className="site-row">
            <LoaderCircle className="animate-spin" size={16} />{t.value.pending}
            <button className="site-btn sm" onClick={() => request?.abort()}>{t.value.cancel}</button>
          </div>
        )}
      </div>
      {error.value && <p role="alert" className="site-alert error">{error.value}</p>}
      {answer()}
    </>
  );
});
export default Practice;
