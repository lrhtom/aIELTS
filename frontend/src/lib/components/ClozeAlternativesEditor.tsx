import * as View from '../react/view';
import { t } from '../i18n';
import Badge from './ui/Badge';
import Button from './ui/Button';
import Select from './ui/Select';
import Dialog from './ui/Dialog';
import {
  extractPhysicalBlanks,
  groupPhysicalBlanks,
  parseClozeMetadata,
  computeUnlinkedAlternatives,
  serializeClozeMetadata,
  reassociateUnlinked,
  deleteUnlinked,
  normalizeAnswer,
  createDict,
  isEntryInvalid,
  isGroupInvalid,
  repairInvalidGroup,
  repairInvalidEntry,
  type BlankGroup,
  type ParsedClozeMetadata,
} from '../cloze-alternatives';
import { TriangleAlert, Plus, X, RotateCcw } from 'lucide-react';

interface Props {
  textFieldValue: string;
  metaValue: string;
  onchange: (nextMeta: string) => void;
}
type ViewProps = Props;
const ClozeAlternativesEditor = View.component<ViewProps>(function ClozeAlternativesEditor(__input) {
  const textFieldValue = View.prop(__input, 'textFieldValue');
  const metaValue = View.prop(__input, 'metaValue');
  const onchange = View.prop(__input, 'onchange');

  const blanks = View.computed(() => extractPhysicalBlanks(textFieldValue.value));
  const activeGroups = View.computed(() => groupPhysicalBlanks(blanks.value));

  const lastSerialized = View.state('');

  const lastIncomingMeta = View.state(metaValue.value);

  const meta = View.state<ParsedClozeMetadata>(parseClozeMetadata(metaValue.value));
  const metaVersion = View.state(0);

  View.watch(() => {
    if (metaValue.value !== lastIncomingMeta.value) {
      lastIncomingMeta.value = metaValue.value;
      if (metaValue.value !== lastSerialized.value) {
        meta.value = parseClozeMetadata(metaValue.value);
        metaVersion.value++;
      }
    }
  });

  const unlinked = View.computed(() => {
    void metaVersion.value;
    return computeUnlinkedAlternatives(meta.value, activeGroups.value);
  });
  const unlinkedInvalidGroups = View.computed(() => {
    void metaVersion.value;
    return Object.keys(meta.value.invalidGroups).filter(
      (num) => !activeGroups.value.some((group) => String(group.clozeOrdinal) === num),
    );
  });

  const resetConfirmOpen = View.state(false);

  // Track inputs and errors per group key
  const candidateInputs = View.state<Record<string, string>>({});
  const candidateErrors = View.state<Record<string, string>>({});
  const composing = View.state(false);
  const reassociateError = View.state('');

  function emitUpdate(): void {
    metaVersion.value++;
    const nextStr = serializeClozeMetadata(meta.value);
    lastSerialized.value = nextStr;
    onchange.value(nextStr);
  }

  function handleResetMalformed(): void {
    const unknownRootKeys = meta.value.invalidCapability !== undefined ? meta.value.unknownRootKeys : createDict();
    meta.value = {
      valid: true,
      raw: '',
      unknownRootKeys,
      invalidGroups: createDict(),
      invalidEntries: createDict(),
      clozeAccept: createDict(),
    };
    resetConfirmOpen.value = false;
    emitUpdate();
  }

  function addAlternative(group: BlankGroup): void {
    if (
      isGroupInvalid(meta.value, String(group.clozeOrdinal)) ||
      isEntryInvalid(meta.value, String(group.clozeOrdinal), group.canonical)
    )
      return;
    const inputVal = (candidateInputs.value[group.key] || '').trim();
    if (!inputVal) return;

    // Check duplicate with canonical
    if (normalizeAnswer(inputVal) === normalizeAnswer(group.canonical)) {
      candidateErrors.value[group.key] = 'note_edit.cloze_alternatives.err_canonical';
      return;
    }

    const numKey = String(group.clozeOrdinal);
    if (!meta.value.clozeAccept[numKey]) {
      meta.value.clozeAccept[numKey] = createDict<string[]>();
    }
    const existing = meta.value.clozeAccept[numKey][group.canonical] || [];

    // Check duplicate with existing alternatives
    if (existing.some((alt) => normalizeAnswer(alt) === normalizeAnswer(inputVal))) {
      candidateErrors.value[group.key] = 'note_edit.cloze_alternatives.err_duplicate';
      return;
    }

    candidateErrors.value[group.key] = '';
    meta.value.clozeAccept[numKey][group.canonical] = [...existing, inputVal];
    candidateInputs.value[group.key] = '';
    emitUpdate();
  }

  function removeAlternative(group: BlankGroup, index: number): void {
    const numKey = String(group.clozeOrdinal);
    if (isGroupInvalid(meta.value, numKey) || isEntryInvalid(meta.value, numKey, group.canonical)) return;
    const existing = meta.value.clozeAccept[numKey]?.[group.canonical] || [];
    const next = [...existing];
    next.splice(index, 1);
    if (!meta.value.clozeAccept[numKey]) {
      meta.value.clozeAccept[numKey] = createDict<string[]>();
    }
    meta.value.clozeAccept[numKey][group.canonical] = next;
    emitUpdate();
  }

  function handleRepairEntry(group: BlankGroup): void {
    const numKey = String(group.clozeOrdinal);
    repairInvalidEntry(meta.value, numKey, group.canonical);
    emitUpdate();
  }

  function onKeyDown(event: React.KeyboardEvent, group: BlankGroup): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      if (composing.value || event.nativeEvent.isComposing || event.keyCode === 229) return;
      addAlternative(group);
    }
  }

  function handleReassociate(
    unlinkedItem: { clozeNumber: string; canonical: string; alternatives: string[] },
    targetKey: string,
  ): void {
    const targetGroup = activeGroups.value.find((g) => g.key === targetKey);
    if (!targetGroup) return;
    if (isEntryInvalid(meta.value, unlinkedItem.clozeNumber, unlinkedItem.canonical)) {
      reassociateError.value = 'note_edit.cloze_alternatives.err_reassociate_invalid_source';
      return;
    }
    try {
      reassociateUnlinked(meta.value, unlinkedItem, targetGroup);
      reassociateError.value = '';
      emitUpdate();
    } catch {
      reassociateError.value = 'note_edit.cloze_alternatives.err_reassociate_invalid_target';
    }
  }

  function handleDeleteUnlinked(unlinkedItem: {
    clozeNumber: string;
    canonical: string;
    alternatives: string[];
  }): void {
    deleteUnlinked(meta.value, unlinkedItem);
    emitUpdate();
  }
  return () => (
    <div
      data-testid="cloze-alternatives-editor"
      className="rounded-lg border border-border bg-card p-4 text-card-foreground shadow-sm"
    >
      <div className="mb-3">
        <h3 className="text-sm font-semibold text-foreground">{t.value('note_edit.cloze_alternatives.title')}</h3>
        <p className="mt-0.5 text-xs text-muted-foreground">{t.value('note_edit.cloze_alternatives.hint')}</p>
      </div>
      {!meta.value.valid ? (
        <div
          data-testid="cloze-alt-malformed-banner"
          className="rounded-md border border-amber-500/20 bg-amber-500/10 p-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <div className="flex items-start gap-2">
            <TriangleAlert className="size-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" />
            <div className="flex-1 min-w-0">
              <p className="text-xs font-medium">{t.value('note_edit.cloze_alternatives.malformed_warning')}</p>
              <div className="mt-2">
                <Button
                  variant="outline"
                  size="sm"
                  testId="cloze-alt-reset-btn"
                  onclick={() => {
                    resetConfirmOpen.value = true;
                  }}
                  class="h-7 text-xs gap-1.5"
                  children={() => (
                    <>
                      <RotateCcw className="size-3" />
                      <span>
                        {t.value(
                          meta.value.invalidCapability !== undefined
                            ? 'note_edit.cloze_alternatives.reset_capability'
                            : 'note_edit.cloze_alternatives.malformed_reset',
                        )}
                      </span>
                    </>
                  )}
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
          {activeGroups.value.length === 0 ? (
            <p className="text-xs text-muted-foreground py-2 italic">
              {t.value('note_edit.cloze_alternatives.no_alternatives')}
            </p>
          ) : (
            <View.Fragment key={View.keyFor(metaVersion.value)}>
              {
                <div className="space-y-4">
                  {View.items(activeGroups.value).map((group, groupIdx) => (
                    <View.Fragment key={View.keyFor(group.key)}>
                      {(() => {
                        const alts = meta.value.clozeAccept[String(group.clozeOrdinal)]?.[group.canonical] ?? [];
                        const err = candidateErrors.value[group.key];
                        return (
                          <div
                            data-testid={`cloze-alt-group-${group.clozeOrdinal}-${groupIdx}`}
                            className="rounded-md border border-border/80 bg-background/50 p-3"
                          >
                            <div className="flex items-center gap-2">
                              <Badge
                                variant="neutral"
                                class="font-mono text-xs"
                                children={() => (
                                  <>
                                    {' c'}
                                    {group.clozeOrdinal}
                                  </>
                                )}
                              />
                              <span className="text-xs font-medium text-muted-foreground">
                                {t.value('note_edit.cloze_alternatives.canonical')}
                                {':'}
                              </span>
                              <span data-testid="cloze-alt-canonical" className="text-sm font-semibold text-foreground">
                                {group.canonical}
                              </span>
                            </div>
                            {group.occurrences.length >= 2 ? (
                              <div
                                data-testid="cloze-alt-shared-notice"
                                className="mt-2 rounded bg-muted/60 px-2.5 py-1.5 text-xs font-medium text-amber-700 dark:text-amber-300"
                              >
                                {group.occurrences.length === 2
                                  ? t.value('note_edit.cloze_alternatives.shared_notice_two')
                                  : t.value('note_edit.cloze_alternatives.shared_notice_other', {
                                      count: group.occurrences.length,
                                    })}
                              </div>
                            ) : null}
                            {isEntryInvalid(meta.value, String(group.clozeOrdinal), group.canonical) ? (
                              <div
                                data-testid="cloze-alt-invalid-entry-warning"
                                className="mt-2 rounded bg-amber-500/10 border border-amber-500/20 p-2 text-xs text-amber-900 dark:text-amber-200 flex items-center justify-between gap-2"
                              >
                                <span>{t.value('note_edit.cloze_alternatives.entry_invalid_warning')}</span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  testId="cloze-alt-repair-entry-btn"
                                  onclick={() => handleRepairEntry(group)}
                                  class="h-6 text-xs text-foreground shrink-0"
                                  children={() => <>{t.value('note_edit.cloze_alternatives.repair_entry')}</>}
                                />
                              </div>
                            ) : null}
                            {isGroupInvalid(meta.value, String(group.clozeOrdinal)) ? (
                              <div
                                data-testid="cloze-alt-invalid-group-warning"
                                className="mt-2 rounded border border-amber-500/20 bg-amber-500/10 p-2 text-xs"
                              >
                                <span>{t.value('note_edit.cloze_alternatives.group_invalid_warning')}</span>
                                <Button
                                  variant="outline"
                                  size="sm"
                                  testId="cloze-alt-repair-group-btn"
                                  onclick={() => {
                                    repairInvalidGroup(meta.value, String(group.clozeOrdinal));
                                    emitUpdate();
                                  }}
                                  children={() => <>{t.value('note_edit.cloze_alternatives.repair_group')}</>}
                                />
                              </div>
                            ) : null}{' '}
                            <ul className="mt-2 space-y-1 text-xs text-muted-foreground border-l-2 border-border/60 pl-2.5">
                              {View.items(group.occurrences).map((occ, __index) => (
                                <View.Fragment key={View.keyFor(occ.occurrenceIndex)}>
                                  {
                                    <li className="flex flex-wrap items-center gap-1.5">
                                      <span className="font-medium text-foreground/80">
                                        {t.value('note_edit.cloze_alternatives.position', {
                                          index: occ.occurrenceIndex,
                                        })}
                                        {':'}
                                      </span>
                                      <span className="font-mono text-[11px] text-muted-foreground">
                                        {' "'}
                                        {occ.contextBefore}
                                        <strong className="text-foreground">
                                          {'['}
                                          {group.canonical}
                                          {']'}
                                        </strong>
                                        {occ.contextAfter}
                                        {'" '}
                                      </span>
                                      {occ.hint ? (
                                        <span className="text-muted-foreground/70">
                                          {'('}
                                          {t.value('note_edit.cloze_alternatives.hint_label')}
                                          {': '}
                                          {occ.hint}
                                          {')'}
                                        </span>
                                      ) : null}
                                    </li>
                                  }
                                </View.Fragment>
                              ))}
                            </ul>{' '}
                            <div className="mt-3">
                              {alts.length > 0 ? (
                                <div
                                  data-testid={`cloze-alt-pills-${group.clozeOrdinal}-${groupIdx}`}
                                  className="flex flex-wrap gap-1.5"
                                >
                                  {View.items(alts).map((alt, altIdx) => (
                                    <View.Fragment key={View.keyFor(altIdx)}>
                                      {
                                        <span
                                          data-testid="cloze-alt-pill"
                                          className="inline-flex items-center gap-1 rounded-md bg-secondary px-2 py-0.5 text-xs font-medium text-secondary-foreground"
                                        >
                                          <span>{alt}</span>
                                          <button
                                            type="button"
                                            onClick={() => removeAlternative(group, altIdx)}
                                            disabled={
                                              isGroupInvalid(meta.value, String(group.clozeOrdinal)) ||
                                              isEntryInvalid(meta.value, String(group.clozeOrdinal), group.canonical)
                                            }
                                            aria-label={t.value('note_edit.cloze_alternatives.remove_pill')}
                                            data-testid={`cloze-alt-remove-pill-${altIdx}`}
                                            className="text-muted-foreground hover:text-foreground cursor-pointer"
                                          >
                                            <X className="size-3" />
                                          </button>
                                        </span>
                                      }
                                    </View.Fragment>
                                  ))}
                                </div>
                              ) : (
                                <p className="text-xs text-muted-foreground/60 italic">
                                  {t.value('note_edit.cloze_alternatives.no_alternatives')}
                                </p>
                              )}
                            </div>{' '}
                            <div className="mt-2.5 flex items-center gap-2">
                              <input
                                type="text"
                                data-testid={`cloze-alt-input-${group.clozeOrdinal}-${groupIdx}`}
                                value={candidateInputs.value[group.key] || ''}
                                onInput={(e) => (candidateInputs.value[group.key] = e.currentTarget.value)}
                                onKeyDown={(e) => onKeyDown(e, group)}
                                onCompositionStart={() => (composing.value = true)}
                                onCompositionEnd={() => (composing.value = false)}
                                disabled={
                                  isGroupInvalid(meta.value, String(group.clozeOrdinal)) ||
                                  isEntryInvalid(meta.value, String(group.clozeOrdinal), group.canonical)
                                }
                                placeholder={t.value('note_edit.cloze_alternatives.add_placeholder')}
                                aria-label={t.value('note_edit.cloze_alternatives.add_placeholder')}
                                className="field-input h-8 text-xs flex-1 max-w-sm"
                              />
                              <Button
                                variant="outline"
                                size="sm"
                                testId={`cloze-alt-add-btn-${group.clozeOrdinal}-${groupIdx}`}
                                onclick={() => addAlternative(group)}
                                disabled={
                                  isGroupInvalid(meta.value, String(group.clozeOrdinal)) ||
                                  isEntryInvalid(meta.value, String(group.clozeOrdinal), group.canonical)
                                }
                                class="h-8 text-xs gap-1"
                                children={() => (
                                  <>
                                    <Plus className="size-3.5" />
                                    <span>{t.value('note_edit.cloze_alternatives.add_btn')}</span>
                                  </>
                                )}
                              />
                            </div>
                            {err ? (
                              <p
                                data-testid="cloze-alt-error"
                                className="mt-1 text-xs text-destructive-foreground font-medium"
                              >
                                {t.value(err)}
                              </p>
                            ) : null}
                          </div>
                        );
                      })()}
                    </View.Fragment>
                  ))}
                </div>
              }
            </View.Fragment>
          )}
        </>
      )}
      {meta.value.valid && unlinkedInvalidGroups.value.length > 0 ? (
        <div data-testid="cloze-alt-unlinked-invalid-groups" className="mt-4 space-y-2">
          {View.items(unlinkedInvalidGroups.value).map((number, __index) => (
            <View.Fragment key={View.keyFor(number)}>
              {
                <div
                  data-testid="cloze-alt-unlinked-invalid-group"
                  className="rounded border border-amber-500/20 bg-amber-500/10 p-2 text-xs"
                >
                  <span>
                    {'c'}
                    {number}
                    {': '}
                    {t.value('note_edit.cloze_alternatives.unlinked_invalid_group_warning')}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    testId={`cloze-alt-remove-invalid-group-${number}`}
                    onclick={() => {
                      delete meta.value.invalidGroups[number];
                      emitUpdate();
                    }}
                    children={() => <>{t.value('note_edit.cloze_alternatives.unlinked_delete')}</>}
                  />
                </div>
              }
            </View.Fragment>
          ))}
        </div>
      ) : null}{' '}
      {meta.value.valid && unlinked.value.length > 0 ? (
        <div data-testid="cloze-alt-unlinked-section" className="mt-6 border-t border-border pt-4">
          <h4 className="text-xs font-semibold text-foreground">
            {t.value('note_edit.cloze_alternatives.unlinked_title')}
          </h4>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {t.value('note_edit.cloze_alternatives.unlinked_desc')}
          </p>
          {reassociateError.value ? (
            <p role="alert" className="mt-2 text-xs text-destructive-foreground">
              {t.value(reassociateError.value)}
            </p>
          ) : null}
          <div className="mt-3 space-y-2">
            {View.items(unlinked.value).map((unlinkedItem, unlinkedIdx) => (
              <View.Fragment key={View.keyFor(`${unlinkedItem.clozeNumber}:::${unlinkedItem.canonical}`)}>
                {
                  <div
                    data-testid="cloze-alt-unlinked-item"
                    className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-border p-2.5 bg-muted/20"
                  >
                    <div className="flex flex-wrap items-center gap-2 min-w-0">
                      <Badge
                        variant="neutral"
                        class="font-mono text-xs"
                        children={() => (
                          <>
                            {'c'}
                            {unlinkedItem.clozeNumber}
                          </>
                        )}
                      />
                      <span className="text-xs font-medium text-foreground">
                        {unlinkedItem.canonical}
                        {':'}
                      </span>
                      {unlinkedItem.isInvalid ? (
                        <span className="text-xs text-amber-700">
                          {t.value('note_edit.cloze_alternatives.unlinked_invalid_warning')}
                        </span>
                      ) : null}
                      <div className="flex flex-wrap gap-1">
                        {View.items(unlinkedItem.alternatives).map((alt, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <span className="rounded bg-secondary/80 px-1.5 py-0.5 text-[11px] text-secondary-foreground">
                                {alt}
                              </span>
                            }
                          </View.Fragment>
                        ))}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {activeGroups.value.length > 0 ? (
                        <Select
                          ariaLabel={t.value('note_edit.cloze_alternatives.unlinked_target_placeholder')}
                          placeholder={t.value('note_edit.cloze_alternatives.unlinked_target_placeholder')}
                          testId={`cloze-alt-reassociate-select-${unlinkedIdx}`}
                          options={activeGroups.value.map((g) => ({
                            value: g.key,
                            label: `c${g.clozeOrdinal}: ${g.canonical}`,
                          }))}
                          onValueChange={(val) => handleReassociate(unlinkedItem, val)}
                          class="h-7 text-xs w-36"
                        />
                      ) : null}
                      <Button
                        variant="ghost"
                        size="sm"
                        testId={`cloze-alt-unlinked-delete-${unlinkedIdx}`}
                        onclick={() => handleDeleteUnlinked(unlinkedItem)}
                        class="h-7 text-xs text-muted-foreground hover:text-destructive"
                        children={() => <>{t.value('note_edit.cloze_alternatives.unlinked_delete')}</>}
                      />
                    </div>
                  </div>
                }
              </View.Fragment>
            ))}
          </div>
        </div>
      ) : null}
      <Dialog
        open={resetConfirmOpen.value}
        onOpenChange={(open) => {
          if (!open) resetConfirmOpen.value = false;
        }}
        title={t.value(
          meta.value.invalidCapability !== undefined
            ? 'note_edit.cloze_alternatives.reset_capability_title'
            : 'note_edit.cloze_alternatives.reset_title',
        )}
        description={t.value(
          meta.value.invalidCapability !== undefined
            ? 'note_edit.cloze_alternatives.reset_capability_warning'
            : 'note_edit.cloze_alternatives.reset_warning',
        )}
        testId="cloze-alt-reset-dialog"
        children={() => (
          <div className="mt-4 flex justify-end gap-2">
            <Button
              variant="outline"
              onclick={() => (resetConfirmOpen.value = false)}
              testId="cloze-alt-reset-cancel"
              children={() => <span>{t.value('common.cancel')}</span>}
            />
            <Button
              variant="danger"
              onclick={handleResetMalformed}
              testId="cloze-alt-reset-confirm"
              children={() => (
                <span>
                  {t.value(
                    meta.value.invalidCapability !== undefined
                      ? 'note_edit.cloze_alternatives.reset_capability'
                      : 'note_edit.cloze_alternatives.reset_confirm',
                  )}
                </span>
              )}
            />
          </div>
        )}
      />
    </div>
  );
});
export default ClozeAlternativesEditor;
