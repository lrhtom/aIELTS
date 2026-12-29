import * as View from '../../react/view';
import { tick } from '../../react/view';
import { teacherText as t } from '../../i18n/teacher';

export function createTutorOutput(notify: (message: string) => void) {
  let feed: HTMLDivElement | null = null;
  const speaking = View.state(false);
  const live = View.state('');
  let frame = 0;
  let buffered = '';

  function clearStream() {
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    buffered = live.value = '';
  }

  function nearBottom() {
    return feed && feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
  }

  // The harness supplies the full text so far. Parse at most once per frame,
  // even when many small model chunks arrive in the same browser task.
  function showStream(value: string) {
    buffered = value;
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const follow = nearBottom();
      live.value = buffered;
      if (follow) void scrollDown();
    });
  }
  function read(text: string) {
    if (!window.speechSynthesis) {
      notify(t.value.failed);
      return;
    }
    if (speaking.value) {
      speaking.value = false;
      speechSynthesis.cancel();
      return;
    }
    const speech = new SpeechSynthesisUtterance(text);
    speech.lang = /[\u4E00-\u9FFF]/.test(text) ? 'zh-CN' : 'en-GB';
    speech.onerror = () => {
      if (speaking.value) notify(t.value.failed);
      speaking.value = false;
    };
    speech.onend = () => (speaking.value = false);
    speaking.value = true;
    speechSynthesis.speak(speech);
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      notify(t.value.copied);
    } catch {
      notify(t.value.failed);
    }
  }
  async function scrollDown() {
    await tick();
    if (feed) feed.scrollTop = feed.scrollHeight;
  }

  function stopSpeech() {
    if (!speaking.value) return;
    speaking.value = false;
    speechSynthesis.cancel();
  }
  return {
    speaking,
    read,
    stopSpeech,
    copy,
    live,
    showStream,
    clearStream,
    nearBottom,
    scrollDown,
    bindFeed(node: HTMLDivElement | null) {
      feed = node;
    },
    scrollToStart() {
      if (feed) feed.scrollTop = 0;
    },
  };
}
