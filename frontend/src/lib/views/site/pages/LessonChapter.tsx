import { useSignals } from '@preact/signals-react/runtime';
import type { WritingLessonRecord } from '../../../site/types';
import { siteText as s } from '../../../i18n/site';
import WritingOutline from './WritingOutline';

export type Part = { label: string; key: 'text' | 'outline' | 'terms' | 'sample' | 'summary'; body?: string };
type Props = { lesson: WritingLessonRecord; part: Part; active: boolean; first: boolean };

export default function LessonChapter({ lesson, part, active, first }: Props) {
  useSignals();
  const summary = part.key === 'summary';
  const introduction = first && lesson.introduction !== part.body ? lesson.introduction : '';
  function content() {
    if (part.key === 'text')
      return (
        <>
          {introduction && <p className="introduction view-writinglessonpage">{introduction}</p>}
          <p className="view-writinglessonpage">{part.body}</p>
        </>
      );
    if (part.key === 'outline') return <WritingOutline title={lesson.title} lines={lesson.outline} />;
    return (
      <div className={summary ? 'columns view-writinglessonpage' : 'view-writinglessonpage'}>
        {part.key !== 'sample' && (
          <div className="view-writinglessonpage">
            {summary && <h3 className="view-writinglessonpage">{s.value.keyVocab}</h3>}
            {lesson.keyVocabulary.map((item, index) => (
              <p key={index} className="term view-writinglessonpage">
                <strong>{item.term}</strong>
                {item.note ? ' · ' + item.note : ''}
              </p>
            ))}
          </div>
        )}
        {part.key !== 'terms' && (
          <div className="view-writinglessonpage">
            {summary && <h3 className="view-writinglessonpage">{s.value.lessonSample}</h3>}
            <p className="view-writinglessonpage">{lesson.sampleParagraph}</p>
          </div>
        )}
      </div>
    );
  }
  return (
    <section className={active ? 'view-writinglessonpage' : 'inactive view-writinglessonpage'}>
      <h2 className="view-writinglessonpage">{part.label}</h2>
      {content()}
    </section>
  );
}
