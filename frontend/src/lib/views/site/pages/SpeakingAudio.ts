import { sessionFetch } from '../../../api/session-fetch';

export async function transcribeClip(clip: Blob, token: string | null, signal: AbortSignal, consent: () => boolean) {
  signal.throwIfAborted();
  if (!token || !clip.size || clip.size > 8 * 1024 * 1024 || !/^audio\/(webm|wav|mp4|ogg)(;|$)/i.test(clip.type))
    throw new Error('Unsupported speech request');
  if (!consent()) return;
  const res = await sessionFetch('/api/v1/workflows/transcribe', {
    method: 'POST',
    mode: 'same-origin',
    credentials: 'same-origin',
    cache: 'no-store',
    redirect: 'error',
    signal,
    headers: { 'Content-Type': clip.type, 'X-CSRF-Token': token, 'X-Audio-Consent': 'transcribe' },
    body: clip,
  });
  if (!res.ok) throw new Error('Speech unavailable');
  const data = await res.json();
  signal.throwIfAborted();
  if (typeof data?.text !== 'string' || !data.text.trim() || data.text.length > 4000)
    throw new Error('Missing transcription');
  return data.text.trim() as string;
}

export function applyFilters(ctx: AudioContext, input: AudioNode, profiles: string[]) {
  let tail = input;
  function filter(type: BiquadFilterType, frequency: number, gain = 0) {
    const node = ctx.createBiquadFilter();
    node.type = type;
    node.frequency.value = frequency;
    node.gain.value = gain;
    node.Q.value = 0.7;
    tail.connect(node);
    tail = node;
  }
  for (const key of profiles.length ? profiles : ['phone']) {
    if (key === 'phone') {
      filter('highpass', 300);
      filter('lowpass', 3400);
      filter('peaking', 1700, 6);
    } else if (key === 'muffled') {
      filter('lowpass', 1100);
    } else if (key === 'radio') {
      filter('highpass', 500);
      filter('lowpass', 2800);
      const shape = ctx.createWaveShaper();
      shape.curve = Float32Array.from({ length: 2048 }, (_, i) => Math.tanh((i / 1023.5 - 1) * 2));
      shape.oversample = '2x';
      tail.connect(shape);
      tail = shape;
    }
  }
  tail.connect(ctx.destination);
}

export function playNoise(ctx: AudioContext, profiles: string[]) {
  const noise = ctx.createBuffer(1, ctx.sampleRate * 3, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;
  const source = ctx.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const bands: Record<string, number> = { pub: 410, canteen: 1250, office: 760, street: 190 };
  const selected = profiles.length ? profiles : ['pub'];
  for (const key of selected) {
    if (!Object.hasOwn(bands, key)) continue;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = bands[key]!;
    const level = ctx.createGain();
    level.gain.value = 0.12 / selected.length;
    source.connect(filter).connect(level).connect(ctx.destination);
  }
  source.start();
}
