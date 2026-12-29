import { startRecognition, type RecognitionLanguage } from './SpeakingRecognition';

type Options = {
  language?: RecognitionLanguage;
  ready: () => void;
  progress: (elapsed: number, level: number) => void;
  transcript: (text: string) => void;
  recognitionError: () => void;
  processing: () => void;
  complete: (blob: Blob | undefined, text: string) => void;
  failed: () => void;
};

// The analyser is disconnected from the speakers to prevent microphone feedback.
function microphoneLevel(stream: MediaStream) {
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 256;
    const samples = new Uint8Array(analyser.fftSize);
    const source = context.createMediaStreamSource(stream);
    source.connect(analyser);
    void context.resume().catch(() => {});
    return {
      read() {
        analyser.getByteTimeDomainData(samples);
        const mean = samples.reduce((sum, value) => sum + (value - 128) ** 2, 0) / samples.length;
        return Math.min(1, Math.sqrt(mean) / 38);
      },
      close() { source.disconnect(); analyser.disconnect(); void context?.close().catch(() => {}); },
    };
  } catch {
    void context?.close().catch(() => {});
    return;
  }
}

export function captureAnswer(options: Options) {
  let recorder: MediaRecorder | undefined;
  let stream: MediaStream | undefined;
  let recognition: ReturnType<typeof startRecognition>;
  let analyser: ReturnType<typeof microphoneLevel>;
  let timer: ReturnType<typeof setInterval> | undefined;
  let closed = false;
  let stopping = false;
  const chunks: Blob[] = [];

  function release() {
    clearInterval(timer);
    stream?.getTracks().forEach((track) => track.stop());
    analyser?.close();
    analyser = undefined;
  }

  function abort() {
    if (closed) return;
    closed = true;
    recognition?.abort();
    if (recorder?.state === 'recording') recorder.stop();
    release();
  }

  function fail() {
    if (closed) return;
    abort();
    options.failed();
  }

  async function finish() {
    if (closed || stopping) return;
    stopping = true;
    options.processing();
    const finalText = recognition?.stop();
    if (recorder?.state === 'recording') recorder.stop();
    release();
    // The final dataavailable always precedes the recorder's stop event.
    await stopped;
    const transcript = await finalText;
    if (closed) return;
    closed = true;
    const blob = chunks.length ? new Blob(chunks, { type: chunks[0]!.type || recorder?.mimeType }) : undefined;
    options.complete(blob, transcript ?? '');
  }

  let stopped = Promise.resolve();
  async function start() {
    try {
      const input = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (closed) { input.getTracks().forEach((track) => track.stop()); return; }
      stream = input;
      const device = new MediaRecorder(input);
      recorder = device;
      stopped = new Promise<void>((resolve) => {
        device.onstop = () => { resolve(); void finish(); };
      });
      device.ondataavailable = (event) => { if (event.data.size && !closed) chunks.push(event.data); };
      device.onerror = fail;
      device.start();
      options.ready();
      if (options.language) recognition = startRecognition(options.language, options.transcript, options.recognitionError);
      analyser = microphoneLevel(input);
      const started = Date.now();
      timer = setInterval(() => {
        const elapsed = Date.now() - started;
        options.progress(elapsed, analyser?.read() ?? 0);
        if (elapsed >= 120000) void finish();
      }, 120);
    } catch { fail(); }
  }

  void start();
  return {
    stop() {
      if (recorder) void finish();
      else { abort(); options.complete(undefined, ''); }
    },
    abort,
  };
}
