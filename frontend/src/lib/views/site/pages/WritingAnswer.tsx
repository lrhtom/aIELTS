import type { ReactNode } from 'react';
import { useSignals } from '@preact/signals-react/runtime';
import { siteText as s } from '../../../i18n/site';
import { countWords } from '../../../site/storage';
import type { WritingTaskDraft } from '../../../site/types';
import WritingVisual, { type WritingFigure } from './WritingVisual';
import './WritingPortalFlow.css';

type Props = {
  draft: WritingFigure & Pick<WritingTaskDraft, 'prompt' | 'topic' | 'customDescription'>;
  response: string;
  onChange: (value: string) => void;
  taskOne?: boolean;
  disabled?: boolean;
  attachment?: ReactNode;
  submit?: ReactNode;
};

// The caller owns draft history, grading and submission. Exam responses stay
// on the active attempt even when the prompt came from a practice draft.
export default function WritingAnswer({ draft, response, onChange, taskOne, disabled, attachment, submit }: Props) {
  useSignals();
  const words = countWords(response);
  // Older single questions may not specify a task or a word target.
  const target = taskOne === undefined ? null : taskOne ? 150 : 250;
  return (
    <div className="essay-split view-writingportalflow">
      <article className="site-panel view-writingportalflow">
        <strong>{s.value.essayPrompt}</strong>
        <div className="site-row">
          {draft.subType && <span className="site-pill blue">{draft.subType}</span>}
          <span className="site-note">{draft.topic}</span>
        </div>
        {draft.customDescription && <p className="site-note">{draft.customDescription}</p>}
        <p className="essay-question">{draft.prompt}</p>
        <WritingVisual draft={draft} />
        {attachment}
      </article>
      <div className="site-panel view-writingportalflow">
        <strong>{s.value.essayBody}</strong>
        <textarea
          className="editor view-writingportalflow"
          aria-label={s.value.essayBody}
          placeholder={s.value.essayBody}
          rows={12}
          disabled={disabled}
          value={response}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
        <div className="site-row word-progress">
          {target && <progress aria-label={s.value.wordCounter} max={target} value={Math.min(words, target)} />}
          <span className="site-note">{words}{target && ' / ' + target} {s.value.wordCounter}</span>
        </div>
        <div className="site-row essay-actions">
          {target && <span className="site-note">{taskOne ? s.value.minWords150 : s.value.minWords250}</span>}
          {submit}
        </div>
      </div>
    </div>
  );
}
