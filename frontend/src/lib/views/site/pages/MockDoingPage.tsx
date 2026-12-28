import * as View from '../../../react/view';
import './MockDoingPage.css';
import { ArrowRight, Check, Clock3, Flag } from 'lucide-react';
import { teacherText as t } from '../../../i18n/teacher';
import { examText as m } from '../../../i18n/SpeakingMock';
import { siteText as s } from '../../../i18n/site';
import { countWords } from '../../../site/storage';
import { clockText, type ExamPart } from '../../teacher/exams';
import Practice from '../../teacher/Practice';
import MockPaperView from './MockPaperView';
import { syncSpeakingAnswers } from './MockPaper';
import SpeakingConversation from './SpeakingConversation';
import WritingVisual from './WritingVisual';
type ViewProps = {
  part: ExamPart;
  now: number;
  end: (action: 'submit' | 'forfeit') => void;
};
const MockDoingPage = View.component<ViewProps>(function MockDoingPage(__input) {
  const part = View.prop(__input, 'part');
  const now = View.prop(__input, 'now');
  const end = View.prop(__input, 'end');
  const tab = View.computed(() => part.value.selected ?? 0);
  const answered = View.computed(() => part.value.tasks.filter((task) => task.response.trim()).length);
  return () =>
    (() => {
      const actions = (locked = false) => (
        <>
          <button onClick={() => end.value('forfeit')} className={View.classes('site-btn', 'view-mockdoingpage')}>
            <Flag size={14} />
            {t.value.exitPart}
          </button>
          <button
            disabled={locked}
            onClick={() => end.value('submit')}
            className={View.classes('site-btn primary', 'view-mockdoingpage')}
          >
            {t.value.turnIn}
            <ArrowRight size={14} />
          </button>
        </>
      );
      return (
        <>
          <div className={View.classes('site-row heading', 'view-mockdoingpage')}>
            <strong className="view-mockdoingpage">{t.value[part.value.skill]}</strong>
            <span className={View.classes('site-note', 'view-mockdoingpage')}>
              {m.value.answered} {answered.value}
              {' / '}
              {part.value.tasks.length}
            </span>
            {part.value.marked?.length ? (
              <span className={View.classes('site-pill', 'view-mockdoingpage')}>
                {m.value.marked} {part.value.marked.length}
              </span>
            ) : null}
            <span
              className={View.classes(
                'site-row timer',
                part.value.deadline && part.value.deadline - now.value <= 300000 && 'warning',
                'view-mockdoingpage',
              )}
            >
              <Clock3 size={18} />
              {part.value.deadline ? clockText(part.value.deadline - now.value) : t.value.unlimited}
            </span>
          </div>
          <p className={View.classes('site-note', 'view-mockdoingpage')}>
            {part.value.skill === 'writing' ? t.value.shareTime : t.value.localTimer}{' '}
            {part.value.deadline ? (
              <>
                {' · '}
                {t.value.warningTime}
                {' · '}
                {m.value.autoSubmit}
              </>
            ) : null}
          </p>
          {part.value.oral ? (
            <SpeakingConversation
              session={part.value.oral}
              onAnswer={() => syncSpeakingAnswers(part.value)}
              children={(locked) => <>{actions(locked)}</>}
            />
          ) : (
            <>
              {part.value.paper ? (
                <MockPaperView part={part.value} />
              ) : (
                <>
                  {part.value.tasks.length > 1 ? (
                    <div className={View.classes('site-row tabs', 'view-mockdoingpage')}>
                      {View.items(part.value.tasks).map((task, index) => (
                        <View.Fragment key={View.keyFor(index)}>
                          {
                            <button
                              onClick={() => (part.value.selected = index)}
                              className={View.classes(
                                'site-btn sm',
                                tab.value === index && 'primary',
                                'view-mockdoingpage',
                              )}
                            >
                              {' Task '}
                              {index + 1}
                              {task.response.trim() ? <Check size={13} /> : null}
                            </button>
                          }
                        </View.Fragment>
                      ))}
                    </div>
                  ) : null}
                  {View.items(part.value.tasks).map((task, i) => (
                    <View.Fragment key={View.keyFor(task.id)}>
                      {
                        <>
                          {tab.value === i
                            ? (() => {
                                const draft = part.value.drafts?.[i];
                                return (
                                  <>
                                    {draft ? (
                                      <div className={View.classes('essay-split', 'view-mockdoingpage')}>
                                        <article className={View.classes('site-panel', 'view-mockdoingpage')}>
                                          <h2 className="view-mockdoingpage">
                                            {'Task '}
                                            {i + 1}
                                          </h2>
                                          <p className="view-mockdoingpage">{draft.prompt}</p>
                                          <WritingVisual draft={draft} />
                                        </article>
                                        <div className={View.classes('editor', 'view-mockdoingpage')}>
                                          <textarea
                                            aria-label={t.value.yourAnswer}
                                            placeholder={m.value.input}
                                            className="view-mockdoingpage"
                                            value={task.response ?? ''}
                                            onInput={(__event) => {
                                              task.response = View.inputValue(__event.currentTarget, task.response);
                                            }}
                                          />
                                          <strong className={View.classes('site-note', 'view-mockdoingpage')}>
                                            {s.value.wordCounter}
                                            {' · '}
                                            {countWords(task.response)}
                                            {' / '}
                                            {i ? 250 : 150}
                                          </strong>
                                        </div>
                                      </div>
                                    ) : (
                                      <Practice
                                        skill={part.value.skill}
                                        exam={true}
                                        attempt={part.value.tasks[i]!}
                                        bind_attempt={(__next) => {
                                          part.value.tasks[i]! = __next;
                                        }}
                                      />
                                    )}
                                  </>
                                );
                              })()
                            : null}
                        </>
                      }
                    </View.Fragment>
                  ))}
                </>
              )}
              <div className={View.classes('site-row actions', 'view-mockdoingpage')}>
                <span className={View.classes('site-note', 'view-mockdoingpage')}>{m.value.reviewAfter}</span>
                {actions()}
              </div>
            </>
          )}
        </>
      );
    })();
});
export default MockDoingPage;
