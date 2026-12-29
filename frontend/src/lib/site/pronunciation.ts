export interface PronunciationScores {
  pronunciation: number;
  accuracy: number;
  fluency: number;
  completeness: number;
}

// Run each request in its own cancellable worker. Termination frees the large
// WASM heap and keeps recordings out of the server and other sessions.
export async function assessPronunciation(blob: Blob, transcript: string, signal: AbortSignal): Promise<PronunciationScores> {
  signal.throwIfAborted();
  if (!transcript.trim() || !blob.size) throw new Error('Missing speech');
  const context = new AudioContext({ sampleRate: 16000 });
  let samples: Float32Array;
  try {
    const audio = await context.decodeAudioData(await blob.arrayBuffer());
    if (audio.sampleRate !== 16000 || audio.duration < 0.35 || audio.duration > 300) throw new Error('Unsupported audio');
    samples = new Float32Array(audio.getChannelData(0));
  } finally {
    await context.close();
  }
  signal.throwIfAborted();
  const worker = new Worker(new URL('./pronunciation.worker.ts', import.meta.url), { type: 'module' });
  let abort: () => void = () => {};
  try {
    return await new Promise<PronunciationScores>((resolve, reject) => {
      abort = () => reject(signal.reason);
      signal.addEventListener('abort', abort, { once: true });
      worker.onerror = () => reject(new Error('Speech worker unavailable'));
      worker.onmessage = ({data}) => data.error ? reject(new Error(data.error)) : resolve(data);
      worker.postMessage({ samples, transcript }, [samples.buffer]);
    });
  } finally {
    signal.removeEventListener('abort', abort);
    worker.terminate();
  }
}
