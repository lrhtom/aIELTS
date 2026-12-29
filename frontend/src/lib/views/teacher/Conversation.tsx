import { resultPath } from './tutorWorkflowResult';
import { TutorProgress } from '../../components/site/TutorProgress';
import { useConversationTasks, InlineTask, FinishedTask, TaskReturn } from './TutorTasks';
import * as View from '../../react/view';
import {
  Bookmark,
  BookmarkCheck,
  Check,
  Copy,
  Languages,
  Square,
  Volume2,
  ArrowUpRight,
  BookMarked,
  SpellCheck,
  Sparkles,
} from 'lucide-react';
import { navigate } from '../../router';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { links } from './navigation';
import Mark from './Mark';
import TutorMarkdown from './TutorMarkdown';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function Conversation({ session }: { session: TutorSession }) {
  useSignals();
  const { study, translated, draft, input, thread, sample, save, addWords, speaking, read, copy } = session;
  const tasks = useConversationTasks(session);
  const currentTask = tasks.box?.task;
  const visibleSample = sample.value;
  function actions(text: string) {
    const saved = study.notes.includes(text);
    return (
      <div className="answer-actions">
        <button onClick={() => copy(text)} aria-label={t.value.copy} title={t.value.copy} className="icon">
          <Copy />
        </button>
        <button
          onClick={() => read(text)}
          aria-label={speaking.value ? t.value.stop : t.value.play}
          title={speaking.value ? t.value.stop : t.value.play}
          className="icon"
        >
          {speaking.value ? <Square /> : <Volume2 />}
        </button>
        <button
          onClick={() => save(text)}
          aria-label={saved ? t.value.saved : t.value.save}
          title={saved ? t.value.saved : t.value.save}
          className={View.classes('icon', saved && 'blue')}
        >
          {saved ? <BookmarkCheck /> : <Bookmark />}
        </button>
      </div>
    );
  }

  return (
    <>
      {' '}
      {visibleSample ? (
        (() => {
          const added = visibleSample.words.every((word) =>
            study.words.some((entry) => entry.term.toLowerCase() === word.term),
          );
          return (
            <>
              <div className="bubble">
                {visibleSample.question}
                <p>{visibleSample.quote}</p>
              </div>
              <div className="signature">
                <Mark />
                {t.value.teacher}
              </div>
              <p className="intro">{visibleSample.intro}</p>
              <div className="example-box">
                <div className="box-head">
                  <SpellCheck />
                  {t.value.answer}{' '}
                  <button onClick={() => (translated.value = !translated.value)}>
                    <Languages />
                    {translated.value ? t.value.original : t.value.translate}
                  </button>
                </div>
                <p lang="en">
                  {View.items(
                    visibleSample.answer.split(
                      /(Excessive reliance on|worsens air pollution|encourage the use of|What I like most|get around|within walking distance of|As a result|electricity consumption|fell by)/i,
                    ),
                  ).map((part, index) => (
                    <View.Fragment key={index}>
                      <>
                        {visibleSample.words.some((word) => word.term === part.toLowerCase()) ? (
                          <mark>{part}</mark>
                        ) : (
                          <>{part}</>
                        )}
                      </>
                    </View.Fragment>
                  ))}
                </p>
                {translated.value ? <div className="translation">{visibleSample.translation}</div> : null}
              </div>
              <h2 className="tips">{t.value.tips}</h2>
              <ol className="phrases">
                {View.items(visibleSample.words).map((word, index) => (
                  <View.Fragment key={index}>
                    <li>
                      <strong>{word.term}</strong> <span>{word.meaning}</span>
                    </li>
                  </View.Fragment>
                ))}
              </ol>
              {actions(visibleSample.answer)}
              <div className="next-actions">
                <button onClick={added ? () => navigate(links.words) : addWords} className="stroke">
                  {added ? (
                    <>
                      <Check />
                      {t.value.added}
                    </>
                  ) : (
                    <>
                      <BookMarked />
                      {t.value.addWords}
                    </>
                  )}
                </button>
                <button onClick={() => navigate(links[visibleSample.skill])} className="stroke">
                  {t.value.try}
                  <ArrowUpRight />
                </button>
              </div>
            </>
          );
        })()
      ) : (
        <>
          {!thread.value ? (
            <div className="welcome">
              <Mark />
              <h1>{t.value.welcome}</h1>
              <p>{t.value.hint}</p>
              {View.items([t.value.tip1, t.value.tip2, t.value.tip3]).map((prompt, index) => (
                <View.Fragment key={index}>
                  <button
                    onClick={() => {
                      draft.value = prompt;
                      input.value?.focus();
                    }}
                  >
                    <Sparkles />
                    {prompt}
                    <ArrowUpRight />
                  </button>
                </View.Fragment>
              ))}
            </div>
          ) : null}
        </>
      )}
      <TaskReturn session={session} state={tasks} />
      {View.items(thread.value?.messages ?? []).map((message, index) => (
        <View.Fragment key={index}>
          <>
            {message.role === 'user' ? (
              <div className="bubble text-body">{message.content}</div>
            ) : (
              <>
                <div className="signature">
                  <Mark />
                  {t.value.teacher}
                </div>
                <TutorProgress steps={message.steps} />
                {message.taskId && <FinishedTask state={tasks} id={message.taskId} thread={thread.value?.remoteId} />}
                {message.taskId &&
                (!tasks.box || message.taskId === currentTask?.id) &&
                currentTask?.status !== 'completed' ? (
                  <InlineTask session={session} state={tasks} id={message.taskId} />
                ) : (
                  <>
                    <TutorMarkdown zh={localeStore.value.startsWith('zh')} content={message.content} />
                    {[...(message.studyResults ?? []), ...(message.studyResult ? [message.studyResult] : [])].map((result) => resultPath(result) && (
                      <div className="next-actions" key={result.id}>
                        <a className="stroke" href={resultPath(result)}>
                          {result.kind === 'mock' ? (localeStore.value.startsWith('zh') ? '进入模拟考试' : 'Open mock exams') :
                            result.kind === 'paper' ? (result.skill === 'reading' ? t.value.readingPaper : t.value.listeningPaper) :
                            result.kind === 'exercise' ? t.value.launch : t.value.view}
                          <ArrowUpRight />
                        </a>
                      </div>
                    ))}
                    {actions(
                      message.content.replace(
                        /^(?:~{3,}|\x60{3,})(?:mermaid|html)\b[\s\S]*?^(?:~{3,}|\x60{3,})\s*$/gim,
                        t.value.visual,
                      ),
                    )}
                  </>
                )}
              </>
            )}
          </>
        </View.Fragment>
      ))}
    </>
  );
}
