import type { MarkdownNoteItem } from '../../../site/types';
type Props = {
  note: MarkdownNoteItem;
  zh: boolean;
  editor: () => HTMLTextAreaElement | null;
  save: () => void;
};
export default function NoteToolbar({ note, zh, editor, save }: Props) {
  function insert(prefix: string, suffix = '') {
    const field = editor();
    if (!field) return;
    const { selectionStart: start, selectionEnd: end } = field;
    const content = field.value;
    note.content = content.slice(0, start) + prefix + content.slice(start, end) + suffix + content.slice(end);
    note.updatedAt = Date.now();
    requestAnimationFrame(() => {
      if (field.isConnected) {
        field.focus();
        field.setSelectionRange(start + prefix.length, end + prefix.length);
      }
    });
  }
  const templates = zh ? ['学习日志', '生词整理', '作文复盘'] : ['Study log', 'Vocabulary', 'Essay review'];
  const prompts = zh
    ? ['目标|完成情况|明日计划', '单词|释义|例句', '题目|论点|改写']
    : ['Goals|Progress|Next steps', 'Word|Meaning|Example', 'Prompt|Arguments|Rewrite'];
  return (
    <div className="site-row">
      <select
        className="inp"
        style={{ width: 'auto' }}
        aria-label={zh ? '插入模板' : 'Insert template'}
        value=""
        onChange={(e) => {
          const i = Number(e.currentTarget.value);
          if (!e.currentTarget.value || !prompts[i]) return;
          insert(
            '\n## ' +
              templates[i] +
              '\n\n' +
              prompts[i]
                .split('|')
                .map((item) => '### ' + item + '\n\n')
                .join(''),
          );
        }}
      >
        <option value="">{zh ? '插入模板' : 'Insert template'}</option>
        {templates.map((title, i) => (
          <option key={i} value={i}>
            {title}
          </option>
        ))}
      </select>
      {[
        [zh ? '标题' : 'Heading', '\n## '],
        [zh ? '加粗' : 'Bold', '**', '**'],
        [zh ? '斜体' : 'Italic', '*', '*'],
        [zh ? '列表' : 'List', '\n- '],
        [zh ? '引用' : 'Quote', '\n> '],
      ].map(([label, start, end]) => (
        <button key={label} className="site-btn sm" onClick={() => insert(start!, end)}>
          {label}
        </button>
      ))}
      <button className="site-btn sm primary" onClick={save}>
        {zh ? '保存' : 'Save'} · Ctrl+S
      </button>
    </div>
  );
}
