import { afterEach, describe, expect, it, vi } from 'vitest';
import { average, evaluating, rowFor, scoreRecording, summaryScores, validScore, type SpeakingTurn } from '../lib/views/site/pages/SpeakingScores';
import { startRecognition, transcriptOf } from '../lib/views/site/pages/SpeakingRecognition';

const { assess } = vi.hoisted(() => ({ assess: vi.fn() }));
vi.mock('../lib/site/pronunciation', () => ({ assessPronunciation: assess }));

const voice = { accuracy: 100, pronunciation: 80, fluency: 50, completeness: 0 };
const candidate = (): SpeakingTurn => ({ role: 'candidate', text: 'An answer', at: 1, promptIndex: 1 });

describe('Speaking recordings', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    assess.mockReset();
  });

  it('associates the clip with the submitted text and only stores the four valid estimates', async () => {
    const turn = candidate();
    const blob = new Blob(['recording'], { type: 'audio/webm' });
    assess.mockResolvedValue({ ...voice, trace: 'discard' });
    const work = scoreRecording(turn, blob);
    expect(evaluating(turn)).toBe(true);
    await work;
    expect(assess).toHaveBeenCalledWith(blob, 'An answer', expect.any(AbortSignal));
    expect(turn.pronunciation).toEqual(voice);
    expect(evaluating(turn)).toBe(false);
    expect(JSON.stringify(turn)).not.toContain('recording');
  });

  it('keeps text intact on failure and excludes unavailable rounds from averages', async () => {
    const turn = candidate();
    assess.mockRejectedValue(new Error('Unavailable'));
    await scoreRecording(turn, new Blob(['audio']));
    expect(turn.text).toBe('An answer');
    expect(turn.pronunciation).toBeNull();
    expect(rowFor(turn)).toEqual({});
    const rows = [turn, candidate(), { ...candidate(), pronunciation: voice }];
    expect(summaryScores(rows)).toMatchObject({ accuracy: 9, pronunciation: 7, fluency: 4.5, completeness: 0 });
    expect(average([undefined])).toBeUndefined();
    expect(validScore({ ...voice, accuracy: 101 })).toBe(false);
    expect(validScore({ ...voice, accuracy: NaN })).toBe(false);
  });

  it('joins the latest recognition list once and selects the configured dialect', async () => {
    const results = [[{ transcript: ' Hello' }], [{ transcript: ' world' }]] as unknown as SpeechRecognitionResultList;
    expect(transcriptOf(results)).toBe('Hello world');
    const engine = { lang: '', start: vi.fn(), stop: vi.fn(), abort: vi.fn(), onresult: vi.fn(), onend: vi.fn() };
    vi.stubGlobal('window', { webkitSpeechRecognition: class { constructor() { return engine; } } });
    const update = vi.fn();
    const capture = startRecognition('en-US', update, vi.fn());
    expect(engine.lang).toBe('en-US');
    engine.onresult({ results });
    engine.onresult({ results });
    expect(update).toHaveBeenLastCalledWith('Hello world');
    const finished = capture?.stop();
    engine.onend();
    await expect(finished).resolves.toBe('Hello world');
    expect(engine.stop).toHaveBeenCalledOnce();
  });

  it('falls back to manual transcription when recognition is unavailable', () => {
    const unavailable = vi.fn();
    vi.stubGlobal('window', {});
    expect(startRecognition('en-GB', vi.fn(), unavailable)).toBeUndefined();
    expect(unavailable).toHaveBeenCalledOnce();
  });
});
