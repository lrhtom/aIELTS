import * as View from '../react/view';
import { routeStore } from '../router';
import { RETURN_PARAM, safeReturnPath } from '../return-to';
import { t } from '../i18n';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import NoteTypeExamplePreview from '../components/NoteTypeExamplePreview';
import { guideSteps, syntaxRows } from '../note-type-syntax';
import { apiClient, type ApiClient, type NoteTypeConfig } from '../api';

interface ExampleTemplate {
  /** The template name, shown only when the example has more than one template. */
  name?: string;
  front: string;
  back: string;
}

interface Example {
  id: string;
  /** A cloze note type; every other example is a normal one. */
  cloze?: boolean;
  fields: string[];
  /** Fields the sample note leaves empty, to show what a template does without them. */
  blank?: string[];
  /** Whether the sample note carries tags (the catalog's `.tags` entry). */
  tags?: boolean;
  templates: ExampleTemplate[];
  css?: string;
  /** The answer control and its bindings, written as role → field. */
  control?: { name: string; bindings: Array<{ role: string; field: string }> };
}
type ViewProps = { client?: ApiClient };
const NoteTypeHelpView = View.component<ViewProps>(function NoteTypeHelpView(__input) {
  const client = View.prop(__input, 'client', () => apiClient);

  const deckId = View.computed(() => routeStore.value.params.id || '');

  // The note type page passes its own address so a visit from the note editor keeps its way back; without one the help
  // returns to the deck's note type page.
  const back = View.computed(
    () =>
      safeReturnPath(routeStore.value.query[RETURN_PARAM]) ?? `/decks/${encodeURIComponent(deckId.value)}/note-types`,
  );

  const answerSeparator = '{{FrontSide}}\n\n<hr id=answer>\n\n';

  const examples: Example[] = [
    {
      id: 'basic',
      fields: ['Front', 'Back'],
      templates: [{ front: '{{Front}}', back: `${answerSeparator}{{Back}}` }],
    },
    {
      id: 'reversed',
      fields: ['Front', 'Back'],
      templates: [
        { name: 'Card 1', front: '{{Front}}', back: `${answerSeparator}{{Back}}` },
        { name: 'Card 2', front: '{{Back}}', back: `${answerSeparator}{{Front}}` },
      ],
    },
    {
      id: 'optional_reverse',
      fields: ['Front', 'Back', 'Add Reverse'],
      templates: [
        { name: 'Card 1', front: '{{Front}}', back: `${answerSeparator}{{Back}}` },
        { name: 'Card 2', front: '{{#Add Reverse}}{{Back}}{{/Add Reverse}}', back: `${answerSeparator}{{Front}}` },
      ],
    },
    {
      id: 'cloze',
      cloze: true,
      fields: ['Text', 'Back Extra'],
      templates: [
        {
          name: 'Cloze',
          front: '{{cloze:Text}}',
          back: '{{cloze:Text}}\n\n{{#Back Extra}}\n<hr>\n{{Back Extra}}\n{{/Back Extra}}',
        },
      ],
    },
    {
      id: 'type_in',
      fields: ['Front', 'Back'],
      templates: [{ front: '{{Front}}\n\n{{type:Back}}', back: '{{Front}}\n\n<hr id=answer>\n\n{{type:Back}}' }],
    },
    {
      id: 'reading',
      fields: ['Expression', 'Meaning'],
      templates: [{ front: '{{kanji:Expression}}', back: '{{furigana:Expression}}\n\n<hr id=answer>\n\n{{Meaning}}' }],
    },
    {
      id: 'hint',
      fields: ['Front', 'Back', 'Example', 'Notes'],
      blank: ['Notes'],
      templates: [
        {
          front: '{{Front}}\n\n{{#Example}}\n<div class="example">{{hint:Example}}</div>\n{{/Example}}',
          back: `${answerSeparator}{{Back}}\n\n{{#Notes}}\n<div class="notes">{{Notes}}</div>\n{{/Notes}}\n{{^Notes}}\n<div class="notes">—</div>\n{{/Notes}}`,
        },
      ],
    },
    {
      id: 'tts',
      fields: ['Word', 'Meaning'],
      templates: [{ front: '{{Word}}\n{{tts zh_CN:Word}}', back: `${answerSeparator}{{Meaning}}` }],
    },
    {
      id: 'choice',
      fields: ['Question', 'Options', 'Answer'],
      templates: [{ front: '{{Question}}\n\n{{type:Options}}', back: '{{type:Options}}' }],
      control: {
        name: 'choice_single',
        bindings: [
          { role: 'options', field: 'Options' },
          { role: 'answer', field: 'Answer' },
        ],
      },
    },
    {
      id: 'style',
      fields: ['Front', 'Back'],
      tags: true,
      templates: [
        {
          front: '<div class="question">{{Front}}</div>',
          back: `${answerSeparator}<div class="answer">{{Back}}</div>\n<div class="meta">{{Deck}} · {{Tags}}</div>`,
        },
      ],
      css: [
        '.card {',
        '  font-family: system-ui, sans-serif;',
        '  font-size: 22px;',
        '  text-align: center;',
        '  color: #1f2937;',
        '  background: #ffffff;',
        '}',
        '.question { font-size: 28px; font-weight: 600; }',
        '.meta { margin-top: 24px; font-size: 13px; color: #6b7280; }',
        '/* Only the cards of the second template */',
        '.card2 .question { color: #2563eb; }',
        '/* Dark theme */',
        '.card.nightMode { color: #e5e7eb; background: #111827; }',
        '.nightMode .meta { color: #9ca3af; }',
      ].join('\n'),
    },
  ];

  const sections = ['concepts', 'steps', 'syntax', 'examples'] as const;

  /** The catalog key of one field of an example's sample note: the field name in lower case, spaces as underscores. */
  function fieldKey(example: Example, field: string): string {
    return `notetype_help.example.${example.id}.field.${field.toLowerCase().replaceAll(' ', '_')}`;
  }

  /** The example's sample note, keyed by field name; a blank field is the empty string. */
  function sampleFields(example: Example): Record<string, string> {
    return Object.fromEntries(
      example.fields.map((field) => [field, example.blank?.includes(field) ? '' : t.value(fieldKey(example, field))]),
    );
  }

  function sampleTags(example: Example): string[] {
    return example.tags ? t.value(`notetype_help.example.${example.id}.tags`).split(' ').filter(Boolean) : [];
  }

  /**
   * The sample note as the reader types it into the editor: one `Field: value` line per field, a value of several lines
   * indented below its field, an empty field marked as such, and the tags last.
   */
  function sampleText(example: Example): string {
    const values = sampleFields(example);
    const lines = example.fields.map((field) => {
      const value = values[field] ?? '';
      if (value === '') return `${field}: ${t.value('notetype_help.label.empty_value')}`;
      return value.includes('\n')
        ? `${field}:\n${value
            .split('\n')
            .map((line) => `  ${line}`)
            .join('\n')}`
        : `${field}: ${value}`;
    });
    const tags = sampleTags(example);
    if (tags.length) lines.push(`${t.value('notetype_help.label.tags')}: ${tags.join(' ')}`);
    return lines.join('\n');
  }

  /**
   * The example as an unsaved note type. Field and template ids are positional, because nothing stores them; an answer
   * control binds its roles to field ids, so the example's role → field-name bindings are translated here.
   */
  function exampleConfig(example: Example): NoteTypeConfig {
    const fieldId = (name: string) => `f${example.fields.indexOf(name)}`;
    const answer = example.control
      ? {
          control: example.control.name,
          bindings: Object.fromEntries(
            example.control.bindings.map((binding) => [binding.role, fieldId(binding.field)]),
          ),
        }
      : null;
    return {
      kind: example.cloze ? 'cloze' : 'normal',
      fields: example.fields.map((name, index) => ({
        id: `f${index}`,
        name,
        sticky: false,
        rtl: false,
        font: '',
        font_size: 0,
        description: '',
        plain_text: false,
        collapsed: false,
      })),
      templates: example.templates.map((template, index) => ({
        id: `t${index}`,
        name: template.name ?? `Card ${index + 1}`,
        qfmt: template.front,
        afmt: template.back,
        answer,
      })),
      css: example.css ?? '',
    };
  }

  function scrollTo(id: string): void {
    document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  return () =>
    (() => {
      const code = (text: string, testId?: string) => (
        <pre
          data-testid={testId}
          className="overflow-x-auto rounded-md border border-border bg-muted/50 px-3 py-2 font-mono text-xs leading-relaxed text-foreground whitespace-pre"
        >
          <code>{text}</code>
        </pre>
      );
      return (
        <Page
          as="section"
          testId="note-type-help-view"
          children={() => (
            <>
              <PageHeader
                title={t.value('notetype_help.title')}
                back={{ href: back.value, label: t.value('notetype_help.back'), testId: 'note-type-help-back' }}
              />
              <div className="max-w-3xl space-y-10 text-sm leading-relaxed">
                <p className="text-muted-foreground">{t.value('notetype.guide.intro')}</p>
                <nav
                  aria-label={t.value('notetype_help.toc')}
                  data-testid="note-type-help-toc"
                  className="flex flex-wrap gap-2"
                >
                  {View.items(sections).map((section, __index) => (
                    <View.Fragment key={View.keyFor(section)}>
                      {
                        <button
                          type="button"
                          onClick={() => scrollTo(`help-${section}`)}
                          className="rounded-full border border-border px-3 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground cursor-pointer"
                        >
                          {t.value(`notetype_help.${section}.title`)}
                        </button>
                      }
                    </View.Fragment>
                  ))}
                </nav>
                <section id="help-concepts" data-testid="note-type-help-concepts" className="scroll-mt-6 space-y-3">
                  <h2 className="text-lg font-semibold text-foreground">{t.value('notetype_help.concepts.title')}</h2>
                  <dl className="space-y-3">
                    {View.items(['note', 'field', 'type', 'template', 'card']).map((term, __index) => (
                      <View.Fragment key={View.keyFor(term)}>
                        {
                          <div>
                            <dt className="font-medium text-foreground">
                              {t.value(`notetype_help.concepts.${term}.term`)}
                            </dt>
                            <dd className="mt-0.5 text-muted-foreground">
                              {t.value(`notetype_help.concepts.${term}.text`)}
                            </dd>
                          </div>
                        }
                      </View.Fragment>
                    ))}
                  </dl>
                  <p className="rounded-md bg-brand-soft px-3 py-2 text-foreground">
                    {t.value('notetype_help.concepts.formula')}
                  </p>
                </section>
                <section id="help-steps" data-testid="note-type-help-steps" className="scroll-mt-6 space-y-3">
                  <h2 className="text-lg font-semibold text-foreground">{t.value('notetype_help.steps.title')}</h2>
                  <ol className="list-decimal space-y-2 pl-5 text-muted-foreground">
                    {View.items(guideSteps).map((step, __index) => (
                      <View.Fragment key={View.keyFor(step)}>
                        {<li data-testid={`note-type-help-step-${step}`}>{t.value(`notetype.guide.step.${step}`)}</li>}
                      </View.Fragment>
                    ))}
                  </ol>
                </section>
                <section id="help-syntax" data-testid="note-type-help-syntax" className="scroll-mt-6 space-y-3">
                  <h2 className="text-lg font-semibold text-foreground">{t.value('notetype_help.syntax.title')}</h2>
                  <p className="text-muted-foreground">{t.value('notetype_help.syntax.intro')}</p>
                  <div className="overflow-x-auto rounded-lg border border-border">
                    <table className="w-full text-xs">
                      <tbody>
                        {View.items(syntaxRows).map((row, __index) => (
                          <View.Fragment key={View.keyFor(row.key)}>
                            {
                              <tr className="border-t border-border first:border-t-0">
                                <td className="px-3 py-2 align-top font-mono whitespace-nowrap text-foreground">
                                  {row.code}
                                </td>
                                <td className="px-3 py-2 align-top text-muted-foreground">
                                  {t.value(`notetype.syntax.${row.key}`)}
                                </td>
                              </tr>
                            }
                          </View.Fragment>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
                <section id="help-examples" data-testid="note-type-help-examples" className="scroll-mt-6 space-y-6">
                  <div className="space-y-2">
                    <h2 className="text-lg font-semibold text-foreground">{t.value('notetype_help.examples.title')}</h2>
                    <p className="text-muted-foreground">{t.value('notetype_help.examples.intro')}</p>
                  </div>
                  {View.items(examples).map((example, index) => (
                    <View.Fragment key={View.keyFor(example.id)}>
                      {
                        <article
                          data-testid={`note-type-help-example-${example.id}`}
                          className="space-y-3 rounded-lg border border-border p-4"
                        >
                          <h3 className="font-semibold text-foreground">
                            {index + 1}
                            {'. '}
                            {t.value(`notetype_help.example.${example.id}.title`)}
                          </h3>
                          <p className="text-muted-foreground">{t.value(`notetype_help.example.${example.id}.desc`)}</p>
                          <div className="text-xs">
                            <span className="font-medium text-foreground">{t.value('notetype_help.label.fields')}</span>
                            {View.items(example.fields).map((field, __index) => (
                              <View.Fragment key={View.keyFor(field)}>
                                {
                                  <code className="ml-1.5 rounded bg-muted px-1.5 py-0.5 font-mono text-foreground">
                                    {field}
                                  </code>
                                }
                              </View.Fragment>
                            ))}
                          </div>
                          {example.control ? (
                            <div className="text-xs">
                              <span className="font-medium text-foreground">
                                {t.value('notetype_help.label.control')}
                              </span>
                              <span className="ml-1.5 text-muted-foreground">
                                {t.value(`notetype.answer.control.${example.control.name}`)}
                                {' · '}
                                {View.items(example.control.bindings).map((binding, bindingIndex) => (
                                  <View.Fragment key={View.keyFor(binding.role)}>
                                    {
                                      <>
                                        {bindingIndex > 0 ? ', ' : ''}
                                        {t.value(`notetype.answer.role.${binding.role}`)}
                                        {' → '}
                                        <code className="font-mono text-foreground">{binding.field}</code>
                                      </>
                                    }
                                  </View.Fragment>
                                ))}
                              </span>
                            </div>
                          ) : null}
                          {View.items(example.templates).map((template, templateIndex) => (
                            <View.Fragment key={View.keyFor(templateIndex)}>
                              {
                                <div className="space-y-2">
                                  {example.templates.length > 1 ? (
                                    <div className="text-xs font-medium text-foreground">
                                      {t.value('notetype_help.label.template', { name: template.name ?? '' })}
                                    </div>
                                  ) : null}
                                  <div className="grid gap-2 sm:grid-cols-2">
                                    <div className="min-w-0 space-y-1">
                                      <div className="text-xs text-muted-foreground">
                                        {t.value('notetype_help.label.front')}
                                      </div>
                                      {code(template.front)}
                                    </div>
                                    <div className="min-w-0 space-y-1">
                                      <div className="text-xs text-muted-foreground">
                                        {t.value('notetype_help.label.back')}
                                      </div>
                                      {code(template.back)}
                                    </div>
                                  </div>
                                </div>
                              }
                            </View.Fragment>
                          ))}
                          {example.css ? (
                            <div className="space-y-1">
                              <div className="text-xs text-muted-foreground">{t.value('notetype_help.label.css')}</div>
                              {code(example.css)}
                            </div>
                          ) : null}
                          <div className="space-y-1">
                            <div className="text-xs text-muted-foreground">{t.value('notetype_help.label.sample')}</div>
                            {code(sampleText(example), `note-type-help-sample-${example.id}`)}
                          </div>
                          <p className="rounded-md bg-muted/60 px-3 py-2 text-foreground">
                            <span className="font-medium">{t.value('notetype_help.label.result')}</span>{' '}
                            {t.value(`notetype_help.example.${example.id}.result`)}
                          </p>
                          {deckId.value ? (
                            <NoteTypeExamplePreview
                              client={client.value}
                              deckId={deckId.value}
                              config={exampleConfig(example)}
                              fields={sampleFields(example)}
                              tags={sampleTags(example)}
                              testId={`note-type-help-preview-${example.id}`}
                            />
                          ) : null}
                        </article>
                      }
                    </View.Fragment>
                  ))}
                </section>
              </div>
            </>
          )}
        />
      );
    })();
});
export default NoteTypeHelpView;
