import * as View from '../../../react/view';
import './MockPaperView.css';
import { ExamDivider } from '../../../components/site/ExamTools';
import { examText } from '../../../i18n/exam';
import { Check, Flag } from 'lucide-react';
import { examText as m } from '../../../i18n/SpeakingMock';
import { siteText as s } from '../../../i18n/site';
import { teacherText as t } from '../../../i18n/teacher';
import { instructionText, matchesAnswer } from '../../../site/examReview';
import ListeningMaterial from '../../../components/site/ListeningMaterial';
import ListeningPlayer from '../../../components/site/ListeningPlayer';
import type { ExamPart } from '../../teacher/exams';
type ViewProps = { part: ExamPart };
const MockPaperView = View.component<ViewProps>(function MockPaperView(__input) {
  const part = View.prop(__input, 'part');
  const tab = View.state(0);
  const width = View.state(52);
  const errorsOnly = View.state(false);
  const page = View.computed(() => part.value.paper?.[tab.value]);
  const answers = View.computed(() => new Map(part.value.tasks.map((task) => [task.id, task])));
  const visible = View.computed(
    () =>
      page.value?.questions.filter((q) => !errorsOnly.value || !matchesAnswer(q, answers.value.get(q.id)?.response, part.value.skill)) ??
      [],
  );

  return () => {
    const material = page.value;
    if (!material) return null;
    return (
      <>
        <div className="site-row tabs view-mockpaperview">
          {part.value.paper?.map((item, i) => (
            <button key={item.id} aria-pressed={tab.value === i} onClick={() => { tab.value = i; }}
              className={View.classes('site-btn sm', tab.value === i && 'primary', 'view-mockpaperview')}>
              {'paragraphs' in item ? m.value.passage : m.value.part} {i + 1}{' '}
              {item.questions.filter((q) => answers.value.get(q.id)?.response.trim()).length}/{item.questions.length}
            </button>
          ))}
          <label className="view-mockpaperview">
            <input type="checkbox" checked={errorsOnly.value}
              onChange={(event) => { errorsOnly.value = event.currentTarget.checked; }} />
            {' '}{m.value.mistakes}
          </label>
        </div>
        <div key={material.id} className="split-view view-mockpaperview"
          style={{ '--text-width': width.value + 'fr', '--question-width': 100 - width.value + 'fr' }}>
          <ExamDivider label={examText.value.materialWidth} column={1} value={width.value}
            min={35} max={68} onChange={(next) => { width.value = next; }} />
          <article className="reading view-mockpaperview">
            <h2 className="view-mockpaperview">{material.title}</h2>
            {'paragraphs' in material ? material.paragraphs.map((paragraph, index) => (
              <p key={index} className="view-mockpaperview">
                <strong>{paragraph.key}</strong> {paragraph.text}
              </p>
            )) : (
              <>
                <ListeningPlayer transcript={material.transcript} />
                <details className="view-mockpaperview">
                  <summary>{s.value.showTranscript}</summary>
                  <p className="view-mockpaperview">{material.transcript}</p>
                </details>
                <ListeningMaterial section={material} review answer={(id) => answers.value.get(id)?.response ?? ''} />
                {material.questions.map((q, i) =>
                  q.instructions && q.instructions !== material.questions[i - 1]?.instructions
                    ? <p key={q.id} className="view-mockpaperview">{instructionText(q.instructions)}</p>
                    : null,
                )}
              </>
            )}
          </article>
          <div className="questions-pane view-mockpaperview">
            <div className="site-row jump view-mockpaperview">
              {visible.value.map((q) => (
                <button key={q.id}
                  onClick={() => document.getElementById('mock-question-' + q.id)?.scrollIntoView({ block: 'center' })}
                  className={View.classes('site-btn sm', answers.value.get(q.id)?.response.trim() && 'done', 'view-mockpaperview')}>
                  {q.number}{part.value.marked?.includes(q.id) && <Flag size={12} />}
                </button>
              ))}
            </div>
            {visible.value.map((q, i) => {
              const response = answers.value.get(q.id)?.response;
              const correct = matchesAnswer(q, response, part.value.skill);
              return (
                <article key={q.id} id={'mock-question-' + q.id} className="question view-mockpaperview">
                  {'paragraphs' in material && q.instructions && q.instructions !== visible.value[i - 1]?.instructions && (
                    <p className="site-note view-mockpaperview">{instructionText(q.instructions)}</p>
                  )}
                  <strong>{q.number}. {q.prompt}</strong>
                  <p className={View.classes('site-pill', correct ? 'green' : 'red', 'view-mockpaperview')}>
                    {t.value.yourAnswer} · {response || t.value.unanswered}
                  </p>
                  <p><strong>{t.value.reference}</strong> · {q.answer}</p>
                  {q.explanation && <p>{q.explanation}</p>}
                  {'evidence' in q && q.evidence && <blockquote className="view-mockpaperview">{q.evidence}</blockquote>}
                </article>
              );
            })}
            {!visible.value.length && <p className="site-row"><Check size={16} />{m.value.allCorrect}</p>}
          </div>
        </div>
      </>
    );
  };
});
export default MockPaperView;
