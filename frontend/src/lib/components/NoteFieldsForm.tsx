import * as View from '../react/view';
import { t } from '../i18n';
import { arrayToLines, linesToArray, type FieldSpec } from '../card-fields';
import Checkbox from './ui/Checkbox';
import Select from './ui/Select';
import HelpTip from './ui/HelpTip';
import RichTextField, { type RichFieldOptions } from './RichTextField';
import type { MediaItem } from '../api';
import type { MediaReference } from '../../editframe/runtime';

/**
 * Renders the field form of one note type.
 *
 * Field order and control shape come from the specs the caller builds from the stored note type, and this component
 * contains no per-note-type branching business logic; views therefore never hand fields to the user as raw JSON to edit.
 *
 * The card face fields render as a RichTextField: a sandboxed editing frame with the formatting and
 * insertion tools in the field's own header. Every other field stays a plain control: an answer,
 * a URL or the extra note is not card face content, and a formatting button there would write
 * markup into text that is compared or linked rather than rendered.
 */
interface Props {
  specs: FieldSpec[];
  /** Form model: written in place directly (the parent holds it with $state, deeply reactive). */
  fields: Record<string, unknown>;
  /**
   * The card face field names. Only a face field whose control is a textarea gets the rich-text editor;
   * without this prop no field gets it.
   */
  faceFields?: readonly string[];
  /** Prefix for generating data-testid: `<prefix>-<field name>`. */
  testIdPrefix?: string;
  /**
   * Presentation options per field name: sticky, collapsed, plain text, RTL, font and size.
   */
  fieldOptions?: Record<string, RichFieldOptions>;
  /**
   * Visible labels per field key. A key with no entry falls back to the machine field name.
   */
  labels?: Record<string, string>;
  /** Uploads one media file for the editor; without it the field inserts nothing by upload. */
  upload?: (file: File) => Promise<MediaReference>;
  /** Registers and returns one media library item chosen from a field's picker; without it a field has no picker. */
  pickMedia?: (item: MediaItem) => Promise<MediaReference>;
  /** Public id of the deck being edited, used to scope the picker's deck filter. */
  mediaDeckId?: string;
  /** The deck's frame media base, which the rich-text fields resolve stored media names against. */
  mediaBase?: string;
}
type ViewProps = Props;
const NoteFieldsForm = View.component<ViewProps>(function NoteFieldsForm(__input) {
  const specs = View.prop(__input, 'specs');
  const fields = View.prop(__input, 'fields');
  const faceFields = View.prop(__input, 'faceFields', () => []);
  const testIdPrefix = View.prop(__input, 'testIdPrefix', () => 'note-field' as const);
  const fieldOptions = View.prop(__input, 'fieldOptions', () => ({}));
  const labels = View.prop(__input, 'labels', () => ({}));
  const upload = View.prop(__input, 'upload');
  const pickMedia = View.prop(__input, 'pickMedia');
  const mediaDeckId = View.prop(__input, 'mediaDeckId', () => '' as const);
  const mediaBase = View.prop(__input, 'mediaBase', () => '' as const);

  /**
   * Fields needing syntax help → the language pack key for the help text. The help goes into a question-mark popover next to the label instead of into the label:
   * cloze syntax has several rules, and putting them in parentheses in the label stretches it into a paragraph that must be read every time you edit.
   */
  const fieldHelp: Record<string, string> = {
    text: 'note_help.text',
  };

  /** The options field is used both for editing "choices" and for picking the index of a multiple-choice answer. */
  const options = View.computed(() =>
    Array.isArray(fields.value.options)
      ? fields.value.options.map((item) => String(item)).filter((item) => item !== '')
      : [],
  );

  function asString(key: string): string {
    const value = fields.value[key];
    return typeof value === 'string' ? value : value === undefined || value === null ? '' : String(value);
  }

  /**
   * Display value of the number box. Strings are shown as-is: they are what the user has not finished typing (e.g. "-", "1e"),
   * and stay stored as-is when setNumber cannot parse them; if this displayed as empty, the input would be cleared on the first keystroke.
   */
  function asNumber(key: string): string {
    const value = fields.value[key];
    if (typeof value === 'number') return String(value);
    return typeof value === 'string' ? value : '';
  }

  /** Numeric input: an empty string deletes the key (the "not filled" semantics of an optional numeric field), otherwise the number is written. */
  function setNumber(key: string, raw: string): void {
    if (raw.trim() === '') {
      delete fields.value[key];
      return;
    }
    const parsed = Number(raw);
    fields.value[key] = Number.isFinite(parsed) ? parsed : raw;
  }

  function setString(key: string, raw: string): void {
    if (raw === '') delete fields.value[key];
    else fields.value[key] = raw;
  }

  function selectedIndexes(key: string): number[] {
    const value = fields.value[key];
    return Array.isArray(value) ? value.map((item) => Number(item)).filter((n) => Number.isInteger(n)) : [];
  }

  function toggleIndex(key: string, index: number, checked: boolean): void {
    const current = selectedIndexes(key);
    const next = checked ? [...current, index] : current.filter((item) => item !== index);
    fields.value[key] = next.sort((a, b) => a - b);
  }
  return () => (
    <>
      {View.items(specs.value).map((spec, __index) => (
        <View.Fragment key={View.keyFor(spec.key)}>
          {(() => {
            const helpKey = fieldHelp[spec.key];
            const fieldLabel = labels.value[spec.key] ?? t.value('note.fields.' + spec.key);
            return (
              <div className="block">
                {spec.control === 'bool' ? (
                  <div className="flex items-center gap-2">
                    <Checkbox
                      testId={[testIdPrefix.value, '-', spec.key].join('')}
                      checked={Boolean(fields.value[spec.key])}
                      onCheckedChange={(checked) => (fields.value[spec.key] = checked)}
                      label={fieldLabel}
                    />
                    <span className="text-sm text-foreground/80">{fieldLabel}</span>
                  </div>
                ) : (
                  <>
                    <div className="flex items-center gap-1">
                      <span className="min-w-0 text-sm font-medium text-foreground">{fieldLabel}</span>
                      {helpKey ? (
                        <HelpTip
                          testId={[testIdPrefix.value, '-', spec.key, '-help'].join('')}
                          label={fieldLabel}
                          text={t.value(helpKey)}
                        />
                      ) : null}
                    </div>
                    {spec.control === 'textarea' && faceFields.value.includes(spec.key) ? (
                      <div className="mt-1.5">
                        <RichTextField
                          value={asString(spec.key)}
                          label={fieldLabel}
                          testId={[testIdPrefix.value, '-', spec.key].join('')}
                          options={fieldOptions.value[spec.key]}
                          upload={upload.value}
                          pickMedia={pickMedia.value}
                          mediaDeckId={mediaDeckId.value}
                          mediaBase={mediaBase.value}
                          onvalue={(value) => setString(spec.key, value)}
                        />
                      </div>
                    ) : (
                      <>
                        {spec.control === 'textarea' ? (
                          <textarea
                            data-testid={[testIdPrefix.value, '-', spec.key].join('')}
                            rows={spec.key === 'extra' ? 3 : 5}
                            spellCheck="false"
                            value={asString(spec.key)}
                            onInput={(event) => setString(spec.key, event.currentTarget.value)}
                            className="field-input text-sm mt-1.5 block w-full"
                          />
                        ) : (
                          <>
                            {spec.control === 'lines' ? (
                              <textarea
                                data-testid={[testIdPrefix.value, '-', spec.key].join('')}
                                rows={4}
                                spellCheck="false"
                                value={arrayToLines(fields.value[spec.key])}
                                onInput={(event) => (fields.value[spec.key] = linesToArray(event.currentTarget.value))}
                                className="field-input text-sm mt-1.5 block w-full"
                              />
                            ) : (
                              <>
                                {spec.control === 'number' ? (
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    data-testid={[testIdPrefix.value, '-', spec.key].join('')}
                                    value={asNumber(spec.key)}
                                    onInput={(event) => setNumber(spec.key, event.currentTarget.value)}
                                    className="field-input text-sm mt-1.5 block w-full"
                                  />
                                ) : (
                                  <>
                                    {spec.control === 'index' ? (
                                      <>
                                        {options.value.length === 0 ? (
                                          <p className="mt-1.5 text-xs text-muted-foreground/70">
                                            {t.value('note_edit.options_first')}
                                          </p>
                                        ) : (
                                          <Select
                                            testId={[testIdPrefix.value, '-', spec.key].join('')}
                                            ariaLabel={t.value('note_edit.answer_index')}
                                            value={
                                              fields.value[spec.key] === undefined || fields.value[spec.key] === ''
                                                ? ''
                                                : String(fields.value[spec.key])
                                            }
                                            onValueChange={(value) => (fields.value[spec.key] = Number(value))}
                                            options={options.value.map((option, index) => ({
                                              value: String(index),
                                              label: `${index + 1}. ${option}`,
                                            }))}
                                            class="mt-1.5"
                                          />
                                        )}
                                      </>
                                    ) : (
                                      <>
                                        {spec.control === 'indexes' ? (
                                          <>
                                            {options.value.length === 0 ? (
                                              <p className="mt-1.5 text-xs text-muted-foreground/70">
                                                {t.value('note_edit.options_first')}
                                              </p>
                                            ) : (
                                              <ul className="mt-1.5 space-y-1.5">
                                                {View.items(options.value).map((option, index) => (
                                                  <View.Fragment key={View.keyFor(index)}>
                                                    {
                                                      <li className="flex items-center gap-2">
                                                        <Checkbox
                                                          testId={[testIdPrefix.value, '-', spec.key].join('')}
                                                          checked={selectedIndexes(spec.key).includes(index)}
                                                          onCheckedChange={(checked) =>
                                                            toggleIndex(spec.key, index, checked)
                                                          }
                                                          label={`${index + 1}. ${option}`}
                                                        />
                                                        <span className="text-sm text-foreground/80">
                                                          {index + 1}
                                                          {'. '}
                                                          {option}
                                                        </span>
                                                      </li>
                                                    }
                                                  </View.Fragment>
                                                ))}
                                              </ul>
                                            )}
                                          </>
                                        ) : (
                                          <input
                                            type="text"
                                            data-testid={[testIdPrefix.value, '-', spec.key].join('')}
                                            value={asString(spec.key)}
                                            onInput={(event) => setString(spec.key, event.currentTarget.value)}
                                            className="field-input text-sm mt-1.5 block w-full"
                                          />
                                        )}
                                      </>
                                    )}
                                  </>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </>
                )}
              </div>
            );
          })()}
        </View.Fragment>
      ))}
    </>
  );
});
export default NoteFieldsForm;
