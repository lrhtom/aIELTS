import { afterEach, describe, expect, it, vi } from 'vitest';
import { selectPrompts, loadTopics } from '../lib/site/catalog';
import { applyFollowUp, appendAnswer, followUpTarget, oralReport, partAt, targetList, type PartSession } from '../lib/views/site/pages/SpeakingSession';
import { counts, createOralRun, generateInterview, readQuestions } from '../lib/site/speakingWorkflow';

const { request, owner } = vi.hoisted(() => ({ request: vi.fn(), owner: { id: 'tester' } }));
vi.mock('../lib/site/workflows', () => ({ runDeterministicWorkflow: request }));
vi.mock('../lib/auth', () => ({ authStore: {value: {user: owner}} }));
vi.mock('../lib/api', () => ({ apiClient: {getCsrfToken: () => null} }));

afterEach(() => { vi.resetAllMocks(); owner.id = 'tester'; });
const topic = 'A place';
const settings = {part: 'full' as const, topic: 'Travel', targetWords: ['journey']};
const questions = (part: keyof typeof counts) =>
  Array.from({length: counts[part]}, (_, i) => ({ topic, question: part + ' ' + i }));

describe('speaking options', () => {
  it('matches the source bank layout, pins a selected topic, and limits long discussions', async () => {
    const topics = await loadTopics();
    const elective = topics.find((t) => t.part === 1 && t.title === 'Staying at Home')!;
    const first = selectPrompts(topics, 'part1', elective.id);
    expect(first[0]).toContain('full name');
    expect(first).toContain(elective.questions[0]);
    expect(first.length).toBeLessThanOrEqual(13);
    expect(first.length).toBeGreaterThanOrEqual(10);
    const discussion = topics.find((entry) => entry.part === 3 && entry.questions.length > 6)!;
    const cue = topics.find((entry) => entry.part === 2 && entry.title === discussion.title)!;
    const paper = selectPrompts(topics, 'full', cue.id);
    expect(paper.filter((line) => line.startsWith('Part 2 · '))).toHaveLength(1);
    expect(paper.find((line) => line.startsWith('Part 2 · '))).toContain('You should say:');
    expect(paper.filter((line) => line.startsWith('Part 3 · '))).toHaveLength(6);
    expect(paper.at(-1)).toContain(discussion.questions[5]);
    expect(selectPrompts(topics, 'part3', discussion.id)).toEqual(discussion.questions.slice(0, 6));
  });

  it('reuses completed parts and the same slot after interruption', async () => {
    const job = createOralRun(owner.id, settings);
    const signal = new AbortController().signal;
    const run = () => generateInterview(settings, job, signal, vi.fn(), vi.fn());
    request.mockResolvedValueOnce({ok:true, data: questions('part1')})
      .mockResolvedValueOnce({ok:false})
      .mockResolvedValueOnce({ok:true, data: questions('part2')})
      .mockResolvedValueOnce({ok:true, data: questions('part3')});
    await expect(run()).rejects.toThrow();
    expect(job.parts.part1).toHaveLength(10);
    expect(createOralRun(owner.id, settings, job)).toBe(job);
    const result = await run();
    expect(result.prompts).toHaveLength(17);
    expect(result.cueTopic).toBe(topic);
    expect(request.mock.calls.map(([value]) => value.input.config.mode)).toEqual(['part1','part2','part2','part3']);
    expect(request.mock.calls[1]![0].jobId).toBe(request.mock.calls[2]![0].jobId);
    expect(request.mock.calls[3]![0].input.config).toMatchObject({part2Topic:topic, targetWords:['journey'], questionCount:6});
    expect(createOralRun(owner.id, {...settings, topic: 'Music'}, job).parts).toEqual({});
  });

  it('rejects malformed or incomplete sets and stops before a cancelled or cross-account operation', async () => {
    expect(readQuestions({questions:questions('part2')}, 'part1')).toBeNull();
    expect(readQuestions({questions:[{topic, question:'  '}]}, 'part2')).toBeNull();
    expect(readQuestions({questions:questions('part3')}, 'part3')).toHaveLength(6);
    const job = createOralRun(owner.id, settings);
    await expect(generateInterview(settings, job, AbortSignal.abort(), vi.fn(), vi.fn())).rejects.toThrow();
    owner.id = 'other';
    await expect(generateInterview(settings, job, new AbortController().signal, vi.fn(), vi.fn())).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });

  it('adapts only an unanswered next Part 1 prompt, preserving the cue and feedback', () => {
    const session: PartSession = {
      id:'s', mode:'exam', part:'full', scenario:'', modifiers:{}, voiceOnly:false, showSubtitles:true,
      prompts:['Part 1 · Home?', 'Part 1 · Why?', 'Part 2 · Travel'], turns:[], transcriptNotes:'A small town.',
      feedback:'', createdAt:1, source:'local', partFeedback:{part1:'stale', part2:'valid'},
    };
    appendAnswer(session);
    expect(followUpTarget(session)).toBe(0);
    applyFollowUp(session, 0, 'How small?');
    expect(session.prompts).toEqual(['Part 1 · Home?', 'Part 1 · How small?', 'Part 2 · Travel']);
    expect(session.partFeedback).toEqual({part2:'valid'});
    expect(session.turns.at(-1)?.text).toBe(session.prompts[1]);
    session.transcriptNotes = 'Just 500 people.';
    appendAnswer(session);
    expect(followUpTarget(session)).toBeUndefined();
    expect(partAt(session,2)).toBe('part2');
  });

  it('accepts bilingual word lists and displays supplemental scores without changing the five-band average', () => {
    expect(targetList('forest - 森林；林地\njourney - 旅程\nforest')).toEqual(['forest','journey']);
    const report = oralReport(JSON.stringify({grammar:6,vocab:6,depth:6,relevance:6,coherence:6,advice:'Try again',
      are_a:0,are_r_score:7,are_e:10,corrected_text:'I travelled.',length_feedback:'Add detail.'}));
    expect(report.band).toBe(6);
    expect(report.details).toHaveLength(4);
    expect(report.details[0]).toContain('0.0');
    expect(report.details.join(' ')).toContain('I travelled.');
  });
});
