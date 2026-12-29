import * as View from '../../../react/view';
import { SpeakingScoresView } from './SpeakingScoresView';
import './MockResultPage.css';
import { Plus, ChevronRight } from 'lucide-react';
import { teacherText as t } from '../../../i18n/teacher';
import { examText as m } from '../../../i18n/SpeakingMock';
import { siteText as s } from '../../../i18n/site';
import { links } from '../../../site/navigation';
import type { Exam, ExamPart } from '../../teacher/exams';
import { localeStore } from '../../../i18n';
import { readReport } from '../../../site/writingReport';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import MockAnalysisPage, { createMockReview } from './MockAnalysisPage';
import { correctCount, overallBand, sectionBand } from './MockPaper';
const reportLabels = {
  zh: {
    note: '点击单项按钮后，Workflow 才会提交该项作答。每次批改可能产生费用。',
    missing: '缺少可计分的作答，暂不能计算总分。',
    unscored: '已有反馈，未提供分数',
    pending: '待批改项目',
  },
  en: {
    note: 'Only the selected response is sent to the Workflow. Each request may incur charges.',
    missing: 'An overall band requires a score for every section.',
    unscored: 'Feedback received without a score',
    pending: 'Pending assessments',
  },
};

type ViewProps = { exam: Exam; analysis: boolean; maxRetries: number };
const MockResultPage = View.component<ViewProps>(function MockResultPage(__input) {
  const exam = View.prop(__input, 'exam');
  const analysis = View.prop(__input, 'analysis');
  const maxRetries = View.prop(__input, 'maxRetries');
  const url = View.computed(() => '/mock/' + encodeURIComponent(exam.value.id));
  const lowerBound=View.computed(()=>Math.round(exam.value.parts.reduce((sum,part)=>sum+(sectionBand(part)??0),0)/2)/2)
 const overall = View.computed(() => overallBand(exam.value.parts));

  const labels = View.computed(() => localeStore.value.startsWith('zh') ? reportLabels.zh : reportLabels.en);
  const { pendingId, error, wfMeta, review } = createMockReview(() => maxRetries.value);

  // An oral interview receives a single assessment. Older exams store one answer per prompt.
  const assessments = View.computed(() => {
    const items: { id: string; label: string; unavailable?: string; request?: () => void }[] = [];
    for (const section of exam.value.parts) {
      if (section.state !== 'submitted' || sectionBand(section) !== null) continue;
      if (section.skill !== 'speaking' && section.skill !== 'writing') continue;
      if (section.oral) {
        const answered = section.tasks.some((task) => task.response.trim());
        items.push({
          id: section.oral.id,
          label: t.value.speaking + ' · ' + m.value.full,
          unavailable: !answered ? t.value.unanswered : section.oral.feedback ? labels.value.unscored : undefined,
          request: () => review(section),
        });
        continue;
      }
      section.tasks.forEach((task, index) => {
        const writing = section.skill === 'writing';
        if (task.feedback && (!writing || readReport(task.feedback, index === 0).overall)) return;
        items.push({
          id: task.id,
          label: t.value[section.skill] + ' · ' + (writing ? m.value.task : m.value.question) + ' ' + (index + 1),
          unavailable: !task.response.trim() ? t.value.unanswered : task.feedback ? labels.value.unscored : undefined,
          request: () => review(section, task, index),
        });
      });
    }
    return items;
  });
  const outstanding = View.computed(() => assessments.value.filter((item) => !item.unavailable).length);

  function result(section: ExamPart) {
    if (section.state === 'forfeited') return t.value.forfeited;
    if (section.state === 'expired') return t.value.expired;
    if (section.skill === 'reading' || section.skill === 'listening') {
      return m.value.correct + ' ' + correctCount(section) + ' / ' + section.tasks.length;
    }
    const answered = section.tasks.filter((item) => item.response.trim());
    if (!answered.length) return t.value.unanswered;
    if (section.oral?.feedback) return m.value.language;
    return (
      s.value.done + ' ' + answered.filter((item) => item.feedback).length + ' / ' + answered.length + ' · Workflow'
    );
  }
  return () => (
    <>
      <div className={View.classes('site-head', 'view-mockresultpage')}>
        <div className="view-mockresultpage">
          <h1 className="view-mockresultpage">{analysis.value ? m.value.analysis : t.value.report}</h1>
          <p className="view-mockresultpage">
            {t.value.finished}
            {' · '}
            {t.value.noFeedback}
 {localeStore.value.startsWith('zh')?' · 未作答按零分，已作答未评分时暂不计正式总分。':' · Blanks count as zero. Pending assessments delay the overall score.'}
 {overall.value===null && <strong>{localeStore.value.startsWith('zh')?' 暂估下限（待评科目按零分）':' Lower bound (pending sections as zero) '}{lowerBound.value.toFixed(1)}</strong>}
          </p>
        </div>
        <div className={View.classes('site-row', 'view-mockresultpage')}>
          <a href={links.mock} className={View.classes('site-btn sm', 'view-mockresultpage')}>
            <Plus size={14} />
            {t.value.newExam}
          </a>
          <a
            href={url.value + (analysis.value ? '/result' : '/analysis')}
            className={View.classes('site-btn primary sm', 'view-mockresultpage')}
          >
            {analysis.value ? s.value.returnResult : s.value.reviewAnswers}
          </a>
        </div>
      </div>
      {analysis.value ? (
        <MockAnalysisPage exam={exam.value} maxRetries={maxRetries.value} />
      ) : (
        <div className={View.classes('site-list results', 'view-mockresultpage')}>
          <div className={View.classes('site-list-row', 'view-mockresultpage')}>
            <strong className="view-mockresultpage">{m.value.overall}</strong>
            <span className={View.classes('site-pill blue', 'view-mockresultpage')}>
              {overall.value !== null ? overall.value.toFixed(1) : outstanding.value ? s.value.pendingGrade : '—'}
            </span>
          </div>
          {overall.value === null && (
            <section className="site-panel">
              {outstanding.value > 0 && (
                <>
                  <strong>{labels.value.pending} · {outstanding.value}</strong>
                  <p className="site-note view-mockresultpage">{labels.value.note}</p>
                  <WorkflowPipelineBar meta={wfMeta.value} />
                </>
              )}
              {assessments.value.map((item) => (
                <div key={item.id} className="site-list-row">
                  <span>{item.label}</span>
                  {item.unavailable ? (
                    <span className="site-note">{item.unavailable}</span>
                  ) : (
                    <button
                      className="site-btn primary sm"
                      disabled={Boolean(pendingId.value)}
                      aria-label={item.label + ' · ' + t.value.assess}
                      onClick={item.request}
                    >
                      {pendingId.value === item.id ? t.value.pending : t.value.assess + ' · Workflow'}
                    </button>
                  )}
                  {error.value === item.id && <p role="alert" className="site-alert error">{m.value.failure}</p>}
                </div>
              ))}
              {!outstanding.value && <p className="site-note">{labels.value.missing}</p>}
            </section>
          )}
          {exam.value.parts.map((section) => section.oral && section.state !== 'forfeited'
            ? <SpeakingScoresView key={section.skill} turns={section.oral.turns.filter((turn) => turn.role === 'candidate')} audioOnly />
            : null)}
          {View.items(exam.value.parts).map((section, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {(() => {
                const band = sectionBand(section);
                return (
                  <a
                    href={url.value + '/analysis?skill=' + section.skill}
                    className={View.classes('site-list-row', 'view-mockresultpage')}
                  >
                    <div className="view-mockresultpage">
                      <strong className="view-mockresultpage">{t.value[section.skill]}</strong>
                      <div className={View.classes('site-note', 'view-mockresultpage')}>
                        {t.value[section.state]}
                        {' · '}
                        {m.value.answered} {section.tasks.filter((item) => item.response.trim()).length}
                        {'/'}
                        {section.tasks.length}
                      </div>
                    </div>
                    <div className={View.classes('site-row', 'view-mockresultpage')}>
                      <span className={View.classes('site-note', 'view-mockresultpage')}>{result(section)}</span>
                      {band !== null ? (
                        <strong className={View.classes('site-pill blue', 'view-mockresultpage')}>
                          {band.toFixed(1)}
                        </strong>
                      ) : null}
                      <ChevronRight size={16} />
                    </div>
                  </a>
                );
              })()}
            </View.Fragment>
          ))}
        </div>
      )}
    </>
  );
});
export default MockResultPage;
