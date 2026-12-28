import * as View from '../../react/view';
import './Library.css';
import { Plus, Trash2, Layers, ArrowRight } from 'lucide-react';
import { teacherText as t } from '../../i18n/teacher';
import type { Study, Tool } from './study';
type ViewProps = { study: Study; tool: Tool };
const Library = View.component<ViewProps>(function Library(__input) {
  const study = View.prop(__input, 'study');
  const tool = View.prop(__input, 'tool');
  const input = View.state('');
  const meaning = View.state('');
  const reviewing = View.state(false);
  const flipped = View.state(false);
  const index = View.state(0);
  const card = View.computed(() => study.value.words[index.value]);
  const label = View.computed(() =>
    tool.value === 'notes' ? t.value.note : tool.value === 'tasks' ? t.value.task : t.value.term,
  );
  const entries = View.computed(() => study.value[tool.value]);

  function add() {
    const value = input.value.trim();
    if (!value) return;
    if (tool.value === 'words') {
      if (!meaning.value.trim()) return;
      const existing = study.value.words.find((word) => word.term.toLowerCase() === value.toLowerCase());
      if (existing) existing.meaning = meaning.value.trim();
      else study.value.words.unshift({ term: value, meaning: meaning.value.trim() });
    } else if (tool.value === 'notes') study.value.notes.unshift(value);
    else study.value.tasks.unshift({ text: value, done: false });
    input.value = '';
    meaning.value = '';
  }
  return () => (
    <section className={View.classes('study-page', 'view-library')}>
      <h1 className="view-library">
        {t.value[tool.value]} <small className="view-library">{entries.value.length}</small>
      </h1>
      {reviewing.value && card.value ? (
        <>
          <button onClick={() => (flipped.value = !flipped.value)} className={View.classes('flash', 'view-library')}>
            <small className="view-library">
              {index.value + 1}
              {' / '}
              {entries.value.length}
            </small>
            <strong className="view-library">{card.value.term}</strong>
            <span className="view-library">{flipped.value ? card.value.meaning : t.value.flip}</span>
          </button>
          <div className={View.classes('study-row', 'view-library')}>
            <button onClick={() => (reviewing.value = false)} className={View.classes('stroke', 'view-library')}>
              {t.value.list}
            </button>
            <button
              onClick={() => {
                index.value = (index.value + 1) % entries.value.length;
                flipped.value = false;
              }}
              className={View.classes('solid', 'view-library')}
            >
              {t.value.next}
              <ArrowRight />
            </button>
          </div>
        </>
      ) : (
        <>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              add();
            }}
            className="view-library"
          >
            {tool.value === 'notes' ? (
              <textarea
                rows={5}
                placeholder={label.value}
                aria-label={label.value}
                className="view-library"
                value={input.value ?? ''}
                onInput={(__event) => {
                  input.value = View.inputValue(__event.currentTarget, input.value);
                }}
              />
            ) : (
              <input
                placeholder={label.value}
                aria-label={label.value}
                maxLength={240}
                className="view-library"
                value={input.value ?? ''}
                onInput={(__event) => {
                  input.value = View.inputValue(__event.currentTarget, input.value);
                }}
              />
            )}
            {tool.value === 'words' ? (
              <input
                placeholder={t.value.meaning}
                aria-label={t.value.meaning}
                className="view-library"
                value={meaning.value ?? ''}
                onInput={(__event) => {
                  meaning.value = View.inputValue(__event.currentTarget, meaning.value);
                }}
              />
            ) : null}
            <div className={View.classes('study-row', 'view-library')}>
              <button
                disabled={!input.value.trim() || (tool.value === 'words' && !meaning.value.trim())}
                className={View.classes('solid', 'view-library')}
              >
                <Plus />
                {t.value.create}
              </button>
              {tool.value === 'words' && entries.value.length ? (
                <button
                  type="button"
                  onClick={() => {
                    reviewing.value = true;
                    index.value = 0;
                    flipped.value = false;
                  }}
                  className={View.classes('stroke', 'view-library')}
                >
                  <Layers />
                  {t.value.review}
                </button>
              ) : (
                <>
                  {tool.value === 'tasks' && study.value.tasks.some((task) => task.done) ? (
                    <button
                      type="button"
                      onClick={() => (study.value.tasks = study.value.tasks.filter((task) => !task.done))}
                      className={View.classes('stroke', 'view-library')}
                    >
                      {t.value.done}
                    </button>
                  ) : null}
                </>
              )}
            </div>
          </form>
          {View.items(entries.value).length ? (
            View.items(entries.value).map((item, i) => (
              <View.Fragment key={View.keyFor(i)}>
                {
                  <article className="view-library">
                    {typeof item === 'string' ? (
                      <p className={View.classes('text-body', 'view-library')}>{item}</p>
                    ) : (
                      <>
                        {'term' in item ? (
                          <p className="view-library">
                            <b className="view-library">{item.term}</b>
                            <br className="view-library" />
                            {item.meaning}
                          </p>
                        ) : (
                          <label className={View.classes(item.done && 'done', 'view-library')}>
                            <input
                              type="checkbox"
                              checked={item.done}
                              onChange={() => (item.done = !item.done)}
                              className="view-library"
                            />
                            {item.text}
                          </label>
                        )}
                      </>
                    )}
                    <button
                      title={t.value.remove}
                      aria-label={t.value.remove}
                      onClick={() => {
                        if (confirm(t.value.confirm)) entries.value.splice(i, 1);
                      }}
                      className={View.classes('icon', 'view-library')}
                    >
                      <Trash2 />
                    </button>
                  </article>
                }
              </View.Fragment>
            ))
          ) : (
            <p className={View.classes('muted', 'view-library')}>{t.value.nothing}</p>
          )}
        </>
      )}
    </section>
  );
});
export default Library;
