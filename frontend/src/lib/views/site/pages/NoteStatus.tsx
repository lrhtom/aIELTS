import { SyncMessage } from '../../../components/site/PracticeInsights';
import * as View from '../../../react/view';
import { noteCounts } from '../../../site/markdownNotes';
import { noteText as t } from '../../../i18n/markdownNotes';
import type { MarkdownNoteItem } from '../../../site/types';

const NoteStatus = View.component<{ note: MarkdownNoteItem }>(function NoteStatus(input) {
  const note = View.prop(input, 'note');
  return () => {
    const { words, chars } = noteCounts(note.value.content);
    return (
      <div className="site-row">
        <span>{words.toLocaleString()} {t.value.words} · {chars.toLocaleString()} {t.value.chars}</span>
        <span className="site-note" role="status">
          <SyncMessage /> · {new Date(note.value.updatedAt).toLocaleString()}
        </span>
      </div>
    );
  };
});

export default NoteStatus;
