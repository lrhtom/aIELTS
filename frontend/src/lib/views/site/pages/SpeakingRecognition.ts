export type RecognitionLanguage = 'en-GB' | 'en-US';

type NativeRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: { results: SpeechRecognitionResultList }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
};

type RecognitionConstructor = new () => NativeRecognition;

export function recognitionConstructor(): RecognitionConstructor | undefined {
  if (typeof window === 'undefined') return;
  const browser = window as Window & {
    SpeechRecognition?: RecognitionConstructor;
    webkitSpeechRecognition?: RecognitionConstructor;
  };
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

// Native result lists include prior final segments and a replaceable interim tail.
export function transcriptOf(results: SpeechRecognitionResultList) {
  return Array.from(results, (result) => result[0]?.transcript.trim() ?? '').filter(Boolean).join(' ');
}

export function startRecognition(language: RecognitionLanguage, changed: (text: string) => void, failed: () => void) {
  const Constructor = recognitionConstructor();
  if (!Constructor) { failed(); return; }
  try {
    const engine = new Constructor();
    engine.lang = language;
    engine.continuous = true;
    engine.interimResults = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ended = false;
    let transcript = '';
    let resolve!: (text: string) => void;
    const completion = new Promise<string>((done) => { resolve = done; });

    function finish() {
      if (ended) return;
      ended = true;
      clearTimeout(timer);
      engine.onresult = engine.onerror = engine.onend = null;
      resolve(transcript);
    }

    function abort() {
      if (ended) return;
      finish();
      try { engine.abort(); } catch { /* Already stopped. */ }
    }

    engine.onresult = (event) => {
      transcript = transcriptOf(event.results);
      changed(transcript);
    };
    engine.onerror = () => { failed(); abort(); };
    engine.onend = finish;
    engine.start();

    return {
      abort,
      stop() {
        if (!ended) {
          timer = setTimeout(abort, 1500);
          try { engine.stop(); } catch { abort(); }
        }
        return completion;
      },
    };
  } catch {
    failed();
    return;
  }
}
