import { afterEach, describe, expect, it, vi } from 'vitest';
import { requestSpeech, validLength, type AudioInput } from '../lib/site/speechAudio';

const input: AudioInput = { text: 'What time does the train arrive?', voice: 'nova', speed: 0.75 };
const signal = new AbortController().signal;

describe('Optional cloud speech', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never sends requests without explicit consent or a CSRF token', async () => {
    const fetcher = vi.fn();
    vi.stubGlobal('fetch', fetcher);
    await expect(requestSpeech(input, 'token', signal, () => false)).resolves.toBeNull();
    await expect(requestSpeech(input, null, signal, () => true)).rejects.toThrow();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it('validates the UTF-8 payload size, allowed voice and speed before requesting consent', async () => {
    expect(validLength('文'.repeat(4000))).toBe(true);
    expect(validLength('文'.repeat(4001))).toBe(false);
    const consent = vi.fn(() => true);
    await expect(requestSpeech({ ...input, text: '文'.repeat(4001) }, 'token', signal, consent)).rejects.toThrow();
    await expect(requestSpeech({ ...input, speed: 1.5 }, 'token', signal, consent)).rejects.toThrow();
    await expect(requestSpeech({ ...input, voice: 'other' } as unknown as AudioInput, 'token', signal, consent)).rejects.toThrow();
    expect(consent).not.toHaveBeenCalled();
  });

  it('accepts an MPEG response and transmits only the approved speech fields to the same origin', async () => {
    const fetcher = vi.fn(async () => new Response('test', { headers: { 'Content-Type': 'audio/mpeg' } }));
    vi.stubGlobal('fetch', fetcher);
    const request = { ...input, extra: 'must never be sent' };
    const blob = await requestSpeech(request, 'token', signal, () => true);
    expect(blob?.size).toEqual(4);
    expect(fetcher).toHaveBeenCalledWith('/api/v1/workflows/audio', expect.objectContaining({
      method: 'POST', credentials: 'same-origin', mode: 'same-origin', redirect: 'error',
      headers: expect.objectContaining({ 'X-CSRF-Token': 'token' }), body: JSON.stringify(input),
    }));
  });

  it('discards wrong content types, empty audio, failures, and aborted requests', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response('{}', { headers: { 'Content-Type': 'application/json' } }))
      .mockResolvedValueOnce(new Response('', { headers: { 'Content-Type': 'audio/mpeg' } }))
      .mockResolvedValueOnce(new Response('Unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetcher);
    for (let i = 0; i < 3; i++) {
      await expect(requestSpeech(input, 'token', signal, () => true)).rejects.toThrow();
    }
    await expect(requestSpeech(input, 'token', AbortSignal.abort(), () => true)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledTimes(3);
  });
});
