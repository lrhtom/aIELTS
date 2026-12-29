import * as View from '../../react/view';
import './SpeechAudio.css';
import { onDestroy, tick } from '../../react/view';
import AudioLines from 'lucide-react/icons/audio-lines';
import Square from 'lucide-react/icons/square';
import { apiClient } from '../../api';
import { authStore } from '../../auth';
import { siteText as s } from '../../i18n/site';
import { speechText as t } from '../../i18n/speechAudio';
import { requestSpeech, validLength, type SpeechVoice } from '../../site/speechAudio';
import type { ExaminerMotion } from '../../examiner/ExaminerMotion';
type ViewProps = {
  text: string;
  voice: SpeechVoice;
  compact: boolean;
  useBrowser: () => void;
  motion?: ExaminerMotion;
  onStart?: () => void;
  onFinished?: () => void;
};
const SpeechAudio = View.component<ViewProps>(function SpeechAudio(__input) {
  const text = View.prop(__input, 'text');
  const voice = View.prop(__input, 'voice');
  const compact = View.prop(__input, 'compact');
  const useBrowser = View.prop(__input, 'useBrowser');
  const motion = View.prop(__input, 'motion');
  const onFinished = View.prop(__input, 'onFinished');
  const onStart = View.prop(__input, 'onStart');

  const speed = View.state(1);
  const loading = View.state(false);
  const error = View.state('');
  const url = View.state('');
  const player = View.state<HTMLAudioElement>();
  let request: AbortController | undefined;
  const problem = View.computed(() =>
    !authStore.value.user ? t.value.login : !validLength(text.value) ? t.value.long : error.value,
  );

  function release() {
    motion.value?.talk(false);
    request?.abort();
    player.value?.pause();
    if (url.value) URL.revokeObjectURL(url.value);
    url.value = '';
    loading.value = false;
  }

  function reset() {
    release();
    error.value = '';
  }

  async function generate() {
    const account = authStore.value.user?.id;
    const token = apiClient.getCsrfToken();
    if (!account || !token) {
      error.value = t.value.login;
      return;
    }
    if (loading.value || url.value || !validLength(text.value)) return;
    loading.value = true;
    error.value = '';
    const controller = new AbortController();
    request = controller;
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(90000)]);
    try {
      const blob = await requestSpeech(
        { text: text.value, voice: voice.value, speed: speed.value },
        token,
        signal,
        () => window.confirm(t.value.consent),
      );
      if (!blob || controller.signal.aborted || authStore.value.user?.id !== account) return;
      url.value = URL.createObjectURL(blob);
      await tick();
      // Browsers may require a second user gesture after the network round trip.
      if (!controller.signal.aborted) await player.value?.play().catch(() => {});
    } catch {
      if (!controller.signal.aborted) error.value = t.value.failure;
    } finally {
      if (request === controller) loading.value = false;
    }
  }

  onDestroy(release);
  return () => (
    <>
      <select
        aria-label={s.value.audioSpeed}
        value={speed.value}
        onChange={(event) => {
          reset();
          speed.value = Number(event.currentTarget.value);
        }}
        className="view-speechaudio"
      >
        {View.items([0.75, 1, 1.25]).map((value, __index) => (
          <View.Fragment key={View.keyFor(__index)}>
            {
              <option value={value} className="view-speechaudio">
                {value}
                {'×'}
              </option>
            }
          </View.Fragment>
        ))}
      </select>
      {url.value ? (
        <audio
          onPlaying={() => { motion.value?.talk(true); onStart.value?.(); }}
          onWaiting={() => motion.value?.talk(false)}
          onPause={() => motion.value?.talk(false)}
          onEnded={() => { motion.value?.talk(false); onFinished.value?.(); }}
          onTimeUpdate={(event) => {
            const { currentTime, duration } = event.currentTarget;
            motion.value?.progress(text.value, currentTime, duration);
          }}
          controls={true}
          src={url.value}
          aria-label={compact.value ? t.value.prompt : s.value.playAudio}
          onError={() => {
            release();
            error.value = t.value.failure;
          }}
          className="view-speechaudio"
          ref={View.refFor(__input, 'player', (__node) => {
            player.value = __node;
          })}
        />
      ) : (
        <>
          {loading.value ? (
            <>
              <span role="status" className="view-speechaudio">
                {t.value.loading}
              </span>
              <button onClick={reset} className={View.classes('site-btn sm', 'view-speechaudio')}>
                <Square size={13} />
                {s.value.cancel}
              </button>
            </>
          ) : (
            <>
              {authStore.value.user && validLength(text.value) ? (
                <button onClick={generate} className={View.classes('site-btn primary sm', 'view-speechaudio')}>
                  <AudioLines size={14} />
                  {compact.value ? t.value.prompt : s.value.playAudio}
                </button>
              ) : null}
            </>
          )}
        </>
      )}
      {problem.value ? (
        <>
          <p role="status" className={View.classes('site-alert', 'view-speechaudio')}>
            {problem.value}
          </p>
          <button onClick={useBrowser.value} className={View.classes('site-btn sm', 'view-speechaudio')}>
            {t.value.local}
          </button>
        </>
      ) : null}
    </>
  );
});
export default SpeechAudio;
