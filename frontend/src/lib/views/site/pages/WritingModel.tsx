import * as View from '../../../react/view';
import { authStore } from '../../../auth';
import { siteText as s } from '../../../i18n/site';
import { writingFlow as f } from '../../../i18n/writingFlow';
import { siteRequest } from '../../../site/backend';
import { watchModelSelection } from '../../../site/model-selection';
import type { ExtendedSiteState, ModelConfigItem } from '../../../site/types';

type Selection = { models: ModelConfigItem[]; selectedModelId: string };

const WritingModel = View.component<{ ext: ExtendedSiteState }>(function WritingModel(input) {
  const ext = View.prop(input, 'ext');
  const current = View.state('');
  View.watch(() => {
    const owner = authStore.value.user?.id;
    if (!owner) {
      const local = ext.value.modelConfigs.find((item) => item.id === ext.value.selectedModelId && item.enabled);
      current.value = local?.model || local?.name || f.value.noModel;
      return;
    }
    let request: AbortController | undefined;
    async function reload() {
      request?.abort();
      request = new AbortController();
      const signal = request.signal;
      try {
        const data = await siteRequest<Selection>('models', undefined, 'GET', signal);
        if (signal.aborted) return;
        const model = data.models.find((item) => item.id === data.selectedModelId && item.enabled);
        current.value = model?.model || model?.name || f.value.noModel;
      } catch {
        if (!signal.aborted) current.value = s.value.loadFailed;
      }
    }
    void reload();
    const stop = watchModelSelection(String(owner), () => void reload());
    return () => {
      request?.abort();
      stop();
    };
  });
  return () => (
    <div className="site-row">
      <span className="site-note">{f.value.model} · {current.value || s.value.loading}</span>
      <a className="site-btn sm" href="/models" target="_blank" rel="noopener noreferrer">{s.value.models}</a>
    </div>
  );
});

export default WritingModel;
