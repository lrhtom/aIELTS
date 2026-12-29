import { describe, it, expect, vi, afterEach } from 'vitest';
import {
  appendAnswer,
  openPrompt,
  oralConfig,
  partReports,
  scenarioResult,
  scenarioValid,
  type PartSession,
} from '../lib/views/site/pages/SpeakingSession';
import { applyFilters, transcribeClip } from '../lib/views/site/pages/SpeakingAudio';
import { copyReport, downloadReport, reportImage } from '../lib/views/site/pages/SpeakingImage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Speaking practice', () => {
  it('separates exam parts, identifies omissions and invalidates only affected assessments', () => {
    const session: PartSession = {
      id: 's',
      mode: 'exam',
      part: 'full',
      scenario: '',
      modifiers: {},
      voiceOnly: false,
      showSubtitles: true,
      prompts: ['Part 1 · Home?', 'Part 2 · A park', 'Part 3 · Green spaces?'],
      turns: [],
      transcriptNotes: 'In the city.',
      feedback: 'old',
      createdAt: 1,
      source: 'local',
      partFeedback: { part1: 'old', part2: 'old', part3: 'existing' },
    };
    appendAnswer(session);
    session.transcriptNotes = 'The park is quiet.';
    appendAnswer(session, 73400);
    expect(oralConfig(session)).toEqual({
      part: 'full',
      summary: true,
      unanswered: [3],
      recordedSeconds: [{ question: 2, seconds: 73 }],
    });
    expect(oralConfig(session, undefined, 'part1')).toEqual({ part: 'part1', summary: true, unanswered: [], recordedSeconds: [] });
    expect(oralConfig(session, session.turns.find((turn) => turn.role === 'candidate'))?.summary).toBe(false);
    expect(partReports(session).map((r) => r.answer)).toEqual(['#1 In the city.', '#2 The park is quiet.', '']);
    expect(session.feedback).toBe('');
    expect(session.partFeedback).toEqual({ part3: 'existing' });
    session.part = 'part2';
    session.continuedPart3 = true;
    session.prompts = ['A park', 'Part 3 · Green spaces?'];
    openPrompt(session, 1);
    expect(oralConfig(session, session.turns.find((turn) => turn.role === 'candidate'))?.summary).toBe(false);
    expect(partReports(session).map((r) => r.part)).toEqual(['part2', 'part3']);
  });

  it('fails closed on invalid scenarios and malformed moderation responses', () => {
    expect(scenarioValid('!!!')).toBe(false);
    expect(scenarioValid('机场值机')).toBe(true);
    expect(scenarioResult({ prompt: 'ALLOW' })).toBeNull();
    expect(scenarioResult({ prompt: 'maybe', passage: 'Hi' })).toBeNull();
    expect(scenarioResult({ prompt: 'BLOCK', passage: 'Unsafe' })).toEqual({ allowed: false, message: 'Unsafe' });
    expect(scenarioResult({ prompt: 'ALLOW', passage: 'Welcome' })).toEqual({ allowed: true, message: 'Welcome' });
  });

  it('uploads only this clip with consent and rejects empty recognition results', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const blob = new Blob(['recording'], { type: 'audio/webm;codecs=opus' });
    const signal = new AbortController().signal;
    await expect(transcribeClip(blob, 'csrf', signal, () => false)).resolves.toBeUndefined();
    await expect(transcribeClip(blob, null, signal, () => true)).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
    fetch.mockResolvedValueOnce(Response.json({ text: ' A test. ' }));
    await expect(transcribeClip(blob, 'csrf', signal, () => true)).resolves.toBe('A test.');
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/workflows/transcribe',
      expect.objectContaining({
        body: blob,
        redirect: 'error',
        mode: 'same-origin',
        headers: expect.objectContaining({ 'X-Audio-Consent': 'transcribe', 'X-CSRF-Token': 'csrf' }),
      }),
    );
    fetch.mockResolvedValueOnce(Response.json({ text: ' ' }));
    await expect(transcribeClip(blob, 'csrf', signal, () => true)).rejects.toThrow();
  });

  it('chains the selected audio profiles and routes output to speakers', () => {
    const nodes: { frequency: { value: number } }[] = [];
    const connect = vi.fn();
    const shape = { connect, curve: undefined };
    const ctx = {
      destination: {},
      createBiquadFilter() {
        const filter = { frequency: { value: 0 }, gain: {}, Q: {}, connect };
        nodes.push(filter);
        return filter;
      },
      createWaveShaper: () => shape,
    };
    applyFilters(ctx as unknown as AudioContext, { connect } as unknown as AudioNode, ['phone', 'muffled', 'radio']);
    expect(nodes.map((node) => node.frequency.value)).toEqual([300, 3400, 1700, 1100, 500, 2800]);
    expect(shape.curve).toBeInstanceOf(Float32Array);
    expect(connect).toHaveBeenLastCalledWith(ctx.destination);
  });

  it('retains PNG download after a clipboard denial', async () => {
    const click = vi.fn();
    const fillText = vi.fn();
    vi.stubGlobal('document', {
      createElement: (tag: string) =>
        tag === 'a'
          ? { click }
          : {
              getContext: () => ({ fillText, fillRect: vi.fn(), measureText: () => ({ width: 20 }) }),
              toBlob: (cb: (blob: Blob) => void, type: string) => cb(new Blob(['image'], { type })),
            },
    });
    vi.stubGlobal('navigator', { clipboard: { write: vi.fn().mockRejectedValue(new Error('Denied')) } });
    vi.stubGlobal('ClipboardItem', class {});
    const image = reportImage('Report', [{ heading: 'Part 1', lines: ['Advice'] }]);
    await expect(copyReport(image)).resolves.toBe(false);
    expect(fillText.mock.calls.map((c) => c[0])).toEqual(['Report', 'Part 1', 'Advice']);
    expect((await image).type).toBe('image/png');
    downloadReport(await image, 'report.png');
    expect(click).toHaveBeenCalledOnce();
  });
});
