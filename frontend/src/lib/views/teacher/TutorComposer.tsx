import * as View from '../../react/view';
import {
  ArrowUp,
  Check,
  ChevronDown,
  FileText,
  Plus,
  ShieldCheck,
  Square,
  X,
  ArrowUpRight,
  Sparkles,
} from 'lucide-react';
import { navigate } from '../../router';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { links } from './navigation';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function TutorComposer({ session }: { session: TutorSession }) {
  useSignals();
  const {
    scrollDown,

    showStatsCard,
    showTodoPanel,
    picker,
    mode,
    draft,
    pending,
    blocked,
    input,
    pickerFile,
    contextLimit,
    usedTokens,
    usageText,
    contextLabel,

    halt,

    attach,
    send,
    selection,
    modelBusy,
    modelError,
    selectedModel,
    loadModels,
    canSend,
    allowAdds,
    setPermission,
  } = session;

  return (
    <>
      {' '}
      <div className="compose-wrap">
        <div className="composer">
          {picker.value ? (
            <div className="popover">
              <button
                onClick={() => {
                  picker.value = false;
                  pickerFile.value?.click();
                }}
              >
                <FileText />
                {t.value.upload}
              </button>
              <button
                onClick={() => {
                  picker.value = false;
                  showStatsCard.value = true;
                  void scrollDown();
                }}
              >
                <Sparkles />
                {localeStore.value.startsWith('zh') ? '查询学习数据' : 'Inspect study snapshot'}
              </button>
              <button
                onClick={() => {
                  picker.value = false;
                  showTodoPanel.value = true;
                  void scrollDown();
                }}
              >
                <Check />
                {localeStore.value.startsWith('zh') ? '快捷待办清单' : 'Quick todos'}
              </button>
              <button onClick={() => navigate(links.hub)}>
                <ArrowUpRight />
                {t.value.hub}
              </button>
            </div>
          ) : (
            <>
              {mode.value ? (
                <div className="popover model-popover">
                  <strong>{t.value.mode}</strong>
                  {View.items(selection.value?.models ?? []).map((model) => (
                    <View.Fragment key={model.id}>
                      <button
                        disabled={!model.enabled || modelBusy.value}
                        aria-pressed={selectedModel.value?.id === model.id}
                        onClick={() => {
                          if (selectedModel.value?.id === model.id) mode.value = false;
                          else void loadModels(model.id);
                        }}
                      >
                        <span>{model.name}</span>
                        {!model.enabled ? (
                          <small>{t.value.modelDisabled}</small>
                        ) : (
                          <>{selectedModel.value?.id === model.id ? <Check /> : null}</>
                        )}
                      </button>
                    </View.Fragment>
                  ))}
                  {modelError.value ? (
                    <button disabled={modelBusy.value} onClick={() => loadModels()}>
                      {t.value.retry}
                    </button>
                  ) : null}
                  <small>{t.value.modelHint}</small>
                </div>
              ) : null}
            </>
          )}
          <input
            type="file"
            hidden={true}
            accept=".txt,.md"
            onChange={attach}
            ref={(node) => {
              pickerFile.value = node ?? undefined;
            }}
          />
          <textarea
            rows={1}
            placeholder={blocked.value ? t.value.waitForReply : t.value.ask}
            readOnly={blocked.value}
            aria-label={t.value.ask}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                if (!blocked.value) void send();
              }
            }}
            className="field-frame-body"
            ref={(node) => {
              input.value = node ?? undefined;
            }}
            value={draft.value ?? ''}
            onInput={(event) => {
              draft.value = View.inputValue(event.currentTarget, draft.value);
            }}
          />
          <div className="toolbar">
            <button
              disabled={blocked.value}
              aria-label={t.value.add}
              title={t.value.add}
              aria-expanded={picker.value}
              onClick={() => {
                picker.value = !picker.value;
                mode.value = false;
              }}
              className="icon"
            >
              {picker.value ? <X /> : <Plus />}
            </button>
            <button
              disabled={pending.value}
              onClick={() => {
                mode.value = !mode.value;
                picker.value = false;
              }}
              aria-expanded={mode.value}
              className="agent"
            >
              <Sparkles />
              <span>
                {selectedModel.value?.name ?? (modelBusy.value ? t.value.modelLoading : t.value.chooseModel)}
              </span>
              <ChevronDown />
            </button>
            <label
              className="agent tutor-permissions"
              title={t.value.permissions + ' · ' + t.value.allowAdds}
            >
              <ShieldCheck aria-hidden="true" />
              <span>{allowAdds.value ? t.value.autoAdd : t.value.confirmAdds}</span>
              <ChevronDown aria-hidden="true" />
              <select
                aria-label={t.value.permissions}
                value={allowAdds.value ? 'yes' : 'no'}
                onFocus={() => {
                  picker.value = mode.value = false;
                }}
                onChange={(event) => {
                  setPermission(event.currentTarget.value === 'yes');
                }}
              >
                <optgroup label={t.value.permissions}>
                  <option value="no">{t.value.confirmAdds}</option>
                  <option value="yes">{t.value.autoAddDetail}</option>
                </optgroup>
              </select>
            </label>
            <div title={contextLabel.value} className="context-usage">
              <span>
                <span className="context-label">{t.value.context} </span>
                {usageText.value}
              </span>
              <progress
                aria-label={t.value.context}
                aria-valuetext={contextLabel.value}
                value={Math.min(usedTokens.value, contextLimit.value)}
                max={contextLimit.value}
              />
            </div>
            {pending.value ? (
              <button aria-label={t.value.stop} onClick={halt} className="send">
                <Square fill="currentColor" />
              </button>
            ) : (
              <button
                aria-label={t.value.send}
                disabled={blocked.value || !canSend.value || !draft.value.trim()}
                onClick={() => send()}
                className="send"
              >
                <ArrowUp />
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
