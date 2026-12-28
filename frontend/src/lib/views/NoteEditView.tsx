import * as View from '../react/view';
import Skeleton from '../components/ui/Skeleton';
import { onMount, tick, untrack } from '../react/view';
import { routeStore, navigate, matchRoute } from '../router';
import { NOTE_TYPE_PARAM, RETURN_PARAM, safeReturnPath, withParam, withReturn, withoutParam } from '../return-to';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type { MediaItem, Note, NotePreviewCard, NoteType, NoteTypeField } from '../api';
import NoteFieldsForm from '../components/NoteFieldsForm';
import ImageOcclusionEditor from '../components/ImageOcclusionEditor';
import ClozeAlternativesEditor from '../components/ClozeAlternativesEditor';
import { firstImageSource } from '../image-occlusion/markup';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import Dialog from '../components/ui/Dialog';
import { toast } from '../components/ui/toast';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import CardFrame from '../components/CardFrame';
import { NOTE_PREVIEW_CSS, faceStyle } from '../card-frame';
import { emptyFields, type FieldSpec } from '../card-fields';
import type { RichFieldOptions } from '../components/RichTextField';
import type { MediaReference } from '../../editframe/runtime';
import { Check, ChevronLeft, ChevronRight, Eye, Pencil, Plus, Trash2, X } from 'lucide-react';

// Preview state machine: empty nothing entered yet / loading generating (the previous result may still be attached) / ready has a result /
// incomplete fields are not complete (server 400) / error fetching failed.
type PreviewStatus = 'empty' | 'loading' | 'ready' | 'incomplete' | 'error';

