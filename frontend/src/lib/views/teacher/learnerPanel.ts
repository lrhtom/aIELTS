import { studiedIds } from '../../site/planPractice';
import { todayIsoDate } from '../../site/storage';
import { assessmentHistory } from '../../site/assessmentHistory';
import { readReport } from '../../site/writingReport';
import { oralReport } from '../site/pages/SpeakingSession';
import { estimatedBand, matchesAnswer } from '../../site/examReview';
import type { ExtendedSiteState } from '../../site/types';
import { bankEntries, type Study } from './study';
import { links } from '../../site/navigation';

export type LearnerPanel = {
  rows: string[];
  truncated?: boolean;
  choices?: string[];
  href?: string;
  audio?: string;
  references?: { url: string; title: string }[];
  progress?: boolean;
};
export type PanelRequest = {
  preface?: string;
  operation: string;
  text?: string;
  approved?: boolean;
  result?: Record<string, unknown>;
  references?: { url: string; title: string }[];
};
const destinations: Record<string, string> = {
  home: '/',
  practice: links.hub,
  bank: links.collection,
  mock: links.mock,
  vocabulary: links.words,
  plans: links.plans,
  tasks: links.tasks,
  notes: links.notes,
  profile: links.profile,
  speaking: links.speaking,
  listening: links.listening,
  writing: links.writing,
  reading: links.reading,
};

