import * as View from '../../../react/view';
import { studentData } from '../../../site/student';
import { noteCounts } from '../../../site/markdownNotes';
import { noteText as t } from '../../../i18n/markdownNotes';
import type { MarkdownNoteItem } from '../../../site/types';

const NoteStatus = View.component<{ note: MarkdownNoteItem }>(function NoteStatus(input) {
  const note = View.prop(input, 'note');
  const workspace = studentData();
  return () => {
    const { words, chars } = noteCounts(note.value.content);
    const status = workspace.storageError ? t.value.failed : workspace.ready ? t.value.local : t.value.saving;
    return (
      <div className="site-row">
        <span>{words.toLocaleString()} {t.value.words} · {chars.toLocaleString()} {t.value.chars}</span>
        <span className="site-note" role="status">
          {status} · {new Date(note.value.updatedAt).toLocaleString()}
          {workspace.issue === 'conflict' ? ' · ' + t.value.conflict : workspace.issue === 'offline' ? ' · ' + t.value.offline : ''}
        </span>
      </div>
    );
  };
});

export default NoteStatus;