/** The landing result of one preview request: a success carries the cards, whose faces carry their own media base; a failure carries the state (400 = incomplete fields, anything else = fetch failure). */
type PreviewOutcome = { ok: true; cards: NotePreviewCard[] } | { ok: false; status: 'incomplete' | 'error' };
type ViewProps = {};
const NoteEditView = View.component<ViewProps>(function NoteEditView(__input) {
  // One implementation covers both create and edit: whether the address carries a noteId decides the mode, and every other part of the UI is identical item by item
  // (note type, fields with their own insertion tools, tags and live preview). A successful create always leaves the editor, leaving no second "create another" path.
  //
  // The fields come from the note type the deck stores, so any type - including one that matches no stock kind - is edited
  // and previewed with its own definitions. The editor never reads the card-kind catalog and never sends a kind.
  const deckId = View.computed(() => routeStore.value.params.id || '');
  const noteId = View.computed(() => routeStore.value.params.noteId || '');
  const isCreate = View.computed(() => noteId.value === '');

  // Where leaving the editor goes: back, cancel and a finished create all lead to the page that opened the editor when
  // it said so in the address (the review page does), and to the deck page otherwise.
  const returnTo = View.computed(
    () => safeReturnPath(routeStore.value.query[RETURN_PARAM]) ?? `/decks/${encodeURIComponent(deckId.value)}`,
  );
  const returnsToReview = View.computed(() => matchRoute(returnTo.value).route?.path === '/review');

  // The shortcut to the note type page opens its create dialog and carries this editor's address, so the
  // note type page can send the author back here. The address drops a type handed back by an earlier
  // detour: the note type page adds the one it creates this time.
  const returnHere = View.computed(() => {
    const search = routeStore.value.search;
    return withoutParam(`${routeStore.value.path}${search ? `?${search}` : ''}`, NOTE_TYPE_PARAM);
  });
  const newTypeHref = View.computed(() =>
    withReturn(`/decks/${encodeURIComponent(deckId.value)}/note-types?create=1`, returnHere.value),
  );

  // Debounce window of the live preview: the request fires about half a second after typing in the fields stops, avoiding a request per character.
  const PREVIEW_DEBOUNCE_MS = 500;

  const note = View.state<Note | null>(null);

  // The deck's note types, in the order the server returns them; the selected one supplies the fields.
  const noteTypes = View.state<NoteType[]>([]);
  const noteTypeId = View.state('');

  // The shortcut to edit the selected type opens the note type page on that type, with the same way back.
  const editTypeHref = View.computed(() =>
    withReturn(
      withParam(`/decks/${encodeURIComponent(deckId.value)}/note-types`, NOTE_TYPE_PARAM, noteTypeId.value),
      returnHere.value,
    ),
  );
  const fields = View.state<Record<string, unknown>>({});
  const tagsText = View.state('');

  // The note's origin link. It is not a field of the note type: the server keeps it in its own column.
  const sourceURL = View.state('');

  const loading = View.state(true);
  const saving = View.state(false);
  const loadError = View.state(false);
  const metaError = View.state(false);

  // Why the note type is unusable: the deck has none, or the edited note names one the deck no longer lists.
  const typeProblem = View.state<'' | 'empty' | 'missing'>('');

  // Delete confirmation: open, in flight, and the catalog key of the last failure shown inside the dialog.
  const deleteOpen = View.state(false);
  const deleting = View.state(false);
  const deleteError = View.state('');

  // Preview drawer below the desktop breakpoint. At lg and wider the same panel is the sticky second
  // column, so this state only decides whether it is on screen; it never adds a second HTML sink.
  const previewOpen = View.state(false);

  // The draft as it was loaded; null until the form is built. The note type shortcuts compare against it, because leaving
  // for the note type page discards whatever the author changed since.
  const baselineDraft = View.state<string | null>(null);

  // The note type page address waiting for the author to confirm discarding unsaved changes; null when no confirmation is open.
  const leaveTarget = View.state<string | null>(null);

  // The deck's frame media base for the rich-text fields; empty until it is fetched, or when frame media is unavailable.
  const fieldMediaBase = View.state('');
  const previewTrigger = View.state<HTMLButtonElement | null>(null);
  const previewStatus = View.state<PreviewStatus>('empty');
  const previewCards = View.state<NotePreviewCard[] | null>(null);

  // The preview shows one card at a time: a note type with many templates or a cloze with many numbers would otherwise
  // stack every card into one long column. The index survives a re-render while typing and is clamped when the
  // number of cards shrinks, so the author keeps looking at the card they picked.
  const previewIndex = View.state(0);
  const previewCount = View.computed(() => previewCards.value?.length ?? 0);
  const shownIndex = View.computed(() => Math.min(previewIndex.value, Math.max(previewCount.value - 1, 0)));
  const shownCard = View.computed(() => previewCards.value?.[shownIndex.value] ?? null);
  const pagerButton =
    'inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-40';
  const previewReady = View.state(false);

  // Non-reactive control slots: no state may be written after unmount; generation guarantees only the latest request can land.
  let disposed = false;
  let previewGeneration = 0;
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;

  /** The selected note type, or null while the list is still empty. */
  const selectedType = View.computed(() => noteTypes.value.find((entry) => entry.id === noteTypeId.value) ?? null);

  /** The selected type's fields in manifest order; the form and the save payload follow this order. */
  const fieldDefs = View.computed(() => selectedType.value?.config.fields ?? []);

  // A note type that declares a field called source_url edits it as that field; the separate input would write the same key.
  const typeDeclaresSource = View.computed(() =>
    fieldDefs.value.some((field) => field.id === 'source_url' || field.name === 'source_url'),
  );

  /**
   * Whether the type is Anki's image-occlusion type. The template of the stock type carries the canvas
   * container; the name and the two mandatory fields cover a renamed or hand-made copy. The stored markup
   * alone is not enough, because during creation the occlusion field is still empty.
   */
  function isImageOcclusionType(type: NoteType | null): boolean {
    if (!type) return false;
    if (
      type.config.templates.some((template) => `${template.qfmt}${template.afmt}`.includes('image-occlusion-container'))
    ) {
      return true;
    }
    if (type.name.trim().toLowerCase() === 'image occlusion') return true;
    const names = new Set(type.config.fields.map((field) => field.name));
    return names.has('Occlusion') && names.has('Image');
  }

  const occlusionType = View.computed(() => isImageOcclusionType(selectedType.value));

  /**
   * The field the mask editor owns. The stock type calls it "Occlusion"; a copy that renamed it is found by
   * the markup it already stores, and the first field is the fallback for an empty hand-made type.
   */
  const occlusionField = View.computed(() => {
    if (!occlusionType.value || !selectedType.value) return '';
    const fieldsOfType = selectedType.value.config.fields;
    const withMarkup = fieldsOfType.find(
      (field) =>
        typeof fields.value[field.name] === 'string' &&
        (fields.value[field.name] as string).includes('image-occlusion:'),
    );
    if (withMarkup) return withMarkup.name;
    return fieldsOfType.find((field) => /occlusion|mask/i.test(field.name))?.name ?? fieldsOfType[0]?.name ?? '';
  });

  /** The image under the masks: the type's "Image" field, or the first field that holds an image. */
  const occlusionImageSrc = View.computed(() => {
    if (!occlusionField.value || !selectedType.value) return '';
    const fieldsOfType = selectedType.value.config.fields.filter((field) => field.name !== occlusionField.value);
    const named = fieldsOfType.find((field) => field.name === 'Image');
    if (named) return firstImageSource(String(fields.value[named.name] ?? ''));
    for (const field of fieldsOfType) {
      const source = firstImageSource(String(fields.value[field.name] ?? ''));
      if (source) return source;
    }
    return '';
  });

  // Every note-type field is an HTML value, so the form uses one text control per field and every field gets the
  // rich-text editor. A field whose option says plain_text still renders as plain text inside that editor.
  // The occlusion field is left out while the mask editor owns it, and engram_meta is excluded because the
  // cloze alternatives editor manages it as raw JSON.
  const specs = View.computed<FieldSpec[]>(() =>
    fieldDefs.value
      .filter((field) => field.name !== occlusionField.value && field.name !== 'engram_meta')
      .map((field) => ({ key: field.name, control: 'textarea', required: false })),
  );
  const fieldLabels = View.computed(() =>
    Object.fromEntries(
      fieldDefs.value.filter((field) => field.name !== 'engram_meta').map((field) => [field.name, field.name]),
    ),
  );
  const fieldOptions = View.computed(() =>
    Object.fromEntries(
      fieldDefs.value.filter((field) => field.name !== 'engram_meta').map((field) => [field.name, optionsFor(field)]),
    ),
  );
  const faceFields = View.computed(() =>
    fieldDefs.value.filter((field) => field.name !== 'engram_meta').map((field) => field.name),
  );

  const hasMetaField = View.computed(() => fieldDefs.value.some((f) => f.name === 'engram_meta'));
  const clozeTemplate = View.computed(() =>
    selectedType.value?.config.templates.find((t) => t.answer?.control === 'cloze_blanks'),
  );
  const clozeTextFieldName = View.computed(() => {
    if (!clozeTemplate.value?.answer?.bindings) return '';
    const boundFieldID = clozeTemplate.value.answer.bindings['text'];
    if (!boundFieldID) return '';
    const field = fieldDefs.value.find((f) => f.id === boundFieldID || f.name === boundFieldID);
    return field?.name ?? '';
  });
  const showClozeAlternatives = View.computed(() => hasMetaField.value && Boolean(clozeTextFieldName.value));

  // Note type dropdown: the list and its order come from the server, empty while the metadata is not ready.
  const typeOptions = View.computed(() => noteTypes.value.map((entry) => ({ value: entry.id, label: entry.name })));

  // Stable signature of the field contents: a change to the note type or any field yields a new string, and the live preview reschedules off it.
  const signature = View.computed(() => JSON.stringify({ type: noteTypeId.value, fields: collectFields() }));

  // Draft signature: a change to the note type, the submitted fields or the tags yields a new string (tags use the parsed array, so changing only whitespace
  // does not count as a new change either). Saving is only responsible for the snapshot at the moment of submission, so it is used to tell whether the draft was already changed when the response lands.
  const draftSignature = View.computed(() =>
    JSON.stringify({
      type: noteTypeId.value,
      fields: collectFields(),
      tags: parseTags(),
      source: sourceURL.value.trim(),
    }),
  );

  /**
   * The field's presentation options. Each one comes from the stored note type, so a field keeps the
   * behaviour its author configured instead of a form-wide default.
   */
  function optionsFor(field: NoteTypeField): RichFieldOptions {
    return {
      sticky: field.sticky,
      collapsed: field.collapsed,
      plainText: field.plain_text,
      rtl: field.rtl,
      font: field.font || undefined,
      size: field.font_size > 0 ? field.font_size : undefined,
    };
  }

  /** Blank form model for one set of fields, keyed by field name. */
  function emptyNoteFields(defs: readonly NoteTypeField[]): Record<string, unknown> {
    return emptyFields(defs.map((field) => ({ key: field.name, control: 'textarea', required: false })));
  }

  function parseTags(): string[] {
    return tagsText.value
      .split(',')
      .map((tag) => tag.trim())
      .filter(Boolean);
  }

  /**
   * Form model → fields for submission. The keys are the selected note type's field names, which is what the note write
   * resolves to field ids. A field value is the HTML string the editor holds, sent unchanged; an empty field is omitted
   * because the note write fills a field the payload omits with the empty string.
   */
  function collectFields(): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(fields.value)) {
      if (typeof value === 'string' && value !== '') out[key] = value;
    }
    return out;
  }

  /**
   * The fields a save submits: the form's fields plus the origin link, which the note write moves into its own column.
   * An update always sends the link, so clearing the input clears it; a create sends it only when there is one.
   */
  function submittedFields(update: boolean): Record<string, string> {
    const out = collectFields();
    const source = sourceURL.value.trim();
    if (!typeDeclaresSource.value && (update || source !== '')) out.source_url = source;
    return out;
  }

  /**
   * Whether there is already previewable content: at least one field of the selected note type holds something.
   * An empty form sends no preview request; an incomplete one reaches the server and is reported as incomplete.
   */
  function hasContent(): boolean {
    return Object.keys(collectFields()).length > 0;
  }

  /**
   * Load one note's content into the form; the selected type comes from the note itself.
   *
   * A note response carries each field as its stored HTML string. A value of any other type is not converted: a response
   * from before this shape is left blank rather than turned into text, so saving cannot overwrite the stored HTML.
   */
  function adoptFields(loaded: Note, type: NoteType): void {
    noteTypeId.value = type.id;
    const next: Record<string, unknown> = {};
    for (const field of type.config.fields) {
      // The response keys field values by field id; accepting the name too keeps an older payload readable.
      const value = loaded.fields[field.id] ?? loaded.fields[field.name];
      next[field.name] = typeof value === 'string' ? value : '';
    }
    fields.value = next;
    tagsText.value = loaded.tags.join(', ');
    sourceURL.value = loaded.source_url ?? '';
  }

  /**
   * Fetches the deck's frame media base for the rich-text fields. The fields' frames have no session cookie, so a stored
   * image shows there only through this base. A failure leaves the base empty: the fields stay editable and only their
   * images do not load.
   */
  async function loadMediaBase(): Promise<void> {
    try {
      const base = await apiClient.frameMediaBase(deckId.value);
      if (!disposed) fieldMediaBase.value = base;
    } catch {
      if (!disposed) fieldMediaBase.value = '';
    }
  }

  async function load(): Promise<void> {
    void loadMediaBase();
    loading.value = true;
    loadError.value = false;
    metaError.value = false;
    typeProblem.value = '';
    // The deck's note types are the only field metadata: without them the form cannot be built.
    try {
      const response = await apiClient.listNoteTypes(deckId.value);
      if (disposed) return;
      noteTypes.value = response.note_types ?? [];
    } catch {
      if (disposed) return;
      metaError.value = true;
      previewReady.value = false;
      loading.value = false;
      return;
    }
    // The form is no longer initialized after unmount/a route change: late-arriving metadata must not write state or trigger the first-screen preview.
    if (disposed) return;
    try {
      if (isCreate.value) {
        // Creating never GETs with an empty id. The starting point is the type the note type page handed back
        // after creating it, and otherwise the first note type in the server's order. Edit mode ignores the
        // handed-back type: switching an existing note's type resets its fields, which only the author may decide.
        const requested = routeStore.value.query[NOTE_TYPE_PARAM];
        const initial = noteTypes.value.find((entry) => entry.id === requested) ?? noteTypes.value[0];
        if (!initial) {
          typeProblem.value = 'empty';
        } else {
          noteTypeId.value = initial.id;
          fields.value = emptyNoteFields(initial.config.fields);
          previewReady.value = true;
        }
      } else {
        // Read the target note directly by its public id; a note that does not belong to the deck in the address is treated as "does not exist", and cross-deck editing is forbidden.
        const loaded = await apiClient.getNote(noteId.value);
        if (disposed) return;
        const loadedNote = loaded && String(loaded.deck_id) === deckId.value ? loaded : null;
        note.value = loadedNote;
        if (!loadedNote) {
          loadError.value = true;
        } else {
          const type = noteTypes.value.find((entry) => entry.id === loadedNote.note_type);
          if (!type) {
            typeProblem.value = 'missing';
          } else {
            adoptFields(loadedNote, type);
            previewReady.value = true;
          }
        }
      }
    } catch {
      if (disposed) return;
      loadError.value = true;
    } finally {
      if (!disposed) {
        loading.value = false;
        baselineDraft.value = draftSignature.value;
      }
    }
  }

  /**
   * Follows a note type shortcut. With unsaved changes the click is held and a confirmation opens instead, because the
   * note type page replaces this one and the draft would be lost without a word. A modified click (new tab) is left to
   * the browser: it keeps this page and its draft.
   */
  function followTypeShortcut(event: React.MouseEvent, href: string): void {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (baselineDraft.value === null || draftSignature.value === baselineDraft.value) return;
    event.preventDefault();
    leaveTarget.value = href;
  }

  /**
   * Switch note type: reinitialize the fields for the new type. Old field names do not transfer, because a name means a
   * different field (or no field) in the new type, and keeping them would only submit content the new type cannot show.
   */
  function changeNoteType(next: string): void {
    const type = noteTypes.value.find((entry) => entry.id === next);
    if (!type) return;
    noteTypeId.value = type.id;
    fields.value = emptyNoteFields(type.config.fields);
  }

  /**
   * Uploads one file the rich-text editor's toolbar or a paste offered, and hands back the URL, the
   * deck media name and the mime type the server detected. The editor decides between an image and a
   * sound from the mime type, so a file whose name lies about its type is still inserted correctly.
   */
  async function uploadFieldMedia(file: File): Promise<MediaReference> {
    const uploaded = await apiClient.uploadDeckMedia(deckId.value, file);
    // The deck name is both the URL and the name: the editor's frame resolves it against the media base, and it is the
    // form a save stores, so the inserted reference shows at once and is not rewritten later.
    const name = uploaded.name ?? uploaded.sha256;
    return { url: name, name, mime: uploaded.mime };
  }

  /**
   * Registers one media library item's deck-scoped name for this note's deck and hands back the reference the editor
   * inserts. The response name is the canonical "<sha256>.<ext>" that a save stores, so the field refers to the picked
   * medium exactly as it would to one uploaded into the deck; the mime comes from the library's server response and
   * decides the markup (image, sound or link).
   */
  async function pickFieldMedia(item: MediaItem): Promise<MediaReference> {
    const registered = await apiClient.registerDeckMediaName(deckId.value, item.sha256);
    return { url: registered.name, name: registered.name, mime: item.mime };
  }

  /** The name the preview gives one card: its template, and for a cloze card also its cloze number. */
  function previewCardName(card: NotePreviewCard): string {
    return card.cloze_ordinal > 0
      ? t.value('note_preview.cloze_name', { template: card.template, ordinal: card.cloze_ordinal })
      : card.template;
  }

  /** Steps the preview by one card; the buttons are disabled at both ends, so the index never wraps. */
  function stepPreview(delta: number): void {
    previewIndex.value = Math.min(Math.max(shownIndex.value + delta, 0), Math.max(previewCount.value - 1, 0));
  }

  /** Opens the preview drawer below the desktop breakpoint, leaving focus where the author was typing. */
  function openPreview(trigger: HTMLButtonElement): void {
    previewTrigger.value = trigger;
    previewOpen.value = true;
  }

  /** Closes the preview drawer and returns focus to the header button that opened it. */
  function closePreview(): void {
    if (!previewOpen.value) return;
    previewOpen.value = false;
    const trigger = previewTrigger.value;
    previewTrigger.value = null;
    if (trigger) void tick().then(() => trigger.focus());
  }

  function handleWindowKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !previewOpen.value) return;
    // The delete dialog closes itself on Esc; a key press it already answered must not also shut the drawer.
    if (deleteOpen.value) return;
    closePreview();
  }

  /**
   * Preview scheduling: clear the pending one, advance generation, then queue a new one after the debounce window.
   * When there is a previous result it is kept and only the state is marked as generating — the preview never flashes blank while rescheduling.
   */
  function schedulePreview(): void {
    if (debounceTimer !== null) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    const generation = ++previewGeneration;
    if (!hasContent()) {
      previewStatus.value = 'empty';
      previewCards.value = null;
      return;
    }
    previewStatus.value = 'loading';
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      void runPreview(generation);
    }, PREVIEW_DEBOUNCE_MS);
  }

  /**
   * Lands one preview result if it is still the newest generation. The faces are rendered by the frame, which typesets and
   * enhances its own document, so a stale result is simply discarded here: the newest generation is always the last one to
   * write the state, and no later round can rewrite the DOM a newer card already replaced.
   */
  function commitPreview(generation: number, outcome: PreviewOutcome): void {
    if (disposed || generation !== previewGeneration) return;
    if (!outcome.ok) {
      previewCards.value = null;
      previewStatus.value = outcome.status;
      return;
    }
    previewCards.value = outcome.cards;
    previewStatus.value = 'ready';
  }

  /** Fetch one preview. Before landing it first confirms it is still the newest generation; stale results and stale errors are both discarded. */
  async function runPreview(generation: number): Promise<void> {
    if (disposed || generation !== previewGeneration) return;
    const requestType = noteTypeId.value;
    const requestFields = collectFields();
    let outcome: PreviewOutcome;
    try {
      // The preview faces are rendered by the frame, so the request asks for frame-ready HTML and its media base.
      const response = await apiClient.previewNote(deckId.value, requestType, requestFields, { frame: true });
      if (disposed || generation !== previewGeneration) return;
      outcome = { ok: true, cards: response.cards };
    } catch (err) {
      if (disposed || generation !== previewGeneration) return;
      // 400 means "the fields are not complete yet / the note type cannot render", expressed separately from a fetch failure.
      outcome = { ok: false, status: err instanceof ApiClientError && err.status === 400 ? 'incomplete' : 'error' };
    }
    commitPreview(generation, outcome);
  }

  /** Submission entry: create and edit share one path and fork only in the landing action; duplicate submissions are ignored outright while in flight. */
  async function submit(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    if (saving.value) return;
    if (isCreate.value) await create();
    else await save();
  }

  /** Edit save: update in place, keeping the card identity and the tag state, without navigating. */
  async function save(): Promise<void> {
    if (!note.value) return;
    // Freeze the draft at the instant of submission: the response is only responsible for this snapshot.
    const submitted = draftSignature.value;
    saving.value = true;
    try {
      const updated = await apiClient.updateNote(note.value.id, {
        note_type: noteTypeId.value,
        fields: submittedFields(true),
        tags: parseTags(),
      });
      if (disposed) return;
      // Identity lands first: even if the draft was changed while the request was in flight, later saves still point at the same card.
      note.value = updated;
      if (draftSignature.value === submitted) {
        // No new input during the request: the response can safely be collected into the form and reported as saved.
        const type = noteTypes.value.find((entry) => entry.id === updated.note_type) ?? selectedType.value;
        if (type) adoptFields(updated, type);
        toast.success(t.value('note_edit.saved'));
      }
      // The draft has already been changed: keep what the user is typing (do not adopt it) and do not falsely report "saved".
    } catch (err) {
      if (disposed) return;
      reportSaveError(err);
    } finally {
      if (!disposed) saving.value = false;
    }
  }

  /**
   * Deletes the note being edited, then leaves for the return page. The editor's own history entry is
   * replaced rather than kept: going back to it would only show a note that no longer exists.
   */
  async function deleteCurrent(): Promise<void> {
    if (!note.value || deleting.value) return;
    deleting.value = true;
    deleteError.value = '';
    try {
      await apiClient.deleteNote(note.value.id);
      if (disposed) return;
      deleteOpen.value = false;
      toast.success(t.value('notes.delete_success'));
      navigate(returnTo.value, true);
    } catch (err) {
      if (disposed) return;
      deleteError.value =
        err instanceof ApiClientError && err.code === 'insufficient_role'
          ? 'error.forbidden'
          : err instanceof ApiClientError && err.code === 'not_found'
            ? 'error.not_found'
            : 'error.unknown';
    } finally {
      if (!disposed) deleting.value = false;
    }
  }

  /** Save failure message: 400 means invalid content, so an actionable reason is given; everything else reports the generic failure. */
  function reportSaveError(err: unknown): void {
    const invalid = err instanceof ApiClientError && err.status === 400;
    if (isCreate.value) toast.error(t.value(invalid ? 'note_create.invalid' : 'note_create.failed'));
    else toast.error(t.value(invalid ? 'note_edit.invalid' : 'note_edit.failed'));
  }

  /** Create: it only leaves the editor once creation is confirmed successful (not dry_run, created==1, no per-row errors). */
  async function create(): Promise<void> {
    saving.value = true;
    try {
      const result = await apiClient.createNotes(deckId.value, {
        notes: [{ note_type: noteTypeId.value, fields: submittedFields(false), tags: parseTags() }],
      });
      // The user left while the request was in flight (route change/unmount): no more state writes, and do not pull them to the return page either.
      if (disposed) return;
      if (result.dry_run || result.created !== 1 || result.errors.length > 0) {
        reportSaveError(null);
        return;
      }
      navigate(returnTo.value);
    } catch (err) {
      if (disposed) return;
      reportSaveError(err);
    } finally {
      if (!disposed) saving.value = false;
    }
  }

  // Live preview trigger point: after loading completes (the first-screen preview), every change to the note type or the field contents reschedules once.
  // The scheduling is wrapped in untrack: scheduling reads previewCards/previewStatus, and if those were recorded as dependencies it would form
  // a self-exciting loop of "preview finished → schedule another preview"; the only real dependencies are previewReady and signature.
  View.watch(() => {
    if (!previewReady.value) return;
    const current = signature.value;
    void current;
    untrack(() => schedulePreview());
  });

  onMount(() => {
    void load();
    return () => {
      // Unmount/route change: stop the pending debounce and make every in-flight callback exit before writing state.
      disposed = true;
      if (debounceTimer !== null) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
    };
  });
  return () => (
    <>
      {' '}
      <View.Listener target="window" event="keydown" handler={handleWindowKeydown} />{' '}
      <Page
        as="section"
        class="pb-0"
        children={() => (
          <>
            <PageHeader
              title={isCreate.value ? t.value('note_create.title') : t.value('note_edit.title')}
              back={{
                href: returnTo.value,
                label: returnsToReview.value ? t.value('note_edit.back_review') : t.value('note_edit.back'),
                testId: 'note-edit-back',
              }}
              actions={() => (
                <Button
                  variant="outline"
                  size="lg"
                  testId="note-preview-toggle"
                  ariaExpanded={previewOpen.value}
                  ariaControls="note-preview-panel"
                  onclick={(event) => openPreview(event.currentTarget as HTMLButtonElement)}
                  class="lg:hidden"
                  children={() => (
                    <>
                      <Eye aria-hidden="true" className="size-4" />
                      <span>{t.value('note_preview.title')}</span>
                    </>
                  )}
                />
              )}
            />
            {loading.value ? (
              <Skeleton testId="note-edit-loading" label={t.value('note_edit.loading')} lines={6} />
            ) : (
              <>
                {!isCreate.value && loadError.value && !note.value ? (
                  <p role="alert" data-testid="note-edit-not-found" className="text-sm text-destructive-foreground">
                    {t.value('note_edit.not_found')}
                  </p>
                ) : (
                  <>
                    {metaError.value ? (
                      <p
                        role="alert"
                        data-testid="note-edit-metadata-error"
                        className="text-sm text-destructive-foreground"
                      >
                        {t.value('common.error')}
                      </p>
                    ) : (
                      <>
                        {typeProblem.value === 'empty' ? (
                          <>
                            <p role="alert" data-testid="note-edit-no-types" className="text-sm text-muted-foreground">
                              {t.value('note_edit.type.empty')}
                            </p>
                            <Button
                              variant="outline"
                              size="lg"
                              href={newTypeHref.value}
                              testId="note-edit-new-type"
                              class="mt-4"
                              children={() => (
                                <>
                                  <Plus aria-hidden="true" className="size-4" />
                                  <span>{t.value('note_edit.type.create')}</span>
                                </>
                              )}
                            />
                          </>
                        ) : (
                          <>
                            {typeProblem.value === 'missing' ? (
                              <p
                                role="alert"
                                data-testid="note-edit-type-missing"
                                className="text-sm text-destructive-foreground"
                              >
                                {t.value('note_edit.type.missing')}
                              </p>
                            ) : (
                              <>
                                <form onSubmit={submit} data-testid="note-editor-form">
                                  <div className="grid gap-8 lg:grid-cols-2 lg:items-start">
                                    {' '}
                                    <div className="min-w-0 space-y-8">
                                      <div className="space-y-5">
                                        {' '}
                                        <div>
                                          <div className="flex items-center justify-between gap-3">
                                            {noteTypes.value.length > 1 ? (
                                              <span className="block text-sm font-medium text-foreground">
                                                {t.value('note_edit.type.label')}
                                              </span>
                                            ) : (
                                              <span
                                                data-testid="note-edit-type-name"
                                                className="min-w-0 truncate text-sm text-muted-foreground"
                                              >
                                                {t.value('note_edit.type.current', {
                                                  name: selectedType.value?.name ?? '',
                                                })}
                                              </span>
                                            )}
                                            <div className="-mr-2 flex shrink-0 items-center gap-1">
                                              {noteTypeId.value ? (
                                                <Button
                                                  variant="ghost"
                                                  size="xs"
                                                  href={editTypeHref.value}
                                                  testId="note-edit-edit-type"
                                                  onclick={(event) => followTypeShortcut(event, editTypeHref.value)}
                                                  children={() => (
                                                    <>
                                                      <Pencil aria-hidden="true" className="size-3.5" />
                                                      <span>{t.value('note_edit.type.edit')}</span>
                                                    </>
                                                  )}
                                                />
                                              ) : null}
                                              <Button
                                                variant="ghost"
                                                size="xs"
                                                href={newTypeHref.value}
                                                testId="note-edit-new-type"
                                                onclick={(event) => followTypeShortcut(event, newTypeHref.value)}
                                                children={() => (
                                                  <>
                                                    <Plus aria-hidden="true" className="size-3.5" />
                                                    <span>{t.value('note_edit.type.create')}</span>
                                                  </>
                                                )}
                                              />
                                            </div>
                                          </div>
                                          {noteTypes.value.length > 1 ? (
                                            <>
                                              <Select
                                                testId="note-edit-type"
                                                value={noteTypeId.value}
                                                onValueChange={changeNoteType}
                                                options={typeOptions.value}
                                                class="mt-1.5 w-full"
                                              />
                                              <p className="mt-1.5 text-xs text-muted-foreground">
                                                {t.value('note_edit.type.hint')}
                                              </p>
                                            </>
                                          ) : null}
                                        </div>
                                        <NoteFieldsForm
                                          specs={specs.value}
                                          fields={fields.value}
                                          faceFields={faceFields.value}
                                          fieldOptions={fieldOptions.value}
                                          labels={fieldLabels.value}
                                          testIdPrefix="note-field"
                                          upload={uploadFieldMedia}
                                          pickMedia={pickFieldMedia}
                                          mediaDeckId={deckId.value}
                                          mediaBase={fieldMediaBase.value}
                                        />
                                        {occlusionField.value ? (
                                          <ImageOcclusionEditor
                                            value={
                                              typeof fields.value[occlusionField.value] === 'string'
                                                ? (fields.value[occlusionField.value] as string)
                                                : ''
                                            }
                                            imageSrc={occlusionImageSrc.value}
                                            onchange={(next) => {
                                              fields.value[occlusionField.value] = next;
                                            }}
                                          />
                                        ) : null}
                                        {showClozeAlternatives.value && clozeTextFieldName.value ? (
                                          <ClozeAlternativesEditor
                                            textFieldValue={
                                              typeof fields.value[clozeTextFieldName.value] === 'string'
                                                ? (fields.value[clozeTextFieldName.value] as string)
                                                : ''
                                            }
                                            metaValue={
                                              typeof fields.value['engram_meta'] === 'string'
                                                ? (fields.value['engram_meta'] as string)
                                                : ''
                                            }
                                            onchange={(next) => {
                                              fields.value['engram_meta'] = next;
                                            }}
                                          />
                                        ) : null}
                                        <label className="block text-sm font-medium text-foreground">
                                          {t.value('note_edit.tags')}{' '}
                                          <input
                                            data-testid="note-tags-editor"
                                            className="field-input text-sm mt-1.5 w-full"
                                            value={tagsText.value ?? ''}
                                            onInput={(__event) => {
                                              tagsText.value = View.inputValue(__event.currentTarget, tagsText.value);
                                            }}
                                          />
                                        </label>
                                        {!typeDeclaresSource.value ? (
                                          <label className="block text-sm font-medium text-foreground">
                                            {t.value('note.fields.source_url')}{' '}
                                            <input
                                              data-testid="note-source-url"
                                              type="text"
                                              inputMode="url"
                                              autoComplete="off"
                                              spellCheck="false"
                                              placeholder="https://"
                                              className="field-input text-sm mt-1.5 w-full"
                                              value={sourceURL.value ?? ''}
                                              onInput={(__event) => {
                                                sourceURL.value = View.inputValue(
                                                  __event.currentTarget,
                                                  sourceURL.value,
                                                );
                                              }}
                                            />
                                          </label>
                                        ) : null}
                                      </div>
                                    </div>{' '}
                                    <div
                                      className={
                                        previewOpen.value ? 'min-w-0' : 'hidden min-w-0 lg:sticky lg:top-6 lg:block'
                                      }
                                    >
                                      {previewOpen.value ? (
                                        <>
                                          {' '}
                                          <div
                                            data-testid="note-preview-backdrop"
                                            aria-hidden="true"
                                            onClick={() => closePreview()}
                                            className="fixed inset-0 z-30 bg-overlay backdrop-blur-[2px] lg:hidden"
                                          />
                                        </>
                                      ) : null}
                                      <div
                                        id="note-preview-panel"
                                        data-testid="note-preview-panel"
                                        data-open={previewOpen.value ? 'true' : undefined}
                                        role="region"
                                        aria-labelledby="note-preview-heading"
                                        className={
                                          previewOpen.value
                                            ? 'fixed inset-x-0 bottom-0 z-40 flex max-h-[85vh] flex-col overflow-hidden rounded-t-xl border-t border-border bg-surface shadow-2xl max-lg:animate-in max-lg:fade-in-0 max-lg:slide-in-from-bottom-4 max-lg:duration-200 lg:static lg:z-auto lg:max-h-[calc(100vh-3rem)] lg:rounded-lg lg:border lg:shadow-none'
                                            : 'hidden max-h-[calc(100vh-3rem)] flex-col overflow-hidden rounded-lg border border-border bg-surface lg:flex'
                                        }
                                      >
                                        <div className="flex shrink-0 items-center gap-3 border-b border-border px-4 py-2.5">
                                          {' '}
                                          <h2
                                            id="note-preview-heading"
                                            className="text-sm font-semibold text-foreground"
                                          >
                                            {t.value('note_preview.title')}
                                          </h2>{' '}
                                          <div
                                            aria-live="polite"
                                            className="ml-auto min-w-0 truncate text-right text-xs"
                                          >
                                            {previewStatus.value === 'incomplete' ? (
                                              <p
                                                data-testid="note-preview-incomplete"
                                                role="status"
                                                className="text-warning"
                                              >
                                                {t.value('note_preview.incomplete')}
                                              </p>
                                            ) : (
                                              <>
                                                {previewStatus.value === 'error' ? (
                                                  <p
                                                    data-testid="note-preview-error"
                                                    role="alert"
                                                    className="text-destructive-foreground"
                                                  >
                                                    {t.value('note_preview.failed')}
                                                  </p>
                                                ) : (
                                                  <>
                                                    {previewStatus.value === 'loading' && !previewCards.value ? (
                                                      <p
                                                        data-testid="note-preview-loading"
                                                        role="status"
                                                        className="text-muted-foreground"
                                                      >
                                                        {t.value('note_preview.loading')}
                                                      </p>
                                                    ) : null}
                                                  </>
                                                )}
                                              </>
                                            )}
                                            {previewStatus.value === 'loading' && previewCards.value ? (
                                              <p
                                                data-testid="note-preview-updating"
                                                role="status"
                                                className="text-muted-foreground"
                                              >
                                                {t.value('note_preview.updating')}
                                              </p>
                                            ) : null}
                                          </div>{' '}
                                          <button
                                            type="button"
                                            data-testid="note-preview-close"
                                            aria-label={t.value('note_preview.close')}
                                            title={t.value('note_preview.close')}
                                            onClick={() => closePreview()}
                                            className="inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring lg:hidden"
                                          >
                                            <X aria-hidden="true" className="size-4" />
                                          </button>
                                        </div>{' '}
                                        {shownCard.value && previewCount.value > 1 ? (
                                          <div
                                            data-testid="note-preview-pager"
                                            className="flex shrink-0 items-center gap-2 border-b border-border px-2 py-1.5"
                                          >
                                            <button
                                              type="button"
                                              data-testid="note-preview-prev"
                                              aria-label={t.value('note_preview.prev')}
                                              title={t.value('note_preview.prev')}
                                              disabled={shownIndex.value === 0}
                                              onClick={() => stepPreview(-1)}
                                              className={pagerButton}
                                            >
                                              <ChevronLeft aria-hidden="true" className="size-4" />
                                            </button>
                                            <p
                                              aria-live="polite"
                                              className="min-w-0 flex-1 truncate text-center text-xs"
                                            >
                                              <span
                                                data-testid="note-preview-position"
                                                className="font-medium text-foreground tabular-nums"
                                              >
                                                {t.value('note_preview.position', {
                                                  current: shownIndex.value + 1,
                                                  total: previewCount.value,
                                                })}
                                              </span>
                                              <span aria-hidden="true" className="text-muted-foreground">
                                                {' · '}
                                              </span>
                                              <span
                                                data-testid="note-preview-card-name"
                                                className="text-muted-foreground"
                                              >
                                                {previewCardName(shownCard.value)}
                                              </span>
                                            </p>
                                            <button
                                              type="button"
                                              data-testid="note-preview-next"
                                              aria-label={t.value('note_preview.next')}
                                              title={t.value('note_preview.next')}
                                              disabled={shownIndex.value >= previewCount.value - 1}
                                              onClick={() => stepPreview(1)}
                                              className={pagerButton}
                                            >
                                              <ChevronRight aria-hidden="true" className="size-4" />
                                            </button>
                                          </div>
                                        ) : null}
                                        <div className="min-h-0 flex-1 overflow-y-auto p-4">
                                          {previewStatus.value === 'empty' ? (
                                            <p
                                              data-testid="note-preview-empty"
                                              className="py-8 text-center text-sm text-muted-foreground"
                                            >
                                              {t.value('note_preview.empty')}
                                            </p>
                                          ) : null}
                                          {shownCard.value
                                            ? (() => {
                                                const card = shownCard.value;
                                                const index = shownIndex.value;
                                                return (
                                                  <>
                                                    {' '}
                                                    <div
                                                      data-testid="note-preview-result"
                                                      aria-busy={previewStatus.value === 'loading'}
                                                      className={[
                                                        'space-y-4 transition-opacity duration-150 ',
                                                        previewStatus.value === 'loading' ? 'opacity-60' : '',
                                                      ].join('')}
                                                    >
                                                      <div className="divide-y divide-border overflow-hidden rounded-md border border-border bg-background">
                                                        <div
                                                          data-testid={['note-preview-front-', index].join('')}
                                                          className="space-y-2 p-4"
                                                        >
                                                          <h3 className="text-xs font-medium text-muted-foreground">
                                                            {t.value('note_preview.front')}
                                                          </h3>{' '}
                                                          <CardFrame
                                                            html={card.front.html}
                                                            css={faceStyle(NOTE_PREVIEW_CSS, card.front.css)}
                                                            bodyClass={card.front.body_class}
                                                            side="question"
                                                            mediaBase={card.front.media_base}
                                                            autoplay={card.front.autoplay ?? false}
                                                            avTags={card.front.av_tags ?? []}
                                                            title={t.value('note_preview.front')}
                                                            focusAnswer={false}
                                                          />
                                                        </div>
                                                        <div
                                                          data-testid={['note-preview-back-', index].join('')}
                                                          className="space-y-2 p-4"
                                                        >
                                                          <h3 className="text-xs font-medium text-muted-foreground">
                                                            {t.value('note_preview.back')}
                                                          </h3>{' '}
                                                          <CardFrame
                                                            html={card.back.html}
                                                            css={faceStyle(NOTE_PREVIEW_CSS, card.back.css)}
                                                            bodyClass={card.back.body_class}
                                                            side="answer"
                                                            mediaBase={card.back.media_base}
                                                            autoplay={card.back.autoplay ?? false}
                                                            avTags={card.back.av_tags ?? []}
                                                            title={t.value('note_preview.back')}
                                                          />
                                                        </div>
                                                      </div>
                                                    </div>
                                                  </>
                                                );
                                              })()
                                            : null}
                                        </div>
                                      </div>
                                    </div>
                                  </div>{' '}
                                  <div className="sticky bottom-0 z-10 -mx-4 mt-8 flex flex-wrap items-center gap-3 border-t border-border bg-background/90 px-4 py-3 backdrop-blur-md sm:-mx-8 sm:px-8">
                                    <Button
                                      type="submit"
                                      size="lg"
                                      testId="note-submit"
                                      loading={saving.value}
                                      children={() => (
                                        <>
                                          {isCreate.value ? (
                                            <Plus aria-hidden="true" className="size-4" />
                                          ) : (
                                            <Check aria-hidden="true" className="size-4" />
                                          )}
                                          <span>
                                            {isCreate.value ? t.value('note_create.submit') : t.value('note_edit.save')}
                                          </span>
                                        </>
                                      )}
                                    />
                                    <Button
                                      variant="ghost"
                                      size="lg"
                                      testId="note-cancel"
                                      onclick={() => navigate(returnTo.value)}
                                      children={() => <>{t.value('note_edit.cancel')}</>}
                                    />
                                    {!isCreate.value && note.value ? (
                                      <>
                                        {' '}
                                        <Button
                                          variant="danger-outline"
                                          size="lg"
                                          testId="note-delete"
                                          disabled={saving.value}
                                          onclick={() => {
                                            deleteError.value = '';
                                            deleteOpen.value = true;
                                          }}
                                          class="ml-auto"
                                          children={() => (
                                            <>
                                              <Trash2 aria-hidden="true" className="size-4" />
                                              <span>{t.value('notes.delete')}</span>
                                            </>
                                          )}
                                        />
                                      </>
                                    ) : null}
                                  </div>
                                </form>
                                <Dialog
                                  open={deleteOpen.value}
                                  onOpenChange={(open) => {
                                    if (!open && !deleting.value) deleteOpen.value = false;
                                  }}
                                  title={t.value('notes.delete_confirm')}
                                  description={t.value('notes.delete_desc')}
                                  testId="note-edit-delete-dialog"
                                  size="sm"
                                  children={() => (
                                    <>
                                      {deleteError.value ? (
                                        <p
                                          role="alert"
                                          data-testid="note-edit-delete-error"
                                          className="text-sm text-destructive-foreground"
                                        >
                                          {t.value(deleteError.value)}
                                        </p>
                                      ) : null}
                                      <div className="mt-2 flex items-center justify-end gap-2">
                                        <Button
                                          type="button"
                                          variant="outline"
                                          size="lg"
                                          disabled={deleting.value}
                                          onclick={() => (deleteOpen.value = false)}
                                          children={() => <>{t.value('note_edit.cancel')}</>}
                                        />
                                        <Button
                                          type="button"
                                          variant="danger"
                                          size="lg"
                                          testId="note-edit-delete-confirm"
                                          loading={deleting.value}
                                          onclick={() => void deleteCurrent()}
                                          children={() => (
                                            <>
                                              <Trash2 aria-hidden="true" className="size-4" />
                                              <span>{t.value('notes.delete')}</span>
                                            </>
                                          )}
                                        />
                                      </div>
                                    </>
                                  )}
                                />
                                <Dialog
                                  open={leaveTarget.value !== null}
                                  onOpenChange={(open) => {
                                    if (!open) leaveTarget.value = null;
                                  }}
                                  title={t.value('note_edit.leave.title')}
                                  description={t.value('note_edit.leave.desc')}
                                  testId="note-edit-leave-dialog"
                                  size="sm"
                                  children={() => (
                                    <div className="mt-2 flex items-center justify-end gap-2">
                                      <Button
                                        type="button"
                                        variant="outline"
                                        size="lg"
                                        testId="note-edit-leave-cancel"
                                        onclick={() => (leaveTarget.value = null)}
                                        children={() => <>{t.value('note_edit.cancel')}</>}
                                      />
                                      <Button
                                        type="button"
                                        variant="danger"
                                        size="lg"
                                        testId="note-edit-leave-confirm"
                                        onclick={() => {
                                          const target = leaveTarget.value;
                                          leaveTarget.value = null;
                                          if (target) navigate(target);
                                        }}
                                        children={() => <>{t.value('note_edit.leave.confirm')}</>}
                                      />
                                    </div>
                                  )}
                                />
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
      />
    </>
  );
});
export default NoteEditView;
