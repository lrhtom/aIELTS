import * as View from '../../react/view';
import './Practice.css';
import { onDestroy } from '../../react/view';
import { AudioLines, Check, LoaderCircle, Mic, Square, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { teacherText as t } from '../../i18n/teacher';
import { attempt as newAttempt, repeatAttempt, type Attempt, type Skill } from './study';
import { generate, assess, checkLocalAnswer } from './transport';
type ViewProps = {
  skill: Skill;
  attempt: Attempt;
  exam?: boolean;
  replace?: (next: Attempt) => void;
};
const Practice = View.component<ViewProps>(function Practice(__input) {
  const skill = View.prop(__input, 'skill');
  const attempt = View.prop(__input, 'attempt');
  const exam = View.prop(__input, 'exam', () => false);
  const replace = View.prop(__input, 'replace');
  const error = View.state('');
  const busy = View.state(false);
  const playing = View.state(false);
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

  function play() {
    error.value = '';
    if (!window.speechSynthesis) {
      error.value = t.value.failed;
      return;
    }
    if (playing.value) {
      speechSynthesis.cancel();
      playing.value = false;
      return;
    }
    const speech = new SpeechSynthesisUtterance(exercise.value.passage);
    speech.lang = 'en-GB';
    speech.onend = () => (playing.value = false);
    speech.onerror = () => {
      if (playing.value) error.value = t.value.failed;
      playing.value = false;
    };
    playing.value = true;
    speechSynthesis.speak(speech);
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
        if (playing.value) play();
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
    if (playing.value) speechSynthesis.cancel();
  });
  return () => (
    <section className={View.classes(!exam.value && 'study-page', 'view-practice')}>
      {!exam.value ? (
        <>
          <h1 className="view-practice">
            {t.value[skill.value]}
            <small className="view-practice">{attempt.value.generated ? 'Workflow' : t.value.bank}</small>
          </h1>
          <div className={View.classes('study-row', 'view-practice')}>
            <input
              placeholder={t.value.question}
              aria-label={t.value.question}
              disabled={busy.value}
              maxLength={150}
              className="view-practice"
              value={attempt.value.topic ?? ''}
              onInput={(__event) => {
                attempt.value.topic = View.inputValue(__event.currentTarget, attempt.value.topic);
              }}
            />
            <button
              onClick={() => run('generate')}
              disabled={busy.value || recording.value}
              className={View.classes('stroke', 'view-practice')}
            >
              <WandSparkles />
              {t.value.generate}
            </button>
          </div>
          {busy.value ? (
            <div role="status" className={View.classes('study-row', 'view-practice')}>
              <LoaderCircle className="animate-spin" />
              {'Workflow · '}
              {t.value.pending}{' '}
              <button onClick={() => request?.abort()} className={View.classes('stroke', 'view-practice')}>
                {t.value.cancel}
              </button>
            </div>
          ) : null}
        </>
      ) : null}
      {error.value ? (
        <p role="alert" className={View.classes('warning', 'view-practice')}>
          {error.value}
        </p>
      ) : null}
      <article className="view-practice">
        {skill.value === 'listening' ? (
          <>
            <button onClick={play} className={View.classes('stroke', 'view-practice')}>
              <AudioLines />
              {playing.value ? t.value.stop : t.value.audio}
            </button>
            {!exam.value ? (
              <View.Fragment key={View.keyFor(exercise.value)}>
                {
                  <details className="view-practice">
                    <summary className="view-practice">{t.value.transcript}</summary>
                    {exercise.value.passage}
                  </details>
                }
              </View.Fragment>
            ) : null}
          </>
        ) : (
          <>
            {exercise.value.passage ? (
              <p className={View.classes('passage', 'view-practice')}>{exercise.value.passage}</p>
            ) : null}
          </>
        )}
        <h2 className="view-practice">{exercise.value.prompt}</h2>
        {exercise.value.table ? (
          <table className="view-practice">
            {View.items(exercise.value.table).map((row, i) => (
              <View.Fragment key={View.keyFor(i)}>
                {
                  <tbody className="view-practice">
                    <tr className="view-practice">
                      {View.items(row).map((cell, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <>
                              {i === 0 ? (
                                <th className="view-practice">{cell}</th>
                              ) : (
                                <td className="view-practice">{cell}</td>
                              )}
                            </>
                          }
                        </View.Fragment>
                      ))}
                    </tr>
                  </tbody>
                }
              </View.Fragment>
            ))}
          </table>
        ) : null}
        {skill.value === 'speaking' ? (
          <>
            <button
              disabled={busy.value}
              onClick={() => (recording.value ? endRecording() : record())}
              className={View.classes('stroke', 'view-practice')}
            >
              {recording.value ? (
                <>
                  <Square />
                  {t.value.finish}
                </>
              ) : (
                <>
                  <Mic />
                  {t.value.record}
                </>
              )}
            </button>
            {audioURL.value ? <audio controls={true} src={audioURL.value} className="view-practice" /> : null}
            <p className={View.classes('muted', 'view-practice')}>
              {exam.value ? t.value.recordingHint : t.value.offline}
            </p>
          </>
        ) : null}
        {exercise.value.choices ? (
          <>
            {View.items(exercise.value.choices).map((choice, index) => (
              <View.Fragment key={View.keyFor(index)}>
                {
                  <label className={View.classes('choice', 'view-practice')}>
                    <input
                      type="radio"
                      name={attempt.value.id}
                      value={String(index)}
                      disabled={busy.value || !!attempt.value.feedback}
                      className="view-practice"
                      checked={attempt.value.response === String(index)}
                      onChange={(__event) => {
                        attempt.value.response = String(index);
                      }}
                    />{' '}
                    {choice}
                  </label>
                }
              </View.Fragment>
            ))}
            {!exam.value && !attempt.value.feedback ? (
              <button
                disabled={!attempt.value.response || busy.value}
                onClick={() => (attempt.value.feedback = checkLocalAnswer(exercise.value, attempt.value.response))}
                className={View.classes('solid', 'view-practice')}
              >
                <Check />
                {t.value.check}
              </button>
            ) : (
              <>
                {!exam.value ? (
                  <p className="view-practice">
                    <strong className="view-practice">
                      {attempt.value.feedback === 'correct' ? t.value.correct : t.value.wrong}
                    </strong>
                    {' · '}
                    {exercise.value.explanation}
                  </p>
                ) : null}
              </>
            )}
          </>
        ) : (
          <>
            <textarea
              rows={skill.value === 'writing' ? 10 : 5}
              disabled={busy.value || !!attempt.value.feedback}
              onInput={(__event) => {
                attempt.value.response = View.inputValue(__event.currentTarget, attempt.value.response);
                (() => (attempt.value.feedback = ''))?.();
              }}
              placeholder={t.value.draft}
              aria-label={t.value.draft}
              className="view-practice"
              value={attempt.value.response ?? ''}
            />
            <div className={View.classes('study-row', 'view-practice')}>
              {!exam.value && !attempt.value.feedback ? (
                <button
                  disabled={busy.value || recording.value || !attempt.value.response.trim()}
                  onClick={() => run('assess')}
                  className={View.classes('solid', 'view-practice')}
                >
                  {t.value.assess}
                </button>
              ) : null}
              <span className={View.classes('muted', 'view-practice')}>
                {count.value} {t.value.count}
                {exam.value ? '' : ' · Workflow'}
              </span>
            </div>
            {attempt.value.feedback ? (
              <>
                <h2 className="view-practice">{t.value.feedback}</h2>
                <p className={View.classes('text-body', 'view-practice')}>{attempt.value.feedback}</p>
              </>
            ) : null}
          </>
        )}
        {!exam.value && attempt.value.feedback ? (
          <button
            disabled={busy.value || recording.value}
            onClick={() => replace.value?.(repeatAttempt(attempt.value))}
            className={View.classes('stroke', 'view-practice')}
          >
            {t.value.reset}
          </button>
        ) : null}
      </article>
    </section>
  );
});
export default Practice;
