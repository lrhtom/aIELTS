import * as View from '../../react/view';
import './StudyHub.css';
import {
  ArrowRight,
  Bookmark,
  BookOpen,
  Check,
  ChevronRight,
  CirclePlay,
  Clock3,
  Copy,
  Headphones,
  Layers,
  Mic,
  PenLine,
  Search,
  Star,
  Timer,
  Trash2,
} from 'lucide-react';
import { teacherText as t } from '../../i18n/teacher';
import { localeStore } from '../../i18n';
import { bankEntries, skills, type Entry, type Study, type Skill } from './study';
import { currentPart } from './exams';
type ViewProps = {
  page: 'hub' | 'collection' | 'insights';
  study: Study;
  open: (entry: Entry, copy: boolean) => void;
  goto: (destination: Skill | 'mock' | 'collection') => void;
};
const StudyHub = View.component<ViewProps>(function StudyHub(__input) {
  const page = View.prop(__input, 'page');
  const study = View.prop(__input, 'study');
  const open = View.prop(__input, 'open');
  const goto = View.prop(__input, 'goto');

  const icons = { reading: BookOpen, writing: PenLine, speaking: Mic, listening: Headphones };
  const tabs = ['all', 'favorites', 'templates', 'history'] as const;
  const active = View.state<(typeof tabs)[number]>('all');
  const category = View.state<Skill | 'all'>('all');
  const search = View.state('');
  const entries = View.computed(() => bankEntries(study.value));
  const finished = View.computed(() => entries.value.filter((entry) => !!entry.attempt.feedback));
  const objective = View.computed(() => finished.value.filter((entry) => entry.attempt.exercise.choices));
  const correct = View.computed(() => objective.value.filter((entry) => entry.attempt.feedback === 'correct').length);
  const examCount = View.computed(() => study.value.exams.filter((exam) => !currentPart(exam)).length);
  const writingCount = View.computed(() =>
    entries.value
      .filter((item) => item.skill === 'writing')
      .reduce((total, item) => total + (item.attempt.response.match(/\S+/g)?.length ?? 0), 0),
  );

  function status(entry: Entry) {
    if (entry.attempt.feedback) return t.value.complete;
    return entry.attempt.response ? t.value.inProgress : t.value.notStarted;
  }

  const filtered = View.computed(() =>
    entries.value.filter(({ skill, attempt }) => {
      if (category.value !== 'all' && skill !== category.value) return false;
      if (active.value === 'favorites' && !attempt.favorite) return false;
      if (active.value === 'templates' && !attempt.template) return false;
      if (active.value === 'history' && !attempt.response && !attempt.feedback) return false;
      const text = [attempt.exercise.prompt, attempt.topic, t.value[skill]].join(' ').toLowerCase();
      return text.includes(search.value.toLowerCase().trim());
    }),
  );
  return () => (
    <section className={View.classes('study-page hub-page', 'view-studyhub')}>
      <h1 className="view-studyhub">{t.value[page.value]}</h1>
      {page.value === 'hub' ? (
        <>
          <button onClick={() => goto.value('mock')} className={View.classes('exam-link', 'view-studyhub')}>
            <span className={View.classes('emblem', 'view-studyhub')}>
              <Timer />
            </span>
            <span className="view-studyhub">
              <b className="view-studyhub">{t.value.mock}</b>
              <small className="view-studyhub">
                {t.value.examSample}
                {' · '}
                {t.value.localTimer}
              </small>
            </span>
            <ArrowRight />
          </button>
          <h2 className="view-studyhub">{t.value.practice}</h2>
          <div className={View.classes('subjects', 'view-studyhub')}>
            {View.items(skills).map((skill, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {(() => {
                  const Icon = icons[skill];
                  const item = study.value.practice[skill];
                  return (
                    <button onClick={() => goto.value(skill)} className="view-studyhub">
                      <Icon />
                      <b className="view-studyhub">{t.value[skill]}</b>
                      <small className="view-studyhub">{status({ skill, attempt: item })}</small>
                      <p lang="en" className="view-studyhub">
                        {item.exercise.prompt}
                      </p>
                    </button>
                  );
                })()}
              </View.Fragment>
            ))}
          </div>
          <div className={View.classes('section-title', 'view-studyhub')}>
            <h2 className="view-studyhub">{t.value.collection}</h2>
            <button onClick={() => goto.value('collection')} className="view-studyhub">
              {t.value.all}
              {' ('}
              {entries.value.length}
              {') '}
              <ChevronRight />
            </button>
          </div>
          {View.items(entries.value.slice(0, 3)).map((entry, __index) => (
            <View.Fragment key={View.keyFor(entry.attempt.id)}>
              {
                <button onClick={() => open.value(entry, false)} className={View.classes('compact', 'view-studyhub')}>
                  <span className="view-studyhub">{t.value[entry.skill]}</span>
                  <p className="view-studyhub">{entry.attempt.exercise.prompt}</p>
                  <ChevronRight />
                </button>
              }
            </View.Fragment>
          ))}
        </>
      ) : (
        <>
          {page.value === 'insights' ? (
            <>
              <p className={View.classes('muted', 'view-studyhub')}>{t.value.reviewScope}</p>
              <div className={View.classes('metrics', 'view-studyhub')}>
                <div className="view-studyhub">
                  {t.value.countDone}
                  <b className="view-studyhub">{finished.value.length}</b>
                </div>
                <div title={t.value.answerScope} className="view-studyhub">
                  {t.value.countRight}
                  <b className="view-studyhub">
                    {objective.value.length ? correct.value + ' / ' + objective.value.length : '—'}
                  </b>
                </div>
                <div className="view-studyhub">
                  {t.value.countExams}
                  <b className="view-studyhub">{examCount.value}</b>
                </div>
              </div>
              <p className={View.classes('muted', 'view-studyhub')}>{t.value.answerScope}</p>
              <h2 className="view-studyhub">{t.value.recentWork}</h2>
              {View.items(skills).map((skill, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {(() => {
                    const Icon = icons[skill];
                    const total = entries.value.filter((entry) => entry.skill === skill).length;
                    const done = finished.value.filter((entry) => entry.skill === skill).length;
                    return (
                      <button onClick={() => goto.value(skill)} className={View.classes('compact', 'view-studyhub')}>
                        <Icon />
                        {t.value[skill]}
                        <progress aria-label={t.value[skill]} max={total} value={done} className="view-studyhub" />
                        <span className="view-studyhub">
                          {done}
                          {' / '}
                          {total}
                        </span>
                        <ChevronRight />
                      </button>
                    );
                  })()}
                </View.Fragment>
              ))}
              <div className={View.classes('compact', 'view-studyhub')}>
                {t.value.wordsWritten}
                <b className="view-studyhub">{writingCount.value}</b>
              </div>
              <div className={View.classes('compact', 'view-studyhub')}>
                {t.value.wordList}
                <b className="view-studyhub">{study.value.words.length}</b>
              </div>
              <button onClick={() => goto.value('collection')} className={View.classes('stroke', 'view-studyhub')}>
                <Layers />
                {t.value.collection}
              </button>
            </>
          ) : (
            <>
              <div className={View.classes('filters', 'view-studyhub')}>
                <label className="view-studyhub">
                  <Search />
                  <input
                    type="search"
                    placeholder={t.value.filter}
                    aria-label={t.value.filter}
                    className="view-studyhub"
                    value={search.value ?? ''}
                    onInput={(__event) => {
                      search.value = View.inputValue(__event.currentTarget, search.value);
                    }}
                  />
                </label>
                <select
                  aria-label={t.value.category}
                  className="view-studyhub"
                  value={category.value ?? ''}
                  onChange={(__event) => {
                    category.value = View.inputValue(__event.currentTarget, category.value);
                  }}
                >
                  <option value="all" className="view-studyhub">
                    {t.value.practiceSkills}
                  </option>
                  {View.items(skills).map((skill, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <option value={skill} className="view-studyhub">
                          {t.value[skill]}
                        </option>
                      }
                    </View.Fragment>
                  ))}
                </select>
              </div>
              <div className={View.classes('tabs', 'view-studyhub')}>
                {View.items(tabs).map((tab, __index) => (
                  <View.Fragment key={View.keyFor(__index)}>
                    {
                      <button
                        aria-pressed={active.value === tab}
                        onClick={() => (active.value = tab)}
                        className="view-studyhub"
                      >
                        {t.value[tab]}
                      </button>
                    }
                  </View.Fragment>
                ))}
              </div>
              <div className={View.classes('meta', 'view-studyhub')}>
                {t.value.localBank}
                {' · '}
                {filtered.value.length}
              </div>
              {View.items(filtered.value).length ? (
                View.items(filtered.value).map((entry, __index) => (
                  <View.Fragment key={View.keyFor(entry.attempt.id)}>
                    {(() => {
                      const item = entry.attempt;
                      const Icon = icons[entry.skill];
                      const isActive = study.value.practice[entry.skill].id === item.id;
                      return (
                        <article className="view-studyhub">
                          <header className="view-studyhub">
                            <Icon />
                            <strong className="view-studyhub">{t.value[entry.skill]}</strong>
                            <span className="view-studyhub">{item.generated ? 'Workflow' : t.value.bank}</span>
                            <time className="view-studyhub">
                              {new Date(item.created).toLocaleDateString(localeStore.value)}
                            </time>
                            <button
                              aria-pressed={!!item.favorite}
                              aria-label={item.favorite ? t.value.unstar : t.value.star}
                              title={item.favorite ? t.value.unstar : t.value.star}
                              onClick={() => (item.favorite = item.favorite ? 0 : Date.now())}
                              className={View.classes('icon', item.favorite && 'fav', 'view-studyhub')}
                            >
                              <Star fill={item.favorite ? 'currentColor' : 'none'} />
                            </button>
                            <button
                              aria-pressed={item.template}
                              aria-label={item.template ? t.value.unpin : t.value.pin}
                              title={item.template ? t.value.unpin : t.value.pin}
                              onClick={() => (item.template = !item.template)}
                              className={View.classes('icon', item.template && 'blue', 'view-studyhub')}
                            >
                              <Bookmark fill={item.template ? 'currentColor' : 'none'} />
                            </button>
                            {!isActive ? (
                              <button
                                aria-label={t.value.remove}
                                title={t.value.remove}
                                onClick={() => {
                                  if (confirm(t.value.confirm))
                                    study.value.archive = study.value.archive.filter(
                                      (row) => row.attempt.id !== item.id,
                                    );
                                }}
                                className={View.classes('icon', 'view-studyhub')}
                              >
                                <Trash2 />
                              </button>
                            ) : null}
                          </header>
                          <p className="view-studyhub">{item.exercise.prompt}</p>
                          <footer className="view-studyhub">
                            <span className={View.classes(!!item.feedback && 'completed', 'view-studyhub')}>
                              {item.feedback ? <Check /> : <Clock3 />}
                              {status(entry)}
                            </span>
                            {item.template || item.feedback ? (
                              <button
                                onClick={() => open.value(entry, true)}
                                className={View.classes('stroke', 'view-studyhub')}
                              >
                                <Copy />
                                {item.template ? t.value.copyTemplate : t.value.reset}
                              </button>
                            ) : null}
                            <button
                              onClick={() => open.value(entry, false)}
                              className={View.classes('stroke', 'view-studyhub')}
                            >
                              {item.feedback ? (
                                <>{t.value.view}</>
                              ) : (
                                <>{item.response ? <>{t.value.resume}</> : <>{t.value.launch}</>}</>
                              )}
                              <CirclePlay />
                            </button>
                          </footer>
                        </article>
                      );
                    })()}
                  </View.Fragment>
                ))
              ) : (
                <div className={View.classes('empty', 'view-studyhub')}>
                  <p className="view-studyhub">{t.value.emptyFilters}</p>
                  <button
                    onClick={() => {
                      search.value = '';
                      category.value = 'all';
                      active.value = 'all';
                    }}
                    className={View.classes('stroke', 'view-studyhub')}
                  >
                    {t.value.clearFilters}
                  </button>
                </div>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
});
export default StudyHub;
