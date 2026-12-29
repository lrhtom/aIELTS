import { writingFlow as f } from '../../../i18n/writingFlow';
import { lessonUrl, toggleRecord } from '../../../site/lessonHistory';
import { lessonText as labels } from '../../../i18n/lessonHistory';
import * as View from '../../../react/view';
import './WritingLessonPage.css';
import { ArrowLeft, ChevronLeft, ChevronRight, Star } from 'lucide-react';
import LessonChapter, { type Part } from './LessonChapter';
import { lessonChapters } from '../../../site/writingWorkflow';
import { navigate, routeStore } from '../../../router';
import { siteText as s } from '../../../i18n/site';
import { writingText as w } from '../../../i18n/writing';
import type { ExtendedSiteState } from '../../../site/types';

type ViewProps = { ext: ExtendedSiteState };
const WritingLessonPage = View.component<ViewProps>(function WritingLessonPage(__input) {
  const ext = View.prop(__input, 'ext');
  const kind = View.computed(() => (routeStore.value.path.startsWith('/writing/task1-') ? 'task1' : 'task2'));
  const record = View.computed(() => routeStore.value.query.record ?? routeStore.value.query.id);
  const activeLesson = View.computed(() =>
    ext.value.writingLessons.find(
      (lesson) => lesson.kind === kind.value && (record.value === undefined || lesson.id === record.value),
    ),
  );
  View.watch(() => {
    const id = record.value;
    if (id && /^[1-9]\d*$/.test(id) && !activeLesson.value) {
      navigate('/writing/ai-teachers/records?legacy=' + id, true);
    }
  });
  const sections = View.computed((): Part[] => {
    const lesson = activeLesson.value;
    if (!lesson) return [];
    const result: Part[] = [];
    const chapters = lessonChapters[lesson.kind];
    const body = lesson.lessonSections;
    if (body?.length === chapters.length) {
      chapters.forEach((key, index) => result.push({ key: 'text', label: w.value[key], body: body[index] }));
      if (lesson.kind === 'task2') result.push({ key: 'outline', label: w.value.logic });
      result.push({ key: 'summary', label: w.value.sampleEssay });
    } else {
      if (lesson.outline.length) result.push({ key: 'outline', label: s.value.outline });
      if (lesson.keyVocabulary.length) result.push({ key: 'terms', label: s.value.keyVocab });
      if (lesson.sampleParagraph) result.push({ key: 'sample', label: s.value.lessonSample });
    }
    return result;
  });
  const current = View.editable(() => (activeLesson.value ? 0 : -1));
  const showTopic = View.state(false);
  return () => {
    const visibleActiveLesson = activeLesson.value;
    return (
      <section className={View.classes('site-page', 'view-writinglessonpage')}>
        <div className={View.classes('site-head', 'view-writinglessonpage')}>
          <div className="view-writinglessonpage">
            <a
              href="/writing/ai-teachers/records"
              className={View.classes('site-btn sm', 'view-writinglessonpage')}
              style={View.style('margin-bottom:8px;')}
            >
              <ArrowLeft size={14} />
              {s.value.writingRecordsTitle}
            </a>
            <h1 className="view-writinglessonpage">
              {visibleActiveLesson?.title ?? s.value.writingTeachersTitle}
            </h1>
          </div>
          {visibleActiveLesson ? (
            <>
              <div className={View.classes('site-row', 'view-writinglessonpage')}>
                <button
                  aria-label={s.value.lessonPrev}
                  disabled={!current.value}
                  onClick={() => current.value--}
                  className={View.classes('site-btn sm', 'view-writinglessonpage')}
                >
                  <ChevronLeft size={16} />
                </button>
                <span aria-live="polite" className="view-writinglessonpage">
                  {sections.value[current.value]?.label}
                  {' · '}
                  {current.value + 1}
                  {' / '}
                  {sections.value.length}
                </span>
                <button
                  aria-label={s.value.lessonNext}
                  disabled={current.value >= sections.value.length - 1}
                  onClick={() => current.value++}
                  className={View.classes('site-btn sm', 'view-writinglessonpage')}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
              <button
                onClick={() => window.print()}
                className={View.classes('site-btn sm', 'view-writinglessonpage')}
              >
                {w.value.print}
              </button>
              <button
                aria-expanded={showTopic.value}
                onClick={() => (showTopic.value = !showTopic.value)}
                className={View.classes('site-btn sm', 'view-writinglessonpage')}
              >
                {s.value.lessonTopic}
              </button>
            </>
          ) : null}
        </div>
        {visibleActiveLesson ? (
          <div
            className={View.classes(
              'lesson-body',
              ['outline', 'summary'].includes(sections.value[current.value]?.key ?? '') && 'wide',
              'view-writinglessonpage',
            )}
          >
            {showTopic.value ? (
              <div className={View.classes('site-alert info', 'view-writinglessonpage')}>
                <p className="view-writinglessonpage">{visibleActiveLesson.title}</p>
                {visibleActiveLesson.viewpoint ? (
                  <p className="view-writinglessonpage">
                    {visibleActiveLesson.viewpoint === 'positive' || visibleActiveLesson.viewpoint === 'negative'
                      || visibleActiveLesson.viewpoint === 'both' ? f.value[visibleActiveLesson.viewpoint] : visibleActiveLesson.viewpoint}
                  </p>
                ) : null}
                {visibleActiveLesson.customInstructions ? (
                  <p className="view-writinglessonpage">{visibleActiveLesson.customInstructions}</p>
                ) : null}
                {visibleActiveLesson.imageBase64?.startsWith('data:image/jpeg;base64,') ? (
                  <img
                    src={visibleActiveLesson.imageBase64}
                    alt={f.value.image}
                    className="view-writinglessonpage"
                  />
                ) : null}
              </div>
            ) : null}
            <div className={View.classes('site-row', 'view-writinglessonpage')}>
              <span className={View.classes('site-pill blue', 'view-writinglessonpage')}>
                {kind.value === 'task1' ? 'Task 1' : 'Task 2'}
                {' · '}
                {visibleActiveLesson.subType}
              </span>
              <button
                aria-pressed={visibleActiveLesson.favorite}
                onClick={() => toggleRecord(visibleActiveLesson)}
                className={View.classes('site-btn sm', 'view-writinglessonpage')}
              >
                <Star size={14} fill={visibleActiveLesson.favorite ? '#d97706' : 'none'} />{' '}
                {visibleActiveLesson.favorite ? s.value.unfavorite : s.value.favorite}
              </button>
            </div>
              {visibleActiveLesson.incomplete && (
                <a className="site-btn primary" href={lessonUrl(visibleActiveLesson)}>{labels.value.resume}</a>
              )}
            {sections.value.map((part, index) => (
              <LessonChapter
                key={index}
                lesson={visibleActiveLesson}
                part={part}
                first={index === 0}
                active={index === current.value}
              />
            ))}
          </div>
        ) : (
          <div className={View.classes('site-empty', 'view-writinglessonpage')}>{s.value.noData}</div>
        )}
      </section>
    );
  };
});
export default WritingLessonPage;
