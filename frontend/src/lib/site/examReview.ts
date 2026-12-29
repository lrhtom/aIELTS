import { copyPractice } from './bank';
import { papers, startPaper, type PaperSkill } from './papers';
import { SAMPLE_LISTENING_SECTIONS, SAMPLE_READING_PASSAGES } from './seed';
import type { ExtendedSiteState, ListeningQuestion, ReadingSubQuestion } from './types';

// Copy each practice so that resuming one attempt cannot overwrite an earlier submission.
export function samplePractice(ext: ExtendedSiteState, skill: PaperSkill) {
  const config = skill === 'reading' ? ext.readingConfig : ext.listeningConfig;
  if (config.mode === 'full' && config.fullScope !== 'single') {
    const path = startPaper(ext, skill);
    const parts = skill === 'reading' ? ext.readingPassages : ext.listeningSections;
    for (const part of parts.slice(0, papers[skill].parts.length)) part.customName = config.customName?.trim();
    return path;
  }

  if ('questionType' in config) {
    const passage = config.mode === 'full' ? papers.reading.parts[config.passageNum - 1]
      : SAMPLE_READING_PASSAGES.find((item) => item.questions.some((q) => q.type === config.questionType));
    if (!passage) return null;
    const copy = copyPractice(passage);
    copy.customName = config.customName?.trim();
    if (config.mode === 'single') copy.questions = copy.questions.filter((q) => q.type === config.questionType);
    ext.readingPassages.unshift(copy);
    return '/reading?bankId=' + copy.id;
  }

  const section = config.mode === 'full' ? papers.listening.parts[(config.sectionNum ?? 1) - 1]
    : [...SAMPLE_LISTENING_SECTIONS, ...papers.listening.parts]
      .find((item) => item.questions.some((q) => q.type === config.practiceType));
  if (!section) return null;
  const copy = copyPractice(section);
  copy.customName = config.customName?.trim();
  if (config.mode === 'single') {
    copy.questions = copy.questions.filter((q) => q.type === config.practiceType);
    if (config.practiceType !== 'form') delete copy.formRows;
    if (config.practiceType !== 'map') delete copy.mapLabels;
  }
  ext.listeningSections.unshift(copy);
  return '/listening?bankId=' + copy.id;
}

function normalize(value: string) {
  return value.normalize('NFKC').trim().toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ');
}

const numbers = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty'.split(' ');
const tens = 'zero ten twenty thirty forty fifty sixty seventy eighty ninety'.split(' ');
function spokenNumbers(answer: string) {
  return answer.replace(/\b(0|[1-9]\d*|1000)\b/g, (token) => {
    const n = Number(token);
    if (n === 1000) return 'thousand';
    if (n === 100) return 'hundred';
    if (n < numbers.length) return numbers[n]!;
    return n < 100 && n % 10 === 0 ? tens[n / 10]! : token;
  });
}

export function matchesAnswer(question: ReadingSubQuestion | ListeningQuestion, userAnswer = '', skill?: string) {
  const answer = normalize(userAnswer);
  if (!answer || !question.answer) return false;
  const expected = normalize(question.answer);
  if (expected === answer) return true;
  if (question.options?.length) {
    const choice = question.options.findIndex((option) => normalize(option) === answer);
    if (choice < 0) return false;
    const label = answer.match(/^([a-z]|[ivx]+)\s*[.):]\s+/)?.[1];
    if (label) return expected === label || expected === answer.slice(answer.indexOf(' ') + 1);
    return !question.options.some((option) => normalize(option) === expected)
      && expected === String.fromCharCode(97 + choice);
  }
  const alternatives = expected.split(/\s*[|/]\s*/);
  if (skill === 'listening' && !['map', 'multiple_choice', 'matching'].includes(question.type)) {
    return alternatives.some((candidate) => spokenNumbers(candidate) === spokenNumbers(answer));
  }
  return alternatives.includes(answer);
}

export function elapsedTime(seconds: number) {
  const units = [Math.floor(seconds / 60) % 60, seconds % 60];
  if (seconds >= 3600) units.unshift(Math.floor(seconds / 3600));
  return units.map((unit) => String(unit).padStart(2, '0')).join(':');
}

// Keep the earlier bank's 38- and 39-question full papers eligible for a band.
export function estimatedBand(skill: PaperSkill, right: number, total: number) {
  if (total < 38 || total > 40) return null;
  const minimum = skill === 'reading'
    ? [39, 37, 35, 33, 30, 27, 23, 19, 15, 13, 10, 8, 6, 4, 2]
    : [39, 37, 35, 32, 30, 26, 23, 18, 16, 13, 10, 8, 6, 4, 2];
  const level = minimum.findIndex((value) => right >= value);
  return level < 0 ? Number(right === 1) : 9 - level / 2;
}

export function itemPath(path: string, id?: string) {
  return id ? path + (path.includes('?') ? '&' : '?') + 'question=' + encodeURIComponent(id) : path;
}

export function confirmSubmission(
  parts: { submitted?: boolean; questions: { id: string }[] }[],
  answers: Record<string, string>,
  message: string,
) {
  const blanks = parts.filter((part) => !part.submitted)
    .flatMap((part) => part.questions).filter((q) => !answers[q.id]?.trim()).length;
  return !blanks || window.confirm(message.replace('{n}', String(blanks)));
}

export function locateSource(
  item: { prompt: string; evidence?: string; expected: string; options?: string[] },
  paragraphs: { key: string; text: string }[],
) {
  const evidence = item.evidence?.trim();
  const paragraph = item.prompt.match(/^Paragraph\s+([A-Z])\b/i)?.[1];
  const candidates = [evidence, !item.options?.length ? item.expected : ''];
  for (const candidate of candidates) {
    if (!candidate || candidate.length < 2) continue;
    const match = paragraphs.find((p) => p.text.toLowerCase().includes(candidate.toLowerCase()));
    if (match) return { key: match.key, text: candidate };
  }
  const match = paragraph && paragraphs.find((p) => p.key.toLowerCase() === paragraph.toLowerCase());
  if (match) return { key: match.key, text: match.text };
  return null;
}

// Some saved papers encode line breaks twice. Normalize for display only.
export function instructionText(text: string) {
  return text.replace(/\\r\\n|\\n|\\r/g, '\n');
}
