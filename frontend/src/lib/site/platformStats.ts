import { bankEntries, type Study } from '../views/teacher/study';
import { practiceId, writingPath } from './bank';
import { matchesAnswer } from './examReview';
import { readReport } from './writingReport';
import { oralReport } from '../views/site/pages/SpeakingSession';
import { todayIsoDate } from './storage';
import type { StatementRow } from './assetHistory';
import type { ExtendedSiteState, Skill } from './types';
export type Result = {
  skill: Skill;
  title: string;
  at: number;
  done: boolean;
  score?: string;
  graded: boolean;
  href: string;
};
export function practiceResults(study: Study, ext: ExtendedSiteState) {
  const rows = new Map<string, Result>();
  for (const { attempt: a, skill } of bankEntries(study)) {
    rows.set(skill + a.id, {
      skill,
      title: a.exercise.prompt,
      at: a.created,
      done: !!a.feedback,
      graded: !!a.feedback,
      score: a.feedback === 'correct' ? '1 / 1' : a.feedback === 'wrong' ? '0 / 1' : undefined,
      href: '/practice/ai/bank?legacy=' + encodeURIComponent(a.id),
    });
  }
  for (const skill of ['reading', 'listening'] as const) {
    const parts = skill === 'reading' ? ext.readingPassages : ext.listeningSections;
    const answers = skill === 'reading' ? ext.readingAnswers : ext.listeningAnswers;
    const papers = new Map<string, Map<string, (typeof parts)[number]>>();
    for (const p of parts) {
      const id = p.paperId || practiceId(p);
      if (!papers.has(id)) papers.set(id, new Map());
      papers.get(id)!.set(practiceId(p), p);
    }
    for (const [id, group] of papers) {
      const items = [...group.values()],
        first = items[0]!;
      const done = items.every((p) => p.submitted);
      const qs = items.flatMap((p) => [...p.questions]).filter((q) => q.answer);
      const score =
        done && qs.length ? qs.filter((q) => matchesAnswer(q, answers[q.id], skill)).length + ' / ' + qs.length : undefined;
      rows.set(skill + id, {
        skill,
        title: first.customName || first.title,
        at: first.createdAt ?? 0,
        done,
        graded: !!score,
        score,
        href: '/' + skill + (done ? '/result' : '') + '?bankId=' + encodeURIComponent(id),
      });
    }
  }
  for (const a of ext.writingDrafts)
    rows.set('writing' + a.id, {
      skill: 'writing',
      title: a.setName || a.topic || a.prompt,
      at: a.submittedAt ?? a.updatedAt,
      done: !!a.submittedAt || !!a.feedback,
      graded: !!a.feedback,
      score: readReport(a.feedback, false).overall,
      href: writingPath(a),
    });
  for (const a of ext.speakingSessions)
    rows.set('speaking' + a.id, {
      skill: 'speaking',
      title: a.scenario || a.part,
      at: a.submittedAt ?? a.createdAt,
      done: !!a.submittedAt || !!a.feedback,
      graded: !!a.feedback,
      score: String(oralReport(a.feedback).band ?? ''),
      href: (a.feedback ? '/speaking/summary' : '/speaking/chat') + '?bankId=' + encodeURIComponent(a.id),
    });
  return [...rows.values()].sort((a, b) => b.at - a.at);
}
export function accountDate(date: Date, zone?: string) {
  if (zone === undefined) return todayIsoDate(date);
  try {
    return new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone || 'UTC',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}
export function ledger(balance: number, all: StatementRow[], from: string, to: string, zone?: string, currency: StatementRow['currency'] = 'AT_COIN') {
  let closing = balance,
    income = 0,
    expense = 0;
  const rows = all.filter((row) => {
    if (row.currency !== currency) return false;
    const date = accountDate(new Date(row.createdAt), zone);
    if (to && date > to) {
      closing -= row.delta;
      return false;
    }
    if (from && date < from) return false;
    if (row.delta >= 0) income += row.delta;
    else expense -= row.delta;
    return true;
  });
  return {
    rows,
    closing,
    income,
    expense,
    opening: closing - income + expense,
  };
}
