import type { ModelConfigItem } from '../../site/types';
import * as View from '../../react/view';
import { onMount } from '../../react/view';
import { authStore } from '../../auth';
import { teacherText as t } from '../../i18n/teacher';
import { studentData } from '../../site/student';
import { siteRequest } from '../../site/backend';
import { signalModelSelection, watchModelSelection } from '../../site/model-selection';

type ModelSelection = {
  modelRevision: number;
  models: ModelConfigItem[];
  selectedModelId: string;
  tutorContextLimit: number;
  maxGenerationTokens: number;
};

export function createTutorModels(
  pending: { value: boolean },
  extSnapshot: ReturnType<typeof studentData>['ext'],
  mode: { value: boolean },
  input: { value: HTMLTextAreaElement | undefined },
  notify: (message: string) => void,
) {
  const selection = View.state<ModelSelection>();
  const modelBusy = View.state(false);
  const modelError = View.state(false);
  let refreshAfterTurn = false;
  const modelController = new AbortController();
  const selectedModel = View.computed(() =>
    selection.value?.models.find((model) => model.id === selection.value?.selectedModelId),
  );
  const canSend = View.computed(() => selectedModel.value?.enabled && !modelBusy.value);

  async function loadModels(id?: string) {
    const owner = authStore.value.user?.id;
    if (!owner) return;
    if ((pending.value && (id || selection.value)) || modelBusy.value) {
      refreshAfterTurn = true;
      return;
    }
    modelBusy.value = true;
    modelError.value = false;
    try {
      const signal = AbortSignal.any([modelController.signal, AbortSignal.timeout(15000)]);
      const command = id ? { action: 'select', id } : undefined;
      const result = await siteRequest<ModelSelection>('models', command, id ? 'POST' : 'GET', signal);
      signal.throwIfAborted();
      selection.value = result;
      if (extSnapshot.selectedModelId !== result.selectedModelId)
        extSnapshot.selectedModelId = result.selectedModelId;
      if (id) {
        mode.value = false;
        signalModelSelection(owner);
        input.value?.focus();
      }
    } catch {
      if (!modelController.signal.aborted) {
        modelError.value = true;
        if (id) notify(t.value.modelFailed);
      }
    } finally {
      modelBusy.value = false;
      refreshModelsIfNeeded();
    }
  }

  function refreshModelsIfNeeded() {
    if (!refreshAfterTurn || pending.value || modelController.signal.aborted) return;
    refreshAfterTurn = false;
    void loadModels();
  }

  onMount(() => {
    const owner = authStore.value.user?.id;
    if (!owner) return;
    void loadModels();
    const stop = watchModelSelection(owner, () => void loadModels());
    return () => {
      stop();
      modelController.abort();
    };
  });

  return { selection, selectedModel, modelBusy, modelError, loadModels, canSend, refreshModelsIfNeeded };
}
