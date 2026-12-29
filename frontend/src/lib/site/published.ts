import { papers } from './papers';
import { practiceId, writingPath } from './bank';
import type {
  ExtendedSiteState as Site,
  Skill,
  WritingTaskDraft,
  ReadingPassageData,
  ListeningSectionData,
  SpeakingSessionRecord,
} from './types';
import { siteRequest } from './backend';
export type Publication = { skill: Skill; source?: string; revision: number; data?: unknown };
export function catalog(body?: object) {
  return siteRequest<{ items: Publication[] }>('practice/templates', body, body ? 'PUT' : 'GET');
}
export function sourceFor(site: Site, skill: Skill, id: string, paper: boolean) {
  const key = id.slice(3);
  if (skill === 'reading' || skill === 'listening') {
    const rows = skill === 'reading' ? site.readingPassages : site.listeningSections;
    // Built-in papers are immutable catalog entries and have no personal paperId.
    const selected: (ReadingPassageData | ListeningSectionData)[] = id === 'tp:' + skill
      ? papers[skill].parts
      : rows.filter((row) => (paper ? row.paperId === key : practiceId(row) === key));
    return selected.map((row) => {
        const { title, questions } = row;
        const clean = questions.map(({ id: _, ...question }) => question);
        if ('paragraphs' in row)
          return { title, questions: clean, label: row.label, paragraphs: row.paragraphs };
        const { number, scenario, transcript, hasMap, formRows, mapLabels, mapFeatures } = row;
        return { title, questions: clean, number, scenario, transcript, hasMap, formRows, mapLabels, mapFeatures };
      });
  }
  if (skill === 'speaking') {
    const oral = site.speakingSessions.find((item) => item.id === key);
    return oral && { part: oral.part, prompts: oral.prompts };
  }
  const draft = site.writingDrafts.find((item) => item.id === key);
  if (!draft) return;
  const { taskKind, prompt, subType, table, chartSeries, chartLabels, flowchartSteps, mapSvgNote } = draft;
  return { taskKind, prompt, subType, table, chartSeries, chartLabels, flowchartSteps, mapSvgNote };
}
// Deterministic per-version IDs let repeated claims reopen the same private copy.
export function claimPublication(site: Site, item: Publication) {
  const { skill, data, revision } = item;
  if (!data) return;
  const id = 'public-' + skill + '-' + revision;
  const createdAt = Date.now();
  const base = { copyOf: id, id, createdAt, source: 'local' as const };
  if (skill === 'writing') {
    let draft = site.writingDrafts.find((row) => row.id === id);
    if (!draft) {
      draft = {
        ...(data as WritingTaskDraft),
        ...base,
        response: '',
        feedback: '',
        topic: '',
        updatedAt: createdAt,
        submittedAt: null,
      };
      site.writingDrafts.unshift(draft);
    }
    return writingPath(draft);
  }
  if (skill === 'speaking') {
    const { prompts, part } = data as SpeakingSessionRecord;
    if (!site.speakingSessions.some((row) => row.id === id))
      site.speakingSessions.unshift({
        ...base,
        mode: 'exam',
        prompts,
        part,
        scenario: '',
        modifiers: {},
        showSubtitles: true,
        voiceOnly: false,
        feedback: '',
        transcriptNotes: '',
        turns: prompts.map((text, promptIndex) => ({ text, promptIndex, at: createdAt, role: 'examiner' })),
      });
    return '/speaking/chat?bankId=' + id;
  }
  const rows = skill === 'reading' ? site.readingPassages : site.listeningSections;
  if (!rows.some((row) => row.paperId === id)) {
    let number = 0;
    const parts = (data as (ReadingPassageData | ListeningSectionData)[]).map((part, i) => ({
      ...part,
      ...base,
      paperId: id,
      id: id + '-' + i,
      questions: part.questions.map((q) => ({ ...q, id: id + '-q' + ++number, number })),
    }));
    if (skill === 'reading') site.readingPassages.unshift(...(parts as ReadingPassageData[]));
    else site.listeningSections.unshift(...(parts as ListeningSectionData[]));
  }
  return '/' + skill + '?bankId=' + id;
}