// This projection is only given the mounted account workspace. No user, thread,
// server address, path, object key or database selector is taken from the model.
export function projectLearning(
  request: PanelRequest,
  study: Study,
  ext: ExtendedSiteState,
  attachment: string,
  zh: boolean,
  threadId?: string,
  fullPlan = false,
): LearnerPanel {
  const { operation: op, text = '' } = request;
  const label = (cn: string, en: string) => (zh ? cn : en);
  const empty = label('当前账号没有匹配的记录。', 'No matching record in this account.');
  const keyword = text.trim().toLowerCase();
  const found = (s: string) => !keyword || s.toLowerCase().includes(keyword);
  const list = (rows: string[], href?: string): LearnerPanel => ({
    rows: rows.length ? rows.slice(0, 15).map((s) => s.slice(0, 12000)) : [empty],
    truncated: rows.length > 15 || rows.slice(0, 15).some((s) => s.length > 12000),
    href,
  });
  const filtered = (rows: string[], href?: string) => list(rows.filter(found), href);
  const date = (v: number) => (v ? new Date(v).toLocaleDateString() : '');
  switch (op) {
    case 'get_study_plan': {
      const today = todayIsoDate();
      const plans = ext.plans ?? [];
      const matches = plans.filter((p) => found(p.name));
      const rows = matches.slice(0, 15).map((p) => {
        // Some imported plans predate daily progress tracking.
        const words = p.words ?? [];
        const progress = studiedIds({ ...p, words, studiedTodayIds: p.studiedTodayIds ?? [] }, today);
        const reviewed = words.filter((w) => (w.fsrs?.reps ?? 0) > 0);
        const due = reviewed.filter((w) => w.fsrs.dueAt <= Date.now()).length;
        const summary = [
          p.name,
          label('今日已学 ', 'Studied today ') + progress.size,
          label('每日目标 ', 'Daily goal ') + (p.dailyCount ?? '—'),
          label('总词数 ', 'Words in plan ') + words.length,
          label('已复习 ', 'Reviewed ') + reviewed.length,
          label('目前到期 ', 'Due now ') + due,
          p.studyMode,
        ].filter(Boolean).join(' · ');
        if (!fullPlan) return summary;
        // Review every entry before applying the outbound limit. Put the
        // complete word list before additional fields for very large plans.
        const unique = new Set(words.map((w) => w.word.trim().toLowerCase()));
        const missing = words.filter((w) => !w.meaning?.trim()).length;
        const quality = [
          label('重复词 ', 'Duplicates ') + (words.length - unique.size),
          label('缺少释义 ', 'Missing definitions ') + missing,
        ].join(' · ');
        const items = words.map((w) => w.word).join(', ');
        const details = words.map((w, i) =>
          [i + 1, w.meaning, w.example, w.fsrs?.reps, w.fsrs?.lapses].join('|'),
        );
        return [
          summary, quality, items,
          label('序号|释义|例句|复习次数|遗忘次数', 'Index|Meaning|Example|Reviews|Lapses'),
          ...details, p.articleTitle, p.articleText, p.storyTitle, p.storyText,
        ].filter(Boolean).join('\n');
      });
      return { rows: rows.length ? rows : [empty], truncated: matches.length > rows.length, href: links.plans };
    }
    case 'get_todos':
      return filtered(
        study.tasks.map((t) => (t.done ? '✓ ' : '○ ') + t.text),
        links.tasks,
      );
    case 'get_notes':
      return filtered([...ext.markdownNotes.map((n) => n.title + '\n' + n.content), ...study.notes], links.notes);
    case 'get_vocabulary':
      return filtered(
        [
          ...ext.notebooks.flatMap((book) =>
            book.entries.map(
              (e) => e.word + ' · ' + e.customMeaning + ' · ' + label('掌握度 ', 'Mastery ') + e.masteryLevel,
            ),
          ),
          ...study.words.map((w) => w.term + ' · ' + w.meaning),
        ],
        links.words,
      );
    case 'get_writing_detail':
      return filtered(
        ext.writingDrafts.map((w) =>
          [
            date(w.updatedAt),
            w.prompt,
            w.response,
            ...assessmentHistory(w).map((entry) => {
              const report = readReport(entry.feedback, w.taskKind === 'task1' || w.taskKind === 'full_t1');
              return [
                date(entry.at),
                entry.response !== w.response ? entry.response : '',
                report.overall,
                report.summary,
                ...report.criteria.filter((c) => c.note || c.score).map((c) => [c.label, c.score, c.note].join(' ')),
                ...report.suggestions.flatMap((s) => s.items),
              ].filter(Boolean).join('\n');
            }),
            ...(w.drillAnswers ?? []).map((a) => [a.prompt, a.answer, a.feedback].join('\n')),
          ]
            .filter(Boolean)
            .join('\n'),
        ),
        links.writing,
      );
    case 'get_speaking_detail': {
      const rows = ext.speakingSessions
        .map((session) => ({
          session,
          text: [
            date(session.createdAt),
            ...session.turns.map((t) => [t.text, t.feedback && oralReport(t.feedback).advice].filter(Boolean).join(' · ')),
            session.transcriptNotes,
            ...assessmentHistory(session).map((entry) => {
              const report = oralReport(entry.feedback);
              return [date(entry.at), report.band ?? '', report.advice].filter((s) => s !== '').join(' · ');
            }),
          ]
            .filter(Boolean)
            .join('\n'),
        }))
        .filter((row) => found(row.text));
      const active = rows[0]?.session;
      return {
        ...list(
          rows.map((row) => row.text),
          active ? '/speaking/chat?id=' + encodeURIComponent(active.id) : links.speaking,
        ),
        audio: active?.id,
      };
    }
    case 'search_memory':
      return filtered(study.memories ?? []);
    case 'search_conversations':
      return filtered(
        study.threads.filter((chat) => chat.id === threadId).flatMap((chat) => chat.messages.slice(0, -1).filter((m) => m.role === 'user').map((m) => m.content)),
      );
    case 'read_attachment':
      return list(attachment ? [attachment] : []);
    case 'ask_user': {
      const [question, ...choices] = text.split('\n');
      return { rows: [question ?? ''], choices: choices.filter(Boolean).slice(0, 6) };
    }
    case 'update_plan':
      return { ...list(text.split('\n')), progress: true };
    case 'open_practice':
    case 'navigate':
      return Object.hasOwn(destinations, text)
        ? list([label('已准备好站内入口。', 'Page ready.')], destinations[text])
        : list([]);
    case 'web_search': {
      const references = (request.references ?? [])
        .filter((r) => {
          try {
            const u = new URL(r.url);
            return u.protocol === 'https:' && !u.username && !u.password;
          } catch {
            return false;
          }
        })
        .slice(0, 5);
      return { rows: [references.length ? label('参考资料', 'References') : empty], references };
    }
    case 'declined':
      return list([label('已取消。', 'Cancelled.')]);
    case 'failed':
      return list([label('本次操作未完成，请稍后重试。', 'Unable to complete this request.')]);
  }
  const sections = [
    ...ext.readingPassages.map((p) => ({ skill: 'reading' as const, p, answers: ext.readingAnswers })),
    ...ext.listeningSections.map((p) => ({ skill: 'listening' as const, p, answers: ext.listeningAnswers })),
  ].sort((a, b) => (b.p.createdAt ?? 0) - (a.p.createdAt ?? 0));
  const submitted = sections.filter(({ p }) => p.submitted);
  const papers = new Map<string, { skill: 'reading' | 'listening'; time: number; count: number; right: number }>();
  for (const { p, answers, skill } of submitted) {
    const key = skill + ':' + (p.paperId || p.id || p.title);
    const score = papers.get(key) ?? { skill, time: p.createdAt ?? 0, count: 0, right: 0 };
    for (const q of p.questions)
      if (q.answer) {
        score.count++;
        if (matchesAnswer(q, answers[q.id], skill)) score.right++;
      }
    papers.set(key, score);
  }
  const scores = [...papers.values()]
    .filter((s) => s.count)
    .map((r) => ({ ...r, band: estimatedBand(r.skill, r.right, r.count) }));
  const skillName = (s: string) => (s === 'reading' ? label('阅读', 'Reading') : label('听力', 'Listening'));
  switch (op) {
    case 'get_user_profile': {
      const g = ext.goals;
      return list(
        [
          label('目标总分 ', 'Target ') +
            g.targetOverall +
            ' · L ' +
            g.targetListening +
            ' / R ' +
            g.targetReading +
            ' / W ' +
            g.targetWriting +
            ' / S ' +
            g.targetSpeaking,
          label('考试日期 ', 'Exam date ') + (g.examDate || '—'),
          label('最近整卷估分 ', 'Latest estimated band ') + (scores.find((s) => s.band != null)?.band ?? '—'),
        ],
        links.profile,
      );
    }
    case 'get_study_overview':
      return list(
        [
          label('累计分钟 ', 'Minutes ') +
            Math.floor(Object.values(ext.dailyStudySeconds).reduce((sum, n) => sum + n, 0) / 60),
          label('完成听读单元 ', 'Listening and reading sections ') + submitted.length,
          label('写作提交 ', 'Essays submitted ') + ext.writingDrafts.filter((d) => d.submittedAt).length,
          label('口语会话 ', 'Speaking sessions ') + ext.speakingSessions.length,
          label('完成待办 ', 'Tasks completed ') + study.tasks.filter((t) => t.done).length + '/' + study.tasks.length,
        ],
        links.insights,
      );
    case 'get_score_history': {
      const productive = [
        ...ext.writingDrafts.flatMap((draft) => assessmentHistory(draft).map((entry) => ({
          time: entry.at, skill: label('写作', 'Writing'), band: readReport(entry.feedback, false).overall,
        }))),
        ...ext.speakingSessions.flatMap((session) => assessmentHistory(session).map((entry) => ({
          time: entry.at, skill: label('口语', 'Speaking'), band: oralReport(entry.feedback).band,
        }))),
      ].filter((s) => s.band !== null && s.band !== '').sort((a, b) => b.time - a.time);
      const reports = productive.map((score, index) => {
        const previous = productive.slice(index + 1).find((s) => s.skill === score.skill);
        const delta = previous ? Number(score.band) - Number(previous.band) : null;
        const trend = delta === null ? '' : (delta > 0 ? '+' : '') + delta.toFixed(1);
        return { time: score.time, text: [date(score.time), score.skill, String(score.band), trend].filter(Boolean).join(' · ') };
      });
      const objective = scores.map((score, i) => {
          const previous = scores.slice(i + 1).find((s) => s.skill === score.skill);
          const change = previous
            ? Math.round((score.right / score.count - previous.right / previous.count) * 100)
            : null;
          const text = [
            date(score.time),
            skillName(score.skill),
            score.right + '/' + score.count,
            score.band !== null ? '≈ ' + score.band : '',
            change === null ? '' : (change > 0 ? '+' : '') + change + label(' 个百分点', ' pp'),
          ]
            .filter(Boolean)
            .join(' · ');
          return { time: score.time, text };
        });
      return filtered([...reports, ...objective].sort((a, b) => b.time - a.time).map((row) => row.text), links.insights);
    }
    case 'get_mistakes': {
      const weak = new Map<string, number>();
      const mistakes = submitted.flatMap(({ p, answers, skill }) =>
        p.questions
          .filter((q) => q.answer && !matchesAnswer(q, answers[q.id], skill))
          .map((q) => {
            const type = skillName(skill) + ' · ' + q.type;
            weak.set(type, (weak.get(type) ?? 0) + 1);
            return [type, q.prompt, answers[q.id] || '—', q.answer, q.explanation].filter(Boolean).join(' · ');
          }),
      );
      const saved = ext.notebooks.flatMap((n) =>
        n.entries.filter((e) => e.tags.includes('mistake')).map((e) => e.word + ' · ' + e.customMeaning),
      );
      return filtered(
        [
          ...Array.from(weak)
            .sort((a, b) => b[1] - a[1])
            .map(([type, n]) => type + ' × ' + n),
          ...saved,
          ...mistakes,
        ],
        links.collection,
      );
    }
    case 'get_practice_history':
    case 'search_questions':
    case 'get_practice_detail': {
      if (op === 'get_practice_history') {
        const history = [
          ...sections.filter(({ p, answers }) => p.submitted || p.questions.some((q) => answers[q.id]?.trim()))
            .map(({ p, skill }) => ({ time: p.createdAt ?? 0, title: skillName(skill) + ' · ' + p.title })),
          ...bankEntries(study).filter(({ attempt }) => attempt.response.trim() || attempt.feedback)
            .map(({ attempt, skill }) => ({ time: attempt.created, title: skill + ' · ' + attempt.exercise.prompt })),
          ...ext.writingDrafts.filter((w) => w.response.trim() || w.submittedAt)
            .map((w) => ({ time: w.submittedAt ?? w.updatedAt, title: label('写作', 'Writing') + ' · ' + w.prompt })),
          ...ext.speakingSessions.filter((s) => s.turns.some((turn) => turn.role === 'candidate'))
            .map((s) => ({ time: s.createdAt, title: label('口语', 'Speaking') + ' · ' + s.prompts.join(' ') })),
        ];
        return filtered(history.sort((a, b) => b.time - a.time).map((row) => date(row.time) + ' · ' + row.title), links.collection);
      }
      const detail = op === 'get_practice_detail';
      const rows = sections.flatMap(({ p, skill, answers }) =>
        p.questions.map((q) =>
          [
            skillName(skill),
            date(p.createdAt ?? 0),
            p.title,
            q.prompt,
            ...(q.options ?? []),
            ...(detail && p.submitted ? [answers[q.id] || '—', q.answer, q.explanation] : []),
          ]
            .filter(Boolean)
            .join('\n'),
        ),
      );
      const local = bankEntries(study).map(({ skill, attempt: a }) =>
        [skill, a.exercise.prompt, ...(detail && a.feedback ? [a.response, a.feedback, a.exercise.explanation] : [])]
          .filter(Boolean)
          .join('\n'),
      );
      return filtered(
        [
          ...rows,
          ...local,
          ...ext.writingDrafts.map((w) => w.prompt),
          ...ext.speakingSessions.flatMap((s) => s.prompts),
        ],
        links.collection,
      );
    }
    default:
      return list([]);
  }
}

// Do not send links, audio IDs, object keys, other conversations or the
// workspace object to a model. Leave room for JSON escaping on the wire.
export function learningObservation(
  request: PanelRequest, study: Study, ext: ExtendedSiteState,
  attachment: string, zh: boolean, threadId: string, fullPlan = false,
) {
  const result = projectLearning(request, study, ext, attachment, zh, threadId, fullPlan);
  const rows: string[] = [];
  let remaining = fullPlan && request.operation === 'get_study_plan' ? 128000 : 24000;
  let truncated = !!result.truncated;
  const encoder = new TextEncoder();
  for (const row of result.rows) {
    const bytes = encoder.encode(row);
    if (bytes.length > remaining) {
      let end = remaining;
      while (end > 0 && (bytes[end]! & 0xc0) === 0x80) end--;
      if (end) rows.push(new TextDecoder().decode(bytes.subarray(0, end)));
      truncated = true;
      break;
    }
    remaining -= bytes.length;
    rows.push(row);
  }
  return { rows, truncated };
}
