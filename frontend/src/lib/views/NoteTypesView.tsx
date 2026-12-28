import * as View from '../react/view';
import { onMount } from '../react/view';
import { routeStore } from '../router';
import { NOTE_TYPE_PARAM, RETURN_PARAM, safeReturnPath, withParam, withReturn, withoutParam } from '../return-to';
import { syntaxRows } from '../note-type-syntax';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import type {
  AnswerControl,
  AnswerControlRole,
  ChangeNoteTypeResult,
  EmptyCard,
  EmptyCardCleanupResult,
  NoteType,
  NoteTypeConfig,
  NoteTypeField,
  NoteTypeImpact,
  NoteTypePreviewResponse,
  NoteTypePurgeImpact,
  NoteTypeStock,
  NoteTypeTemplate,
} from '../api';
import Button from '../components/ui/Button';
import Dialog from '../components/ui/Dialog';
import Select from '../components/ui/Select';
import Skeleton from '../components/ui/Skeleton';
import Page from '../components/ui/Page';
import PageHeader from '../components/ui/PageHeader';
import CardFrame from '../components/CardFrame';
import { toast } from '../components/ui/toast';
import { NOTE_PREVIEW_CSS, faceStyle } from '../card-frame';
import { rewriteFieldReferences } from '../note-type-template';
import { ArrowDown, ArrowUp, CircleHelp, Plus, RefreshCw, Trash2 } from 'lucide-react';

interface Props {
  initialLoading?: boolean;
  initialError?: ApiClientError | Error | null;
  initialNoteTypes?: NoteType[] | null;
  initialStocks?: NoteTypeStock[] | null;
  initialControls?: AnswerControl[] | null;
}

