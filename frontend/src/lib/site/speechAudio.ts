import { sessionFetch } from '../api/session-fetch';
export const voices = ['alloy', 'nova', 'onyx'] as const;
export type SpeechVoice = typeof voices[number];

export type AudioInput = { text: string; voice: SpeechVoice; speed: number };

export function validLength(text: string) {
  return Boolean(text.trim()) && new TextEncoder().encode(text).length <= 12000;
}

// The consent callback belongs to this specific text and voice. No background prefetching.
export async function requestSpeech(input: AudioInput, csrfToken: string | null,
  signal: AbortSignal, consent: () => boolean): Promise<Blob | null> {
  if (!csrfToken || !validLength(input.text) || !voices.includes(input.voice) ||
    !Number.isFinite(input.speed) || input.speed < 0.75 || input.speed > 1.25) {
    throw new Error('Invalid speech request');
  }
  signal.throwIfAborted();
  if (!consent()) return null;
  const response = await sessionFetch('/api/v1/workflows/audio', {
    method: 'POST', mode: 'same-origin', credentials: 'same-origin', cache: 'no-store',
    redirect: 'error', signal, headers: {
      Accept: 'audio/mpeg', 'Content-Type': 'application/json', 'X-CSRF-Token': csrfToken,
    },
    body: JSON.stringify({ text: input.text, voice: input.voice, speed: input.speed }),
  });
  const mime = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase();
  if (!response.ok || mime !== 'audio/mpeg') throw new Error('Speech unavailable');
  const blob = await response.blob();
  signal.throwIfAborted();
  if (!blob.size) throw new Error('Speech unavailable');
  return blob;
}