// The editor works on a clone, so leaving a type without saving never changes the list.
interface Draft {
  id: string;
  name: string;
  version: number;
  config: NoteTypeConfig;
}
type ViewProps = Props;
const NoteTypesView = View.component<ViewProps>(function NoteTypesView(__input) {
  const initialLoading = View.prop(__input, 'initialLoading', () => true);
  const initialError = View.prop(__input, 'initialError', () => null);
  const initialNoteTypes = View.prop(__input, 'initialNoteTypes', () => null);
  const initialStocks = View.prop(__input, 'initialStocks', () => null);
  const initialControls = View.prop(__input, 'initialControls', () => null);

  const loading = View.state(initialLoading.value);

  const loadError = View.state<ApiClientError | Error | null>(initialError.value);

  const noteTypes = View.state<NoteType[]>(initialNoteTypes.value ?? []);

  const stocks = View.state<NoteTypeStock[]>(initialStocks.value ?? []);

  const answerControls = View.state<AnswerControl[]>(initialControls.value ?? []);

  const deckId = View.computed(() => routeStore.value.params.id || '');

  // A page that sends the author here to create a type (the note editor) passes its address and asks for
  // the create dialog. The back link then returns there, handing back the type created on this visit so
  // the editor can start with it selected; without a return address it leads to the deck.
  const returnTo = View.computed(() => safeReturnPath(routeStore.value.query[RETURN_PARAM]));
  const createdId = View.state('');
  const back = View.computed(() =>
    returnTo.value
      ? {
          href: createdId.value ? withParam(returnTo.value, NOTE_TYPE_PARAM, createdId.value) : returnTo.value,
          label: t.value('notetype.back_note'),
        }
      : { href: `/decks/${encodeURIComponent(deckId.value)}`, label: t.value('notetype.back') },
  );

  // The help page returns to this page as it is now, so a visit from the note editor keeps its way back. The create
  // request is dropped: coming back from the help must not open the dialog a second time.
  const helpHref = View.computed(() => {
    const search = routeStore.value.search;
    const here = withoutParam(`${routeStore.value.path}${search ? `?${search}` : ''}`, 'create');
    return withReturn(`/decks/${encodeURIComponent(deckId.value)}/note-types/help`, here);
  });

  // The type the address names, else the first type, is opened during initialization, so an SSR render and a test
  // fixture show the editor without waiting for onMount; onMount only runs for the real, data-fetching page.
  const initialEntry =
    initialNoteTypes.value?.find((entry) => entry.id === routeStore.value.query[NOTE_TYPE_PARAM]) ??
    initialNoteTypes.value?.[0] ??
    null;

  const draft = View.state<Draft | null>(
    initialEntry
      ? {
          id: initialEntry.id,
          name: initialEntry.name,
          version: initialEntry.version,
          config: cloneConfig(initialEntry.config),
        }
      : null,
  );

  const selectedTemplateId = View.state(initialEntry?.config.templates[0]?.id ?? '');
  const saving = View.state(false);
  const saveError = View.state('');
  const deleting = View.state(false);
  const deleteOpen = View.state(false);
  const deleteError = View.state('');

  // Set when the server refuses the delete of a type whose notes are all soft-deleted: the dialog then shows
  // the counts and the next click repeats the request with confirm_purge=true.
  const deletePurgeImpact = View.state<NoteTypePurgeImpact | null>(null);

  const impact = View.state<NoteTypeImpact | null>(null);
  const impactOpen = View.state(false);

  // Deck-level empty-card cleanup. The list is read when the dialog opens; the dry run reports the
  // counts and the confirmation removes exactly those cards.
  const emptyOpen = View.state(false);
  const emptyLoading = View.state(false);
  const emptyError = View.state('');
  const emptyCards = View.state<EmptyCard[]>([]);
  const emptyImpact = View.state<EmptyCardCleanupResult | null>(null);
  const emptyRemoving = View.state(false);

  // Change-note-type flow for the open type. The field map is keyed by target field id and holds a
  // source field id; the template map is keyed by source template id and holds a target template id.
  const changeOpen = View.state(false);
  const changeRunning = View.state(false);
  const changeError = View.state('');
  const changeTargetId = View.state('');
  const changeFieldMap = View.state<Record<string, string>>({});
  const changeTemplateMap = View.state<Record<string, string>>({});
  const changeImpact = View.state<ChangeNoteTypeResult | null>(null);
  const changeConfirmOpen = View.state(false);

  // Create dialog: a stock definition, or a copy of one of the deck's existing types.
  const createOpen = View.state(false);
  const createMode = View.state<'stock' | 'copy'>('stock');
  const createName = View.state('');
  const createStockId = View.state('');
  const createSourceId = View.state('');
  const createError = View.state('');
  const creating = View.state(false);

  const selectedTemplate = View.computed(
    () =>
      draft.value?.config.templates.find((entry) => entry.id === selectedTemplateId.value) ??
      draft.value?.config.templates[0] ??
      null,
  );

  // Stock picker labels come from the translation catalog through the server's label_key; the
  // stock's canonical English name is only the default note type name.
  const stockOptions = View.computed(() =>
    stocks.value.map((stock) => ({
      value: stock.id,
      label: t.value(stock.label_key),
    })),
  );

  const copyOptions = View.computed(() => noteTypes.value.map((entry) => ({ value: entry.id, label: entry.name })));

  // Control labels come from the translation catalog through the registry's label_key. A control
  // registered without a catalog entry falls back to its identifier instead of leaking the key.
  const controlOptions = View.computed(() => [
    { value: '', label: t.value('notetype.answer.none') },
    ...answerControls.value.map((control) => {
      const label = t.value(control.label_key);
      return { value: control.name, label: label === control.label_key ? control.name : label };
    }),
  ]);

  // A change stays inside one deck and one kind: the store refuses a cross-deck target and a kind
  // change, so the picker never offers one.
  const changeTargets = View.computed(() =>
    noteTypes.value.filter((entry) => entry.id !== draft.value?.id && entry.config.kind === draft.value?.config.kind),
  );
  const changeTarget = View.computed(() => noteTypes.value.find((entry) => entry.id === changeTargetId.value) ?? null);
  const changeTargetFields = View.computed(() => changeTarget.value?.config.fields ?? []);
  const changeTargetTemplates = View.computed(() => changeTarget.value?.config.templates ?? []);
  const changeTargetOptions = View.computed(() =>
    changeTargets.value.map((entry) => ({ value: entry.id, label: entry.name })),
  );
  const changeTemplateRows = View.computed(() =>
    draft.value?.config.kind === 'normal' ? (draft.value?.config.templates ?? []) : [],
  );

  // The metadata field is built in and managed by the server, so the field list shows it read-only
  // and neither the answer-role bindings nor the change dialog offer it as an ordinary field.
  function isMetaField(field: NoteTypeField): boolean {
    return field.name === 'engram_meta';
  }

  const answerBindingFields = View.computed(() =>
    (draft.value?.config.fields ?? []).filter((field) => !isMetaField(field)),
  );
  const changeTargetRows = View.computed(() => changeTargetFields.value.filter((field) => !isMetaField(field)));

  // The preview is rendered by the server: the request carries the whole unsaved config and the selected template id,
  // so the frames show the same faces a stored note type produces instead of a second renderer in this page. Every field
  // is rendered with its own name as the value. The returned HTML only enters the sandboxed frame, never this page.
  const preview = View.state<NoteTypePreviewResponse | null>(null);
  const previewError = View.state('');

  // The config is serialised into one key so a nested edit (a template, a field, the CSS) reruns the effect below; reading
  // the object alone would only notice a replaced config.
  const previewKey = View.computed(() =>
    draft.value && selectedTemplate.value
      ? JSON.stringify({ config: draft.value.config, template_id: selectedTemplate.value.id })
      : '',
  );

  View.watch(() => {
    const key = previewKey.value;
    const config = draft.value?.config ?? null;
    const templateId = selectedTemplate.value?.id ?? '';
    if (!key || !deckId.value || !config || !templateId) {
      preview.value = null;
      previewError.value = '';
      return;
    }
    // Edits arrive keystroke by keystroke; one request per pause keeps the preview responsive without one render per
    // character. The cleanup drops both a pending timer and a response that arrives after the config changed again.
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        try {
          const result = await apiClient.previewNoteType(deckId.value, config, templateId, { frame: true });
          if (!cancelled) {
            preview.value = result;
            previewError.value = '';
          }
        } catch {
          if (!cancelled) {
            preview.value = null;
            previewError.value = 'notetype.preview.failed';
          }
        }
      })();
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  });

  const previewCSS = View.computed(() => faceStyle(NOTE_PREVIEW_CSS, draft.value?.config.css ?? ''));

  const clozeKind = View.computed(() => draft.value?.config.kind === 'cloze');
  const fromStock = View.computed(() => draft.value?.config.original_stock_kind ?? '');
  const kindLabel = View.computed(() => (draft.value ? t.value(`notetype.kind.${draft.value.config.kind}`) : ''));
  const stockLabel = View.computed(() => (fromStock.value ? t.value(`notetype.stock.${fromStock.value}`) : ''));

  /**
   * A deep copy the editor can change without touching the stored entry. The entries live in `$state`, so they are
   * proxies, and a browser's structuredClone refuses a proxy (DataCloneError); `$state.snapshot` copies the plain value.
   */
  function cloneConfig(config: NoteTypeConfig): NoteTypeConfig {
    return View.snapshot(config) as NoteTypeConfig;
  }

  /**
   * The type the address asks for: the note editor's shortcut names the note's type, so the page opens on it instead of
   * on the first type. An id this deck does not have falls back to the first type.
   */
  function requestedType(): NoteType | undefined {
    const requested = routeStore.value.query[NOTE_TYPE_PARAM];
    return requested ? noteTypes.value.find((entry) => entry.id === requested) : undefined;
  }

  /** Select a stored type into the editor. The stored list entry is never mutated. */
  function selectType(entry: NoteType): void {
    draft.value = {
      id: entry.id,
      name: entry.name,
      version: entry.version,
      config: cloneConfig(entry.config),
    };
    selectedTemplateId.value = entry.config.templates[0]?.id ?? '';
    saveError.value = '';
    deleteError.value = '';
  }

  async function load(): Promise<void> {
    if (!deckId.value) return;
    loading.value = true;
    loadError.value = null;
    try {
      const [types, stockList, controls] = await Promise.all([
        apiClient.listNoteTypes(deckId.value),
        apiClient.listNoteTypeStocks(),
        apiClient.listAnswerControls(),
      ]);
      noteTypes.value = types.note_types;
      stocks.value = stockList.stocks;
      answerControls.value = controls.controls;
      const first = requestedType() ?? noteTypes.value[0];
      if (first) selectType(first);
    } catch (err) {
      loadError.value = err instanceof Error ? err : new Error(String(err));
    } finally {
      loading.value = false;
    }
  }

  function loadErrorKey(): string {
    if (loadError.value instanceof ApiClientError && loadError.value.isUnauthorized) return 'error.unauthorized';
    if (loadError.value instanceof ApiClientError && loadError.value.isForbidden) return 'notetype.forbidden';
    if (loadError.value instanceof ApiClientError && loadError.value.isNotFound) return 'error.not_found';
    return 'notetype.failed';
  }

  function nextID(existing: Array<{ id: string }>, prefix: string): string {
    let index = existing.length;
    const used = new Set(existing.map((entry) => entry.id));
    while (used.has(`${prefix}${index}`)) index += 1;
    return `${prefix}${index}`;
  }

  function addField(): void {
    if (!draft.value) return;
    const fields = draft.value.config.fields;
    const field: NoteTypeField = {
      id: nextID(fields, 'f'),
      name: t.value('notetype.fields.new_name', { index: fields.length + 1 }),
      sticky: false,
      rtl: false,
      font: '',
      font_size: 0,
      description: '',
      plain_text: false,
      collapsed: false,
      exclude_from_search: false,
      tag: null,
      prevent_deletion: false,
    };
    fields.push(field);
    if (!draft.value.config.sort_field_id) draft.value.config.sort_field_id = field.id;
  }

  function moveField(index: number, delta: number): void {
    if (!draft.value) return;
    const fields = draft.value.config.fields;
    const field = fields[index];
    // The built-in metadata field cannot be reordered through its own buttons, so a move that starts
    // on it is refused here as well as disabled in the markup.
    if (!field || isMetaField(field)) return;
    const target = index + delta;
    if (target < 0 || target >= fields.length) return;
    const [moved] = fields.splice(index, 1);
    if (!moved) return;
    fields.splice(target, 0, moved);
  }

  /**
   * Rename a field and rewrite every template reference, as Anki does. The field id stays the
   * same, so note values and answer-spec bindings need no rewrite.
   */
  function renameField(index: number, rawName: string): void {
    if (!draft.value) return;
    const field = draft.value.config.fields[index];
    if (!field) return;
    // The built-in metadata field has a fixed name; the server refuses a rename and its templates
    // always reference it by that name, so the editor must not be able to build one.
    if (isMetaField(field)) return;
    const name = rawName.trim();
    if (name === '' || name === field.name) return;
    const oldName = field.name;
    field.name = name;
    for (const template of draft.value.config.templates) {
      template.qfmt = rewriteFieldReferences(template.qfmt, oldName, name);
      template.afmt = rewriteFieldReferences(template.afmt, oldName, name);
      if (template.bqfmt) template.bqfmt = rewriteFieldReferences(template.bqfmt, oldName, name);
      if (template.bafmt) template.bafmt = rewriteFieldReferences(template.bafmt, oldName, name);
    }
  }

  function deleteField(index: number): void {
    if (!draft.value) return;
    const field = draft.value.config.fields[index];
    if (!field || field.prevent_deletion || draft.value.config.fields.length <= 1) return;
    if (isMetaField(field)) return;
    draft.value.config.fields.splice(index, 1);
    if (draft.value.config.sort_field_id === field.id) {
      draft.value.config.sort_field_id = draft.value.config.fields[0]?.id ?? '';
    }
  }

  function addTemplate(): void {
    if (!draft.value) return;
    // A cloze note type declares exactly one template; the server rejects a second one.
    if (clozeKind.value && draft.value.config.templates.length >= 1) return;
    const fields = draft.value.config.fields;
    const first = fields[0]?.name ?? '';
    const second = fields[1]?.name ?? first;
    const template: NoteTypeTemplate = {
      id: nextID(draft.value.config.templates, 't'),
      name: t.value('notetype.templates.new_name', { index: draft.value.config.templates.length + 1 }),
      qfmt: `{{${first}}}`,
      afmt: `{{FrontSide}}\n\n<hr id=answer>\n\n{{${second}}}`,
      // Browser appearance is not edited here: the fields are carried so a template imported from
      // Anki keeps its values, and a new template declares the same empty defaults the server stores.
      bqfmt: '',
      bafmt: '',
      browser_font: '',
      browser_font_size: 0,
      answer: null,
    };
    draft.value.config.templates.push(template);
    selectedTemplateId.value = template.id;
  }

  function moveTemplate(index: number, delta: number): void {
    if (!draft.value) return;
    const templates = draft.value.config.templates;
    const target = index + delta;
    if (target < 0 || target >= templates.length) return;
    const [template] = templates.splice(index, 1);
    if (!template) return;
    templates.splice(target, 0, template);
  }

  function deleteTemplate(index: number): void {
    if (!draft.value) return;
    // One template is the minimum, and a cloze type is fixed at one.
    if (clozeKind.value || draft.value.config.templates.length <= 1) return;
    const removed = draft.value.config.templates.splice(index, 1)[0];
    if (removed && selectedTemplateId.value === removed.id) {
      selectedTemplateId.value = draft.value.config.templates[0]?.id ?? '';
    }
  }

  function controlFor(name: string | undefined): AnswerControl | undefined {
    return answerControls.value.find((control) => control.name === name);
  }

  function rolesFor(template: NoteTypeTemplate): AnswerControlRole[] {
    return controlFor(template.answer?.control)?.roles ?? [];
  }

  /** The catalog label of a role, or its registry name when the catalog has no entry yet. */
  function roleLabel(role: AnswerControlRole): string {
    const label = t.value(role.label_key);
    return label === role.label_key ? role.name : label;
  }

  function answerControlValue(template: NoteTypeTemplate): string {
    return template.answer?.control ?? '';
  }

  /** Switching the control keeps matching bindings and drops roles the new control does not read. */
  function setAnswerControl(template: NoteTypeTemplate, controlName: string): void {
    if (controlName === '') {
      template.answer = null;
      return;
    }
    const control = controlFor(controlName);
    if (!control) return;
    const previous = template.answer?.bindings ?? {};
    const bindings: Record<string, string> = {};
    for (const role of control.roles) {
      const kept = previous[role.name];
      if (kept && draft.value?.config.fields.some((field) => field.id === kept)) {
        bindings[role.name] = kept;
        continue;
      }
      // Pre-fill a role with the field of the same name, which is how the stock types bind them.
      const matching = draft.value?.config.fields.find((field) => field.name === role.name || field.id === role.name);
      if (matching) bindings[role.name] = matching.id;
    }
    template.answer = { control: controlName, bindings };
  }

  function bindingValue(template: NoteTypeTemplate, role: string): string {
    return template.answer?.bindings[role] ?? '';
  }

  function setBinding(template: NoteTypeTemplate, role: string, fieldID: string): void {
    if (!template.answer) return;
    if (fieldID === '') delete template.answer.bindings[role];
    else template.answer.bindings[role] = fieldID;
  }

  /** The counts of a 409 card_removal_unconfirmed body; the client keeps the whole body in details. */
  function impactFromError(err: ApiClientError): NoteTypeImpact | null {
    const body = err.details as Partial<NoteTypeImpact> | undefined;
    if (
      !body ||
      typeof body.cards_added !== 'number' ||
      typeof body.cards_removed !== 'number' ||
      typeof body.reviews_on_removed_cards !== 'number'
    ) {
      return null;
    }
    return {
      cards_added: body.cards_added,
      cards_removed: body.cards_removed,
      reviews_on_removed_cards: body.reviews_on_removed_cards,
    };
  }

  function saveErrorKey(err: unknown): string {
    if (err instanceof ApiClientError) {
      if (err.code === 'version_conflict') return 'notetype.error.version';
      if (err.isForbidden) return 'notetype.error.forbidden';
      if (err.code === 'invalid_request') {
        if (err.message) return err.message;
        return 'notetype.error.invalid';
      }
    }
    return 'notetype.error.failed';
  }

  /**
   * Save through a dry run first. A change that adds or removes cards must show the counts before
   * anything is written; a change with no card impact is saved immediately after the dry run.
   */
  async function requestSave(): Promise<void> {
    if (!draft.value) return;
    if (draft.value.name.trim() === '') {
      saveError.value = 'notetype.error.name';
      return;
    }
    saving.value = true;
    saveError.value = '';
    try {
      const preview = await apiClient.updateNoteType(deckId.value, draft.value.id, {
        name: draft.value.name,
        config: draft.value.config,
        version: draft.value.version,
        dry_run: true,
      });
      if (preview.cards_added !== 0 || preview.cards_removed !== 0) {
        impact.value = {
          cards_added: preview.cards_added,
          cards_removed: preview.cards_removed,
          reviews_on_removed_cards: preview.reviews_on_removed_cards,
        };
        impactOpen.value = true;
        return;
      }
      await commitSave(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'card_removal_unconfirmed') {
        const counts = impactFromError(err);
        if (counts) {
          impact.value = counts;
          impactOpen.value = true;
          return;
        }
      }
      saveError.value = saveErrorKey(err);
    } finally {
      saving.value = false;
    }
  }

  /** Write the clone. confirmRemoval is required exactly when cards would be removed. */
  async function commitSave(confirmRemoval: boolean): Promise<void> {
    if (!draft.value) return;
    try {
      const updated = await apiClient.updateNoteType(deckId.value, draft.value.id, {
        name: draft.value.name,
        config: draft.value.config,
        version: draft.value.version,
        dry_run: false,
        confirm_card_removal: confirmRemoval,
      });
      noteTypes.value = noteTypes.value.map((entry) => (entry.id === updated.id ? updated : entry));
      draft.value = {
        id: updated.id,
        name: updated.name,
        version: updated.version,
        config: cloneConfig(updated.config),
      };
      selectedTemplateId.value =
        updated.config.templates.find((entry) => entry.id === selectedTemplateId.value)?.id ??
        updated.config.templates[0]?.id ??
        '';
      impactOpen.value = false;
      impact.value = null;
      saveError.value = '';
      toast.success(t.value('notetype.type.saved'));
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'card_removal_unconfirmed') {
        const counts = impactFromError(err);
        if (counts) {
          impact.value = counts;
          impactOpen.value = true;
          return;
        }
      }
      saveError.value = saveErrorKey(err);
    }
  }

  async function confirmImpact(): Promise<void> {
    if (!impact.value) return;
    saving.value = true;
    try {
      await commitSave(impact.value.cards_removed > 0);
    } finally {
      saving.value = false;
    }
  }

  function deleteErrorKey(err: unknown): string {
    if (err instanceof ApiClientError && err.code === 'note_type_in_use') return 'notetype.type.delete.in_use';
    if (err instanceof ApiClientError && err.code === 'note_type_purge_unconfirmed')
      return 'notetype.purge.unconfirmed';
    if (err instanceof ApiClientError && err.isForbidden) return 'notetype.error.forbidden';
    return 'notetype.type.delete.failed';
  }

  /** The counts of a 409 note_type_purge_unconfirmed body; the client keeps the whole body in details. */
  function purgeImpactFromError(err: ApiClientError): NoteTypePurgeImpact | null {
    const body = err.details as Partial<NoteTypePurgeImpact> | undefined;
    if (
      !body ||
      typeof body.deleted_notes !== 'number' ||
      typeof body.cards !== 'number' ||
      typeof body.reviews !== 'number'
    ) {
      return null;
    }
    return { deleted_notes: body.deleted_notes, cards: body.cards, reviews: body.reviews };
  }

  function closeDeleteDialog(): void {
    deleteOpen.value = false;
    deleteError.value = '';
    deletePurgeImpact.value = null;
  }

  async function confirmDelete(): Promise<void> {
    if (!draft.value || deleting.value) return;
    deleting.value = true;
    deleteError.value = '';
    try {
      await apiClient.deleteNoteType(deckId.value, draft.value.id, deletePurgeImpact.value !== null);
      const remaining = noteTypes.value.filter((entry) => entry.id !== draft.value?.id);
      noteTypes.value = remaining;
      draft.value = null;
      closeDeleteDialog();
      const next = remaining[0];
      if (next) selectType(next);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'note_type_purge_unconfirmed') {
        const counts = purgeImpactFromError(err);
        if (counts) {
          deletePurgeImpact.value = counts;
          return;
        }
      }
      deleteError.value = deleteErrorKey(err);
    } finally {
      deleting.value = false;
    }
  }

  /** Reload the deck's types after a content operation, keeping the open type selected when it still exists. */
  async function reloadTypes(): Promise<void> {
    if (!deckId.value) return;
    try {
      const types = await apiClient.listNoteTypes(deckId.value);
      noteTypes.value = types.note_types;
      const open = draft.value ? noteTypes.value.find((entry) => entry.id === draft.value?.id) : undefined;
      if (open) selectType(open);
      else {
        draft.value = null;
        const first = noteTypes.value[0];
        if (first) selectType(first);
      }
    } catch {
      saveError.value = 'notetype.error.failed';
    }
  }

  /** The display name of a note type id, falling back to the id when the row is gone. */
  function noteTypeName(id: string): string {
    return noteTypes.value.find((entry) => entry.id === id)?.name ?? id;
  }

  /** The display name of a template of one note type, falling back to the template id. */
  function templateName(noteTypeId: string, templateId: string): string {
    const type = noteTypes.value.find((entry) => entry.id === noteTypeId);
    return type?.config.templates.find((template) => template.id === templateId)?.name ?? templateId;
  }

  function emptyErrorKey(err: unknown): string {
    if (err instanceof ApiClientError && err.isForbidden) return 'notetype.error.forbidden';
    return 'notetype.empty.cleanup.error';
  }

  /** Open the deck-level cleanup and read the list it acts on. */
  async function openEmptyCards(): Promise<void> {
    emptyOpen.value = true;
    emptyLoading.value = true;
    emptyError.value = '';
    emptyImpact.value = null;
    emptyCards.value = [];
    try {
      const listed = await apiClient.listEmptyCards(deckId.value);
      emptyCards.value = listed.cards;
    } catch (err) {
      emptyError.value = emptyErrorKey(err);
    } finally {
      emptyLoading.value = false;
    }
  }

  /** Report what the cleanup would remove without writing. */
  async function previewEmptyCards(): Promise<void> {
    if (emptyLoading.value) return;
    emptyError.value = '';
    try {
      emptyImpact.value = await apiClient.cleanupEmptyCards(deckId.value, { dry_run: true });
    } catch (err) {
      emptyError.value = emptyErrorKey(err);
    }
  }

  /** Remove the listed cards, then refresh the type list the deck page shows. */
  async function confirmEmptyCards(): Promise<void> {
    if (emptyRemoving.value) return;
    emptyRemoving.value = true;
    emptyError.value = '';
    try {
      emptyImpact.value = await apiClient.cleanupEmptyCards(deckId.value, { confirm_card_removal: true });
      emptyCards.value = [];
      toast.success(t.value('notetype.empty.cleanup.done'));
      await reloadTypes();
    } catch (err) {
      emptyError.value = emptyErrorKey(err);
    } finally {
      emptyRemoving.value = false;
    }
  }

  /** Open the change dialog on the first eligible target, with mappings prefilled by field and template name. */
  function openChange(): void {
    if (!draft.value) return;
    changeOpen.value = true;
    changeError.value = '';
    changeImpact.value = null;
    changeConfirmOpen.value = false;
    chooseChangeTarget(changeTargets.value[0]?.id ?? '');
  }

  /** Select the target type and rebuild the mapping from names the two types share. */
  function chooseChangeTarget(targetId: string): void {
    changeTargetId.value = targetId;
    changeFieldMap.value = {};
    changeTemplateMap.value = {};
    changeImpact.value = null;
    const target = noteTypes.value.find((entry) => entry.id === targetId);
    if (!target || !draft.value) return;
    const used = new Set<string>();
    for (const field of target.config.fields) {
      const source = draft.value.config.fields.find((entry) => entry.name === field.name && !used.has(entry.id));
      if (!source) continue;
      used.add(source.id);
      changeFieldMap.value = { ...changeFieldMap.value, [field.id]: source.id };
    }
    if (draft.value.config.kind !== 'normal') return;
    for (const template of draft.value.config.templates) {
      const match = target.config.templates.find((entry) => entry.name === template.name);
      if (match) changeTemplateMap.value = { ...changeTemplateMap.value, [template.id]: match.id };
    }
  }

  /** Assign the source field that fills one target field, or clear the mapping. */
  function setChangeField(targetFieldId: string, sourceFieldId: string): void {
    const next = { ...changeFieldMap.value };
    if (sourceFieldId === '') delete next[targetFieldId];
    else next[targetFieldId] = sourceFieldId;
    changeFieldMap.value = next;
    changeImpact.value = null;
  }

  /** Send one source template's cards to a target template, or clear the mapping so they are removed. */
  function setChangeTemplate(sourceTemplateId: string, targetTemplateId: string): void {
    const next = { ...changeTemplateMap.value };
    if (targetTemplateId === '') delete next[sourceTemplateId];
    else next[sourceTemplateId] = targetTemplateId;
    changeTemplateMap.value = next;
    changeImpact.value = null;
  }

  /** Source fields offered to one target field; a field already feeding another target stays out of the list. */
  function sourceFieldOptions(targetFieldId: string): Array<{ value: string; label: string }> {
    const used = new Set(
      Object.entries(changeFieldMap.value)
        .filter(([target]) => target !== targetFieldId)
        .map(([, source]) => source),
    );
    return [
      { value: '', label: t.value('notetype.change.no_source') },
      ...(draft.value?.config.fields ?? [])
        // The metadata field maps only onto the target's own built-in field; offering it as a source
        // for an ordinary field would copy its JSON into a content field.
        .filter((field) => !used.has(field.id) && !isMetaField(field))
        .map((field) => ({ value: field.id, label: field.name })),
    ];
  }

  /** Target templates offered to one source template; a target already taken by another source stays out. */
  function targetTemplateOptions(sourceTemplateId: string): Array<{ value: string; label: string }> {
    const used = new Set(
      Object.entries(changeTemplateMap.value)
        .filter(([source]) => source !== sourceTemplateId)
        .map(([, target]) => target),
    );
    return [
      { value: '', label: t.value('notetype.change.no_template') },
      ...changeTargetTemplates.value
        .filter((template) => !used.has(template.id))
        .map((template) => ({ value: template.id, label: template.name })),
    ];
  }

  /** Build the request body. The server reads the field map source-to-target, so the target-keyed map is inverted. */
  function changeRequestBody(dryRun: boolean, confirmRemoval: boolean) {
    const fieldMapping: Record<string, string> = {};
    for (const [targetField, sourceField] of Object.entries(changeFieldMap.value)) {
      if (sourceField) fieldMapping[sourceField] = targetField;
    }
    return {
      target_note_type: changeTargetId.value,
      field_mapping: fieldMapping,
      template_mapping: draft.value?.config.kind === 'normal' ? { ...changeTemplateMap.value } : {},
      dry_run: dryRun,
      confirm_card_removal: confirmRemoval,
    };
  }

  function changeErrorKey(err: unknown): string {
    if (err instanceof ApiClientError) {
      if (err.isForbidden) return 'notetype.error.forbidden';
      if (err.code === 'invalid_request') return 'notetype.change.invalid';
      if (err.isNotFound) return 'notetype.change.not_found';
    }
    return 'notetype.change.error';
  }

  /** The counts of a 409 card_removal_unconfirmed body; the client keeps the whole body in details. */
  function changeImpactFromError(err: ApiClientError): ChangeNoteTypeResult | null {
    const body = err.details as Partial<ChangeNoteTypeResult> | undefined;
    if (
      !body ||
      typeof body.notes_moved !== 'number' ||
      typeof body.cards_moved !== 'number' ||
      typeof body.cards_added !== 'number' ||
      typeof body.cards_removed !== 'number' ||
      typeof body.reviews_on_removed_cards !== 'number'
    ) {
      return null;
    }
    return {
      dry_run: false,
      notes_moved: body.notes_moved,
      cards_moved: body.cards_moved,
      cards_added: body.cards_added,
      cards_removed: body.cards_removed,
      reviews_on_removed_cards: body.reviews_on_removed_cards,
    };
  }

  /** Report the impact without writing. */
  async function previewChange(): Promise<void> {
    if (!draft.value || !changeTarget.value) {
      changeError.value = 'notetype.change.no_targets';
      return;
    }
    changeRunning.value = true;
    changeError.value = '';
    try {
      changeImpact.value = await apiClient.changeNoteType(deckId.value, draft.value.id, changeRequestBody(true, false));
    } catch (err) {
      changeError.value = changeErrorKey(err);
    } finally {
      changeRunning.value = false;
    }
  }

  /**
   * Run the dry run that gates the write, then either ask for the extra confirmation or commit.
   * A change that removes cards always needs the second confirmation before anything is written.
   */
  async function requestChange(): Promise<void> {
    if (!draft.value || !changeTarget.value) {
      changeError.value = 'notetype.change.no_targets';
      return;
    }
    changeRunning.value = true;
    changeError.value = '';
    try {
      const preview =
        changeImpact.value ??
        (await apiClient.changeNoteType(deckId.value, draft.value.id, changeRequestBody(true, false)));
      changeImpact.value = preview;
      if (preview.cards_removed > 0) {
        changeConfirmOpen.value = true;
        return;
      }
      await commitChange(false);
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'card_removal_unconfirmed') {
        const counts = changeImpactFromError(err);
        if (counts) {
          changeImpact.value = counts;
          changeConfirmOpen.value = true;
          return;
        }
      }
      changeError.value = changeErrorKey(err);
    } finally {
      changeRunning.value = false;
    }
  }

  /** Write the change. confirmRemoval is required exactly when cards would be removed. */
  async function commitChange(confirmRemoval: boolean): Promise<void> {
    if (!draft.value || !changeTarget.value) return;
    changeRunning.value = true;
    changeError.value = '';
    try {
      changeImpact.value = await apiClient.changeNoteType(
        deckId.value,
        draft.value.id,
        changeRequestBody(false, confirmRemoval),
      );
      changeConfirmOpen.value = false;
      changeOpen.value = false;
      toast.success(t.value('notetype.change.done'));
      await reloadTypes();
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'card_removal_unconfirmed') {
        const counts = changeImpactFromError(err);
        if (counts) {
          changeImpact.value = counts;
          changeConfirmOpen.value = true;
          return;
        }
      }
      changeError.value = changeErrorKey(err);
    } finally {
      changeRunning.value = false;
    }
  }

  function openCreate(): void {
    createOpen.value = true;
    createMode.value = 'stock';
    createError.value = '';
    createStockId.value = stocks.value[0]?.id ?? '';
    createName.value = stocks.value[0]?.name ?? '';
    createSourceId.value = noteTypes.value[0]?.id ?? '';
  }

  function chooseCreateMode(mode: 'stock' | 'copy'): void {
    createMode.value = mode;
    createError.value = '';
    if (mode === 'stock') {
      const stock = stocks.value.find((entry) => entry.id === createStockId.value) ?? stocks.value[0];
      createStockId.value = stock?.id ?? '';
      createName.value = stock?.name ?? '';
    } else {
      createSourceId.value = noteTypes.value[0]?.id ?? '';
      createName.value = noteTypes.value[0]
        ? t.value('notetype.create.copy_name', { name: noteTypes.value[0].name })
        : '';
    }
  }

  function chooseStock(stockId: string): void {
    createStockId.value = stockId;
    const stock = stocks.value.find((entry) => entry.id === stockId);
    if (stock) createName.value = stock.name;
  }

  function chooseCopySource(sourceId: string): void {
    createSourceId.value = sourceId;
    const source = noteTypes.value.find((entry) => entry.id === sourceId);
    if (source) createName.value = t.value('notetype.create.copy_name', { name: source.name });
  }

  async function submitCreate(): Promise<void> {
    if (creating.value) return;
    const name = createName.value.trim();
    if (name === '') {
      createError.value = 'notetype.error.name';
      return;
    }
    creating.value = true;
    createError.value = '';
    try {
      let created: NoteType;
      if (createMode.value === 'stock') {
        created = await apiClient.createNoteType(deckId.value, { name, stock_id: createStockId.value });
      } else {
        const source = noteTypes.value.find((entry) => entry.id === createSourceId.value);
        if (!source) {
          createError.value = 'notetype.error.copy_source';
          return;
        }
        const config = cloneConfig(source.config);
        // A copy is its own type, not a stock type, and carries no Anki import origin.
        config.original_stock_kind = null;
        created = await apiClient.createNoteType(deckId.value, { name, config });
      }
      noteTypes.value = [...noteTypes.value, created];
      createdId.value = created.id;
      createOpen.value = false;
      selectType(created);
      toast.success(t.value('notetype.create.created'));
    } catch (err) {
      createError.value = saveErrorKey(err);
    } finally {
      creating.value = false;
    }
  }

  onMount(() => {
    const wantsCreate = routeStore.value.query.create === '1';
    // A view rendered with fixture data in a test does not fetch; the real shell always has none.
    if (initialNoteTypes.value === null && initialError.value === null) {
      // The dialog needs the stock list, so it opens once the load succeeded.
      void load().then(() => {
        if (wantsCreate && loadError.value === null) openCreate();
      });
      return;
    }
    if (noteTypes.value.length > 0 && draft.value === null) {
      const first = requestedType() ?? noteTypes.value[0];
      if (first) selectType(first);
    }
    if (wantsCreate && initialError.value === null) openCreate();
  });
  return () => {
    const visibleSelectedTemplate = selectedTemplate.value;
    return (
      <Page
        testId="note-types-view"
        children={() => (
          <>
            <PageHeader
              title={t.value('notetype.title')}
              back={{ href: back.value.href, label: back.value.label, testId: 'notetype-back' }}
              actions={() => (
                <>
                  <Button
                    variant="outline"
                    size="lg"
                    href={helpHref.value}
                    testId="notetype-help-link"
                    children={() => (
                      <>
                        <CircleHelp aria-hidden="true" className="size-4" />
                        <span>{t.value('notetype_help.open')}</span>
                      </>
                    )}
                  />
                  <Button
                    variant="outline"
                    size="lg"
                    onclick={() => void openEmptyCards()}
                    testId="notetype-empty-open"
                    children={() => <span>{t.value('notetype.empty.cleanup.action')}</span>}
                  />
                  <Button
                    variant="outline"
                    size="lg"
                    onclick={openCreate}
                    testId="notetype-create-open"
                    children={() => (
                      <>
                        <Plus aria-hidden="true" className="size-4" />
                        <span>{t.value('notetype.create')}</span>
                      </>
                    )}
                  />
                </>
              )}
            />
            {loading.value ? (
              <Skeleton testId="note-types-loading" label={t.value('common.loading')} />
            ) : (
              <>
                {loadError.value ? (
                  <div
                    data-testid={
                      loadError.value instanceof ApiClientError && loadError.value.isForbidden
                        ? 'note-types-forbidden'
                        : 'note-types-failed'
                    }
                    className="py-16 text-center"
                  >
                    <p role="alert" className="text-base font-medium text-foreground">
                      {t.value(loadErrorKey())}
                    </p>
                    <Button
                      type="button"
                      testId="note-types-retry"
                      onclick={() => load()}
                      variant="outline"
                      size="lg"
                      class="mt-4"
                      children={() => (
                        <>
                          <RefreshCw aria-hidden="true" className="size-4" />
                          <span>{t.value('common.retry')}</span>
                        </>
                      )}
                    />
                  </div>
                ) : (
                  <>
                    {noteTypes.value.length === 0 ? (
                      <div
                        data-testid="note-types-empty"
                        className="rounded-lg border border-border bg-surface/40 px-6 py-12 text-center"
                      >
                        <h2 className="text-base font-semibold text-foreground">{t.value('notetype.empty.title')}</h2>
                        <p className="mx-auto mt-1 max-w-lg text-sm text-muted-foreground">
                          {t.value('notetype.empty.hint')}
                        </p>
                        <Button
                          onclick={openCreate}
                          testId="note-types-empty-create"
                          class="mt-4"
                          children={() => (
                            <>
                              <Plus aria-hidden="true" className="size-4" />
                              <span>{t.value('notetype.create')}</span>
                            </>
                          )}
                        />
                      </div>
                    ) : (
                      <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)]">
                        <nav
                          aria-label={t.value('notetype.list')}
                          data-testid="notetype-list"
                          className="space-y-1 self-start rounded-lg border border-border p-2"
                        >
                          {View.items(noteTypes.value).map((entry, __index) => (
                            <View.Fragment key={View.keyFor(entry.id)}>
                              {
                                <button
                                  type="button"
                                  data-testid={`notetype-item-${entry.id}`}
                                  aria-current={entry.id === draft.value?.id ? 'true' : undefined}
                                  onClick={() => selectType(entry)}
                                  className={[
                                    'flex w-full items-center justify-between gap-2 rounded-md px-3 py-2 text-left text-sm transition-colors ',
                                    entry.id === draft.value?.id
                                      ? 'bg-muted font-medium text-foreground'
                                      : 'text-muted-foreground hover:bg-muted/60 hover:text-foreground',
                                  ].join('')}
                                >
                                  <span className="truncate">{entry.name}</span>
                                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                                    {'v'}
                                    {entry.version}
                                  </span>
                                </button>
                              }
                            </View.Fragment>
                          ))}
                        </nav>
                        {draft.value ? (
                          <section data-testid="notetype-editor" className="min-w-0 space-y-6">
                            <header className="flex flex-wrap items-end justify-between gap-3">
                              <div className="min-w-0">
                                <label className="block">
                                  <span className="text-xs font-medium text-muted-foreground">
                                    {t.value('notetype.type.name')}
                                  </span>
                                  <input
                                    type="text"
                                    value={draft.value.name}
                                    onInput={(event) => (draft.value!.name = event.currentTarget.value)}
                                    data-testid="notetype-name"
                                    className="field-input mt-1 block w-full max-w-sm text-base font-semibold"
                                  />
                                </label>
                                <p className="mt-1 text-xs text-muted-foreground">
                                  {t.value('notetype.type.kind')}
                                  {': '}
                                  {kindLabel.value}{' '}
                                  {stockLabel.value ? (
                                    <>
                                      {'· '}
                                      {t.value('notetype.type.stock')}
                                      {': '}
                                      {stockLabel.value}
                                    </>
                                  ) : null}
                                  {' · '}
                                  {t.value('notetype.type.version', { version: draft.value.version })}
                                </p>
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                <Button
                                  variant="outline"
                                  onclick={openChange}
                                  disabled={changeTargets.value.length === 0}
                                  testId="notetype-change-open"
                                  children={() => <span>{t.value('notetype.change.action')}</span>}
                                />
                                <Button
                                  variant="danger-outline"
                                  onclick={() => {
                                    deleteError.value = '';
                                    deletePurgeImpact.value = null;
                                    deleteOpen.value = true;
                                  }}
                                  testId="notetype-delete-open"
                                  children={() => (
                                    <>
                                      <Trash2 aria-hidden="true" className="size-4" />
                                      <span>{t.value('notetype.type.delete')}</span>
                                    </>
                                  )}
                                />
                                <Button
                                  onclick={() => void requestSave()}
                                  loading={saving.value}
                                  testId="notetype-save"
                                  children={() => <span>{t.value('notetype.type.save')}</span>}
                                />
                              </div>
                            </header>
                            {saveError.value ? (
                              <p
                                role="alert"
                                data-testid="notetype-save-error"
                                className="rounded-md bg-destructive-soft px-3 py-2 text-sm text-destructive-foreground"
                              >
                                {t.value(saveError.value)}
                              </p>
                            ) : null}{' '}
                            <section data-testid="notetype-fields" className="rounded-lg border border-border">
                              <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                                <div>
                                  <h2 className="text-sm font-semibold text-foreground">
                                    {t.value('notetype.fields.title')}
                                  </h2>
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    {t.value('notetype.fields.hint')}
                                  </p>
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onclick={addField}
                                  testId="notetype-field-add"
                                  children={() => (
                                    <>
                                      <Plus aria-hidden="true" className="size-3.5" />
                                      <span>{t.value('notetype.fields.add')}</span>
                                    </>
                                  )}
                                />
                              </header>
                              <ul className="divide-y divide-border">
                                {View.items(draft.value.config.fields).map((field, index) => (
                                  <View.Fragment key={View.keyFor(field.id)}>
                                    {
                                      <li data-testid={`notetype-field-${field.id}`} className="px-4 py-3">
                                        <div className="flex flex-wrap items-center gap-2">
                                          <span className="w-6 text-center text-xs tabular-nums text-muted-foreground">
                                            {index + 1}
                                          </span>
                                          <input
                                            type="text"
                                            value={field.name}
                                            readOnly={isMetaField(field)}
                                            onChange={(event) => renameField(index, event.currentTarget.value)}
                                            aria-label={`${t.value('notetype.fields.name')} ${index + 1}`}
                                            data-testid={`notetype-field-name-${field.id}`}
                                            className={[
                                              'field-input min-w-40 flex-1 text-sm ',
                                              isMetaField(field) ? 'text-muted-foreground' : '',
                                            ].join('')}
                                          />
                                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground">
                                            {field.id}
                                          </code>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            label={t.value('notetype.fields.up')}
                                            disabled={index === 0 || isMetaField(field)}
                                            onclick={() => moveField(index, -1)}
                                            testId={`notetype-field-up-${field.id}`}
                                            children={() => <ArrowUp aria-hidden="true" className="size-4" />}
                                          />
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            label={t.value('notetype.fields.down')}
                                            disabled={
                                              index === draft.value!.config.fields.length - 1 || isMetaField(field)
                                            }
                                            onclick={() => moveField(index, 1)}
                                            testId={`notetype-field-down-${field.id}`}
                                            children={() => <ArrowDown aria-hidden="true" className="size-4" />}
                                          />
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            label={t.value('notetype.fields.delete')}
                                            disabled={
                                              field.prevent_deletion ||
                                              draft.value!.config.fields.length <= 1 ||
                                              isMetaField(field)
                                            }
                                            onclick={() => deleteField(index)}
                                            testId={`notetype-field-delete-${field.id}`}
                                            children={() => <Trash2 aria-hidden="true" className="size-4" />}
                                          />
                                        </div>
                                        {isMetaField(field) ? (
                                          <p
                                            data-testid={`notetype-field-meta-note-${field.id}`}
                                            className="mt-2 text-xs text-muted-foreground"
                                          >
                                            {t.value('notetype.fields.meta_locked')}
                                          </p>
                                        ) : (
                                          <details className="mt-2">
                                            <summary className="cursor-pointer text-xs text-muted-foreground">
                                              {t.value('notetype.fields.options')}
                                            </summary>
                                            <div className="mt-2 grid gap-3 sm:grid-cols-2">
                                              <label className="flex items-center gap-2 text-xs text-foreground">
                                                <input
                                                  type="checkbox"
                                                  checked={field.sticky}
                                                  onChange={(event) => (field.sticky = event.currentTarget.checked)}
                                                />{' '}
                                                {t.value('notetype.fields.sticky')}
                                              </label>
                                              <label className="flex items-center gap-2 text-xs text-foreground">
                                                <input
                                                  type="checkbox"
                                                  checked={field.rtl}
                                                  onChange={(event) => (field.rtl = event.currentTarget.checked)}
                                                />{' '}
                                                {t.value('notetype.fields.rtl')}
                                              </label>
                                              <label className="flex items-center gap-2 text-xs text-foreground">
                                                <input
                                                  type="checkbox"
                                                  checked={field.plain_text}
                                                  onChange={(event) => (field.plain_text = event.currentTarget.checked)}
                                                />{' '}
                                                {t.value('notetype.fields.plain_text')}
                                              </label>
                                              <label className="flex items-center gap-2 text-xs text-foreground">
                                                <input
                                                  type="checkbox"
                                                  checked={field.collapsed}
                                                  onChange={(event) => (field.collapsed = event.currentTarget.checked)}
                                                />{' '}
                                                {t.value('notetype.fields.collapsed')}
                                              </label>
                                              <label className="flex items-center gap-2 text-xs text-foreground">
                                                <input
                                                  type="checkbox"
                                                  checked={field.exclude_from_search ?? false}
                                                  onChange={(event) =>
                                                    (field.exclude_from_search = event.currentTarget.checked)
                                                  }
                                                />{' '}
                                                {t.value('notetype.fields.exclude_from_search')}
                                              </label>
                                              <label className="flex items-center gap-2 text-xs text-foreground">
                                                <input
                                                  type="checkbox"
                                                  checked={field.prevent_deletion ?? false}
                                                  onChange={(event) =>
                                                    (field.prevent_deletion = event.currentTarget.checked)
                                                  }
                                                />{' '}
                                                {t.value('notetype.fields.prevent_deletion')}
                                              </label>
                                              <label className="block text-xs text-foreground">
                                                <span className="text-muted-foreground">
                                                  {t.value('notetype.fields.font')}
                                                </span>
                                                <input
                                                  type="text"
                                                  value={field.font}
                                                  onInput={(event) => (field.font = event.currentTarget.value)}
                                                  className="field-input mt-1 block w-full text-xs"
                                                />
                                              </label>
                                              <label className="block text-xs text-foreground">
                                                <span className="text-muted-foreground">
                                                  {t.value('notetype.fields.font_size')}
                                                </span>
                                                <input
                                                  type="number"
                                                  min="0"
                                                  value={field.font_size}
                                                  onInput={(event) =>
                                                    (field.font_size = Number(event.currentTarget.value) || 0)
                                                  }
                                                  className="field-input mt-1 block w-full text-xs"
                                                />
                                              </label>
                                              <label className="block text-xs text-foreground sm:col-span-2">
                                                <span className="text-muted-foreground">
                                                  {t.value('notetype.fields.description')}
                                                </span>
                                                <input
                                                  type="text"
                                                  value={field.description}
                                                  onInput={(event) => (field.description = event.currentTarget.value)}
                                                  className="field-input mt-1 block w-full text-xs"
                                                />
                                              </label>
                                            </div>
                                          </details>
                                        )}
                                      </li>
                                    }
                                  </View.Fragment>
                                ))}
                              </ul>
                            </section>{' '}
                            <section data-testid="notetype-templates" className="rounded-lg border border-border">
                              <header className="flex items-center justify-between gap-3 border-b border-border px-4 py-3">
                                <div>
                                  <h2 className="text-sm font-semibold text-foreground">
                                    {t.value('notetype.templates.title')}
                                  </h2>
                                  <p className="mt-0.5 text-xs text-muted-foreground">
                                    {clozeKind.value
                                      ? t.value('notetype.templates.cloze_locked')
                                      : t.value('notetype.templates.hint')}
                                  </p>
                                </div>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  onclick={addTemplate}
                                  disabled={clozeKind.value}
                                  testId="notetype-template-add"
                                  children={() => (
                                    <>
                                      <Plus aria-hidden="true" className="size-3.5" />
                                      <span>{t.value('notetype.templates.add')}</span>
                                    </>
                                  )}
                                />
                              </header>
                              <details data-testid="notetype-syntax" className="border-b border-border px-4 py-2.5">
                                <summary className="cursor-pointer text-xs font-medium text-foreground">
                                  {t.value('notetype.syntax.title')}
                                </summary>
                                <table className="mt-2 w-full text-xs">
                                  <tbody>
                                    {View.items(syntaxRows).map((row, __index) => (
                                      <View.Fragment key={View.keyFor(row.key)}>
                                        {
                                          <tr className="border-t border-border first:border-t-0">
                                            <td className="py-1.5 pr-4 align-top font-mono whitespace-nowrap text-foreground">
                                              {row.code}
                                            </td>
                                            <td className="py-1.5 align-top text-muted-foreground">
                                              {t.value(`notetype.syntax.${row.key}`)}
                                            </td>
                                          </tr>
                                        }
                                      </View.Fragment>
                                    ))}
                                  </tbody>
                                </table>
                                <a
                                  href={helpHref.value}
                                  data-testid="notetype-syntax-more"
                                  className="mt-2 inline-block text-xs font-medium text-brand hover:underline"
                                >
                                  {t.value('notetype_help.syntax_more')}
                                </a>
                              </details>
                              <div className="space-y-2 border-b border-border p-3">
                                {View.items(draft.value.config.templates).map((template, index) => (
                                  <View.Fragment key={View.keyFor(template.id)}>
                                    {
                                      <div
                                        data-testid={`notetype-template-row-${template.id}`}
                                        className={[
                                          'flex flex-wrap items-center gap-2 rounded-md px-2 py-1.5 ',
                                          template.id === selectedTemplateId.value ? 'bg-muted' : '',
                                        ].join('')}
                                      >
                                        <button
                                          type="button"
                                          onClick={() => (selectedTemplateId.value = template.id)}
                                          data-testid={`notetype-template-select-${template.id}`}
                                          className="min-w-32 flex-1 truncate text-left text-sm"
                                        >
                                          {template.name}
                                        </button>
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          label={t.value('notetype.templates.up')}
                                          disabled={index === 0}
                                          onclick={() => moveTemplate(index, -1)}
                                          testId={`notetype-template-up-${template.id}`}
                                          children={() => <ArrowUp aria-hidden="true" className="size-4" />}
                                        />
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          label={t.value('notetype.templates.down')}
                                          disabled={index === draft.value!.config.templates.length - 1}
                                          onclick={() => moveTemplate(index, 1)}
                                          testId={`notetype-template-down-${template.id}`}
                                          children={() => <ArrowDown aria-hidden="true" className="size-4" />}
                                        />
                                        <Button
                                          variant="ghost"
                                          size="icon"
                                          label={t.value('notetype.templates.delete')}
                                          disabled={clozeKind.value || draft.value!.config.templates.length <= 1}
                                          onclick={() => deleteTemplate(index)}
                                          testId={`notetype-template-delete-${template.id}`}
                                          children={() => <Trash2 aria-hidden="true" className="size-4" />}
                                        />
                                      </div>
                                    }
                                  </View.Fragment>
                                ))}
                              </div>
                              {visibleSelectedTemplate ? (
                                <div className="space-y-4 p-4">
                                  <label className="block max-w-sm">
                                    <span className="text-xs font-medium text-muted-foreground">
                                      {t.value('notetype.templates.name')}
                                    </span>
                                    <input
                                      type="text"
                                      value={visibleSelectedTemplate.name}
                                      onInput={(event) => {
                                        const template = draft.value!.config.templates.find(
                                          (entry) => entry.id === selectedTemplateId.value,
                                        );
                                        if (template) template.name = event.currentTarget.value;
                                      }}
                                      data-testid="notetype-template-name"
                                      className="field-input mt-1 block w-full text-sm"
                                    />
                                  </label>
                                  <div className="grid gap-4 xl:grid-cols-2">
                                    <label className="block">
                                      <span className="text-xs font-medium text-muted-foreground">
                                        {t.value('notetype.templates.front')}
                                      </span>
                                      <textarea
                                        rows={7}
                                        value={visibleSelectedTemplate.qfmt}
                                        onInput={(event) => {
                                          const template = draft.value!.config.templates.find(
                                            (entry) => entry.id === selectedTemplateId.value,
                                          );
                                          if (template) template.qfmt = event.currentTarget.value;
                                        }}
                                        data-testid="notetype-template-qfmt"
                                        className="field-input mt-1 block w-full font-mono text-xs"
                                      />
                                    </label>
                                    <label className="block">
                                      <span className="text-xs font-medium text-muted-foreground">
                                        {t.value('notetype.templates.back')}
                                      </span>
                                      <textarea
                                        rows={7}
                                        value={visibleSelectedTemplate.afmt}
                                        onInput={(event) => {
                                          const template = draft.value!.config.templates.find(
                                            (entry) => entry.id === selectedTemplateId.value,
                                          );
                                          if (template) template.afmt = event.currentTarget.value;
                                        }}
                                        data-testid="notetype-template-afmt"
                                        className="field-input mt-1 block w-full font-mono text-xs"
                                      />
                                    </label>
                                  </div>{' '}
                                  <div data-testid="notetype-answer" className="rounded-md border border-border p-3">
                                    <h3 className="text-xs font-semibold text-foreground">
                                      {t.value('notetype.answer.title')}
                                    </h3>
                                    <p className="mt-0.5 text-xs text-muted-foreground">
                                      {t.value('notetype.answer.hint')}
                                    </p>
                                    <div className="mt-3 max-w-sm">
                                      <span className="text-xs text-muted-foreground">
                                        {t.value('notetype.answer.control')}
                                      </span>
                                      <Select
                                        testId="notetype-answer-control"
                                        value={answerControlValue(visibleSelectedTemplate)}
                                        onValueChange={(value) => {
                                          const template = draft.value!.config.templates.find(
                                            (entry) => entry.id === selectedTemplateId.value,
                                          );
                                          if (template) setAnswerControl(template, value);
                                        }}
                                        options={controlOptions.value}
                                        ariaLabel={t.value('notetype.answer.control')}
                                        class="mt-1"
                                      />
                                    </div>
                                    {rolesFor(visibleSelectedTemplate).length > 0 ? (
                                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                                        {View.items(rolesFor(visibleSelectedTemplate)).map((role, __index) => (
                                          <View.Fragment key={View.keyFor(role.name)}>
                                            {
                                              <div>
                                                <span className="text-xs text-muted-foreground">
                                                  {t.value('notetype.answer.role', { role: roleLabel(role) })}{' '}
                                                  {role.required ? (
                                                    <span className="text-destructive-foreground">{'*'}</span>
                                                  ) : null}
                                                </span>
                                                <Select
                                                  testId={`notetype-answer-binding-${role.name}`}
                                                  value={bindingValue(visibleSelectedTemplate, role.name)}
                                                  allowDeselect={!role.required}
                                                  onValueChange={(value) => {
                                                    const template = draft.value!.config.templates.find(
                                                      (entry) => entry.id === selectedTemplateId.value,
                                                    );
                                                    if (template) setBinding(template, role.name, value);
                                                  }}
                                                  options={answerBindingFields.value.map((field) => ({
                                                    value: field.id,
                                                    label: field.name,
                                                  }))}
                                                  placeholder={t.value('notetype.answer.unbound')}
                                                  ariaLabel={t.value('notetype.answer.role', { role: roleLabel(role) })}
                                                  class="mt-1"
                                                />
                                              </div>
                                            }
                                          </View.Fragment>
                                        ))}
                                      </div>
                                    ) : null}
                                  </div>
                                </div>
                              ) : null}
                            </section>{' '}
                            <section data-testid="notetype-css" className="rounded-lg border border-border p-4">
                              <h2 className="text-sm font-semibold text-foreground">{t.value('notetype.css.title')}</h2>
                              <p className="mt-0.5 text-xs text-muted-foreground">{t.value('notetype.css.hint')}</p>
                              <textarea
                                rows={8}
                                value={draft.value.config.css}
                                onInput={(event) => (draft.value!.config.css = event.currentTarget.value)}
                                data-testid="notetype-css-input"
                                className="field-input mt-2 block w-full font-mono text-xs"
                              />
                            </section>{' '}
                            <section data-testid="notetype-preview" className="rounded-lg border border-border p-4">
                              <h2 className="text-sm font-semibold text-foreground">
                                {t.value('notetype.preview.title')}
                              </h2>
                              <p className="mt-0.5 text-xs text-muted-foreground">{t.value('notetype.preview.hint')}</p>
                              {previewError.value ? (
                                <p
                                  role="alert"
                                  data-testid="notetype-preview-error"
                                  className="mt-2 text-sm text-destructive-foreground"
                                >
                                  {t.value(previewError.value)}
                                </p>
                              ) : null}
                              {visibleSelectedTemplate ? (
                                <div className="mt-3 grid gap-4 xl:grid-cols-2">
                                  <div
                                    data-testid="notetype-preview-front"
                                    className="space-y-2 rounded-md border border-border p-3"
                                  >
                                    <h3 className="text-xs font-medium text-muted-foreground">
                                      {t.value('notetype.preview.front')}
                                    </h3>
                                    <CardFrame
                                      html={preview.value?.front.html ?? ''}
                                      css={previewCSS.value}
                                      bodyClass={preview.value?.front.body_class ?? 'card'}
                                      side="question"
                                      mediaBase={preview.value?.front.media_base ?? ''}
                                      title={t.value('notetype.preview.front')}
                                    />
                                  </div>
                                  <div
                                    data-testid="notetype-preview-back"
                                    className="space-y-2 rounded-md border border-border p-3"
                                  >
                                    <h3 className="text-xs font-medium text-muted-foreground">
                                      {t.value('notetype.preview.back')}
                                    </h3>
                                    <CardFrame
                                      html={preview.value?.back.html ?? ''}
                                      css={previewCSS.value}
                                      bodyClass={preview.value?.back.body_class ?? 'card'}
                                      side="answer"
                                      mediaBase={preview.value?.back.media_base ?? ''}
                                      title={t.value('notetype.preview.back')}
                                    />
                                  </div>
                                </div>
                              ) : (
                                <p data-testid="notetype-preview-empty" className="mt-2 text-sm text-muted-foreground">
                                  {t.value('notetype.preview.unavailable')}
                                </p>
                              )}
                            </section>
                          </section>
                        ) : null}
                      </div>
                    )}
                  </>
                )}
              </>
            )}{' '}
            <Dialog
              open={emptyOpen.value}
              onOpenChange={(open) => {
                if (!open) emptyOpen.value = false;
              }}
              title={t.value('notetype.empty.cleanup.title')}
              description={t.value('notetype.empty.cleanup.description')}
              size="lg"
              testId="notetype-empty-dialog"
              children={() => (
                <>
                  {emptyError.value ? (
                    <p
                      role="alert"
                      data-testid="notetype-empty-error"
                      className="mb-3 text-sm text-destructive-foreground"
                    >
                      {t.value(emptyError.value)}
                    </p>
                  ) : null}
                  {emptyLoading.value ? (
                    <p data-testid="notetype-empty-loading" className="text-sm text-muted-foreground">
                      {t.value('common.loading')}
                    </p>
                  ) : (
                    <>
                      {emptyCards.value.length > 0 ? (
                        <>
                          <p data-testid="notetype-empty-count" className="text-sm font-medium text-foreground">
                            {t.value('notetype.empty.cleanup.count', { count: emptyCards.value.length })}
                          </p>
                          <ul
                            data-testid="notetype-empty-list"
                            className="mt-2 max-h-64 space-y-1 overflow-y-auto text-sm text-muted-foreground"
                          >
                            {View.items(emptyCards.value).map((card, __index) => (
                              <View.Fragment key={View.keyFor(card.id)}>
                                {
                                  <li data-testid={`notetype-empty-card-${card.id}`} className="truncate">
                                    {t.value('notetype.empty.cleanup.entry', {
                                      note_type: noteTypeName(card.note_type_id),
                                      template: templateName(card.note_type_id, card.template),
                                    })}
                                  </li>
                                }
                              </View.Fragment>
                            ))}
                          </ul>
                        </>
                      ) : (
                        <>
                          {!emptyImpact.value ? (
                            <p data-testid="notetype-empty-none" className="text-sm text-muted-foreground">
                              {t.value('notetype.empty.cleanup.none')}
                            </p>
                          ) : null}
                        </>
                      )}
                    </>
                  )}
                  {emptyImpact.value ? (
                    <dl
                      data-testid="notetype-empty-impact"
                      className="mt-3 space-y-1 border-t border-border pt-3 text-sm"
                    >
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-muted-foreground">{t.value('notetype.empty.cleanup.cards_removed')}</dt>
                        <dd data-testid="notetype-empty-removed" className="font-semibold tabular-nums text-foreground">
                          {emptyImpact.value.cards_removed}
                        </dd>
                      </div>
                      <div className="flex items-center justify-between gap-4">
                        <dt className="text-muted-foreground">{t.value('notetype.empty.cleanup.reviews_kept')}</dt>
                        <dd data-testid="notetype-empty-reviews" className="font-semibold tabular-nums text-foreground">
                          {emptyImpact.value.reviews_on_removed_cards}
                        </dd>
                      </div>
                    </dl>
                  ) : null}
                  <div className="mt-5 flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onclick={() => (emptyOpen.value = false)}
                      testId="notetype-empty-cancel"
                      children={() => <span>{t.value('notetype.change.cancel')}</span>}
                    />
                    <Button
                      variant="outline"
                      onclick={() => void previewEmptyCards()}
                      disabled={emptyCards.value.length === 0 || emptyLoading.value}
                      testId="notetype-empty-preview"
                      children={() => <span>{t.value('notetype.empty.cleanup.preview')}</span>}
                    />
                    <Button
                      variant="danger"
                      onclick={() => void confirmEmptyCards()}
                      disabled={!emptyImpact.value || emptyImpact.value.cards_removed === 0}
                      loading={emptyRemoving.value}
                      testId="notetype-empty-confirm"
                      children={() => <span>{t.value('notetype.empty.cleanup.confirm')}</span>}
                    />
                  </div>
                </>
              )}
            />{' '}
            <Dialog
              open={changeOpen.value}
              onOpenChange={(open) => {
                if (!open) changeOpen.value = false;
              }}
              title={t.value('notetype.change.title')}
              description={t.value('notetype.change.description')}
              size="lg"
              testId="notetype-change-dialog"
              children={() => (
                <>
                  {changeError.value ? (
                    <p
                      role="alert"
                      data-testid="notetype-change-error"
                      className="mb-3 text-sm text-destructive-foreground"
                    >
                      {t.value(changeError.value)}
                    </p>
                  ) : null}
                  {changeTargets.value.length === 0 ? (
                    <p data-testid="notetype-change-no-targets" className="text-sm text-muted-foreground">
                      {t.value('notetype.change.no_targets')}
                    </p>
                  ) : (
                    <>
                      <div>
                        <span className="text-sm font-medium text-foreground">{t.value('notetype.change.target')}</span>
                        <Select
                          testId="notetype-change-target"
                          value={changeTargetId.value}
                          onValueChange={chooseChangeTarget}
                          options={changeTargetOptions.value}
                          ariaLabel={t.value('notetype.change.target')}
                          class="mt-1"
                        />
                      </div>
                      {changeTarget.value ? (
                        <>
                          <section data-testid="notetype-change-fields" className="mt-4">
                            <h3 className="text-sm font-semibold text-foreground">
                              {t.value('notetype.change.fields')}
                            </h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {t.value('notetype.change.field_hint')}
                            </p>
                            <div className="mt-2 space-y-2">
                              {View.items(changeTargetRows.value).map((field, __index) => (
                                <View.Fragment key={View.keyFor(field.id)}>
                                  {
                                    <div className="grid items-center gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                                      <span className="text-sm text-foreground">{field.name}</span>
                                      <Select
                                        testId={`notetype-change-field-${field.id}`}
                                        value={changeFieldMap.value[field.id] ?? ''}
                                        onValueChange={(sourceId) => setChangeField(field.id, sourceId)}
                                        options={sourceFieldOptions(field.id)}
                                        ariaLabel={t.value('notetype.change.field_for', { field: field.name })}
                                      />
                                    </div>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                          </section>
                          {changeTemplateRows.value.length > 0 ? (
                            <section data-testid="notetype-change-templates" className="mt-4">
                              <h3 className="text-sm font-semibold text-foreground">
                                {t.value('notetype.change.templates')}
                              </h3>
                              <p className="mt-0.5 text-xs text-muted-foreground">
                                {t.value('notetype.change.template_hint')}
                              </p>
                              <div className="mt-2 space-y-2">
                                {View.items(changeTemplateRows.value).map((template, __index) => (
                                  <View.Fragment key={View.keyFor(template.id)}>
                                    {
                                      <div className="grid items-center gap-2 sm:grid-cols-[10rem_minmax(0,1fr)]">
                                        <span className="text-sm text-foreground">{template.name}</span>
                                        <Select
                                          testId={`notetype-change-template-${template.id}`}
                                          value={changeTemplateMap.value[template.id] ?? ''}
                                          onValueChange={(targetId) => setChangeTemplate(template.id, targetId)}
                                          options={targetTemplateOptions(template.id)}
                                          ariaLabel={t.value('notetype.change.template_for', {
                                            template: template.name,
                                          })}
                                        />
                                      </div>
                                    }
                                  </View.Fragment>
                                ))}
                              </div>
                            </section>
                          ) : null}
                          {changeImpact.value ? (
                            <dl
                              data-testid="notetype-change-impact"
                              className="mt-4 space-y-1 border-t border-border pt-3 text-sm"
                            >
                              <div className="flex items-center justify-between gap-4">
                                <dt className="text-muted-foreground">{t.value('notetype.change.notes_moved')}</dt>
                                <dd
                                  data-testid="notetype-change-notes"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {changeImpact.value.notes_moved}
                                </dd>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <dt className="text-muted-foreground">{t.value('notetype.change.cards_moved')}</dt>
                                <dd
                                  data-testid="notetype-change-moved"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {changeImpact.value.cards_moved}
                                </dd>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <dt className="text-muted-foreground">{t.value('notetype.change.cards_added')}</dt>
                                <dd
                                  data-testid="notetype-change-added"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {changeImpact.value.cards_added}
                                </dd>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <dt className="text-muted-foreground">{t.value('notetype.change.cards_removed')}</dt>
                                <dd
                                  data-testid="notetype-change-removed"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {changeImpact.value.cards_removed}
                                </dd>
                              </div>
                              <div className="flex items-center justify-between gap-4">
                                <dt className="text-muted-foreground">{t.value('notetype.change.reviews')}</dt>
                                <dd
                                  data-testid="notetype-change-reviews"
                                  className="font-semibold tabular-nums text-foreground"
                                >
                                  {changeImpact.value.reviews_on_removed_cards}
                                </dd>
                              </div>
                            </dl>
                          ) : null}
                        </>
                      ) : null}
                    </>
                  )}
                  <div className="mt-5 flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onclick={() => (changeOpen.value = false)}
                      testId="notetype-change-cancel"
                      children={() => <span>{t.value('notetype.change.cancel')}</span>}
                    />
                    <Button
                      variant="outline"
                      onclick={() => void previewChange()}
                      disabled={!changeTarget.value || changeRunning.value}
                      testId="notetype-change-preview"
                      children={() => <span>{t.value('notetype.change.preview')}</span>}
                    />
                    <Button
                      onclick={() => void requestChange()}
                      disabled={!changeTarget.value}
                      loading={changeRunning.value}
                      testId="notetype-change-submit"
                      children={() => <span>{t.value('notetype.change.confirm')}</span>}
                    />
                  </div>
                </>
              )}
            />{' '}
            <Dialog
              open={changeConfirmOpen.value}
              onOpenChange={(open) => {
                if (!open) changeConfirmOpen.value = false;
              }}
              title={t.value('notetype.change.removal_title')}
              description={t.value('notetype.change.removal_description', {
                cards: changeImpact.value?.cards_removed ?? 0,
              })}
              testId="notetype-change-confirm-dialog"
              children={() => (
                <div className="mt-4 flex justify-end gap-2">
                  <Button
                    variant="outline"
                    onclick={() => (changeConfirmOpen.value = false)}
                    testId="notetype-change-confirm-cancel"
                    children={() => <span>{t.value('notetype.change.cancel')}</span>}
                  />
                  <Button
                    variant="danger"
                    onclick={() => void commitChange(true)}
                    loading={changeRunning.value}
                    testId="notetype-change-confirm-removal"
                    children={() => <span>{t.value('notetype.change.removal_confirm')}</span>}
                  />
                </div>
              )}
            />{' '}
            <Dialog
              open={createOpen.value}
              onOpenChange={(open) => {
                if (!open) createOpen.value = false;
              }}
              title={t.value('notetype.create.title')}
              description={t.value('notetype.create.hint')}
              size="lg"
              testId="notetype-create-dialog"
              children={() => (
                <>
                  <div className="mb-4 flex flex-wrap gap-2">
                    <Button
                      variant={createMode.value === 'stock' ? 'primary' : 'outline'}
                      size="sm"
                      onclick={() => chooseCreateMode('stock')}
                      testId="notetype-create-mode-stock"
                      children={() => <span>{t.value('notetype.create.mode.stock')}</span>}
                    />
                    <Button
                      variant={createMode.value === 'copy' ? 'primary' : 'outline'}
                      size="sm"
                      onclick={() => chooseCreateMode('copy')}
                      testId="notetype-create-mode-copy"
                      children={() => <span>{t.value('notetype.create.mode.copy')}</span>}
                    />
                  </div>
                  {createError.value ? (
                    <p
                      role="alert"
                      data-testid="notetype-create-error"
                      className="mb-3 text-sm text-destructive-foreground"
                    >
                      {t.value(createError.value)}
                    </p>
                  ) : null}
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void submitCreate();
                    }}
                    data-testid="notetype-create-form"
                    className="space-y-4"
                  >
                    {createMode.value === 'stock' ? (
                      <div>
                        <span className="text-sm font-medium text-foreground">{t.value('notetype.create.stock')}</span>
                        <Select
                          testId="notetype-create-stock"
                          value={createStockId.value}
                          onValueChange={chooseStock}
                          options={stockOptions.value}
                          ariaLabel={t.value('notetype.create.stock')}
                          class="mt-1"
                        />
                        <p className="mt-1 text-xs text-muted-foreground">{t.value('notetype.create.stock_hint')}</p>
                      </div>
                    ) : (
                      <div>
                        <span className="text-sm font-medium text-foreground">
                          {t.value('notetype.create.copy_source')}
                        </span>
                        <Select
                          testId="notetype-create-source"
                          value={createSourceId.value}
                          onValueChange={chooseCopySource}
                          options={copyOptions.value}
                          ariaLabel={t.value('notetype.create.copy_source')}
                          class="mt-1"
                        />
                      </div>
                    )}
                    <label className="block">
                      <span className="text-sm font-medium text-foreground">{t.value('notetype.create.name')}</span>
                      <input
                        type="text"
                        required={true}
                        data-testid="notetype-create-name"
                        className="field-input mt-1 block w-full text-sm"
                        value={createName.value ?? ''}
                        onInput={(__event) => {
                          createName.value = View.inputValue(__event.currentTarget, createName.value);
                        }}
                      />
                    </label>
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="outline"
                        onclick={() => (createOpen.value = false)}
                        testId="notetype-create-cancel"
                        children={() => <span>{t.value('notetype.impact.cancel')}</span>}
                      />
                      <Button
                        type="submit"
                        loading={creating.value}
                        testId="notetype-create-submit"
                        children={() => <span>{t.value('notetype.create.submit')}</span>}
                      />
                    </div>
                  </form>
                </>
              )}
            />{' '}
            <Dialog
              open={impactOpen.value}
              onOpenChange={(open) => {
                if (!open) impactOpen.value = false;
              }}
              title={t.value('notetype.impact.title')}
              description={t.value('notetype.impact.description')}
              testId="notetype-impact-dialog"
              children={() => (
                <>
                  {impact.value ? (
                    <>
                      <dl data-testid="notetype-impact" className="space-y-2 text-sm">
                        <div className="flex items-center justify-between gap-4">
                          <dt className="text-muted-foreground">{t.value('notetype.impact.added')}</dt>
                          <dd
                            data-testid="notetype-impact-added"
                            className="font-semibold tabular-nums text-foreground"
                          >
                            {impact.value.cards_added}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <dt className="text-muted-foreground">{t.value('notetype.impact.removed')}</dt>
                          <dd
                            data-testid="notetype-impact-removed"
                            className="font-semibold tabular-nums text-foreground"
                          >
                            {impact.value.cards_removed}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-4">
                          <dt className="text-muted-foreground">{t.value('notetype.impact.reviews')}</dt>
                          <dd
                            data-testid="notetype-impact-reviews"
                            className="font-semibold tabular-nums text-foreground"
                          >
                            {impact.value.reviews_on_removed_cards}
                          </dd>
                        </div>
                      </dl>
                      {impact.value.cards_removed > 0 ? (
                        <p data-testid="notetype-impact-warning" className="mt-3 text-xs text-destructive-foreground">
                          {t.value('notetype.impact.removal_warning')}
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  <div className="mt-5 flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onclick={() => (impactOpen.value = false)}
                      testId="notetype-impact-cancel"
                      children={() => <span>{t.value('notetype.impact.cancel')}</span>}
                    />
                    <Button
                      onclick={() => void confirmImpact()}
                      loading={saving.value}
                      testId="notetype-impact-confirm"
                      children={() => <span>{t.value('notetype.impact.confirm')}</span>}
                    />
                  </div>
                </>
              )}
            />{' '}
            <Dialog
              open={deleteOpen.value}
              onOpenChange={(open) => {
                if (!open) closeDeleteDialog();
              }}
              title={deletePurgeImpact.value ? t.value('notetype.purge.title') : t.value('notetype.type.delete.title')}
              description={
                deletePurgeImpact.value
                  ? t.value('notetype.purge.description', {
                      notes: deletePurgeImpact.value.deleted_notes,
                      cards: deletePurgeImpact.value.cards,
                      reviews: deletePurgeImpact.value.reviews,
                    })
                  : t.value('notetype.type.delete.confirm', { name: draft.value?.name ?? '' })
              }
              testId="notetype-delete-dialog"
              children={() => (
                <>
                  {deletePurgeImpact.value ? (
                    <dl
                      data-testid="notetype-purge-impact"
                      className="mt-3 grid grid-cols-1 gap-1 text-sm sm:grid-cols-3"
                    >
                      <div>
                        <dt className="text-muted-foreground">{t.value('notetype.purge.notes')}</dt>
                        <dd data-testid="notetype-purge-notes">{deletePurgeImpact.value.deleted_notes}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{t.value('notetype.purge.cards')}</dt>
                        <dd data-testid="notetype-purge-cards">{deletePurgeImpact.value.cards}</dd>
                      </div>
                      <div>
                        <dt className="text-muted-foreground">{t.value('notetype.purge.reviews')}</dt>
                        <dd data-testid="notetype-purge-reviews">{deletePurgeImpact.value.reviews}</dd>
                      </div>
                    </dl>
                  ) : null}
                  {deleteError.value ? (
                    <p role="alert" data-testid="notetype-delete-error" className="text-sm text-destructive-foreground">
                      {t.value(deleteError.value)}
                    </p>
                  ) : null}
                  <div className="mt-4 flex justify-end gap-2">
                    <Button
                      variant="outline"
                      onclick={closeDeleteDialog}
                      testId="notetype-delete-cancel"
                      children={() => <span>{t.value('notetype.impact.cancel')}</span>}
                    />
                    <Button
                      variant="danger"
                      onclick={() => void confirmDelete()}
                      loading={deleting.value}
                      testId="notetype-delete-confirm"
                      children={() => (
                        <span>
                          {deletePurgeImpact.value
                            ? t.value('notetype.purge.confirm')
                            : t.value('notetype.type.delete')}
                        </span>
                      )}
                    />
                  </div>
                </>
              )}
            />
          </>
        )}
      />
    );
  };
});
export default NoteTypesView;
