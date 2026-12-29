import { projectLearning, type LearnerPanel } from './learnerPanel';
import { saveWorkflowResult } from './tutorWorkflowResult';
import * as View from '../../react/view';
import { localeStore } from '../../i18n';
import { teacherText as t } from '../../i18n/teacher';
import { type TutorApprovalRequest } from './harness';
import { studentData } from '../../site/student';
import { destinations, applyStudyDraft } from './studyTools';

import type { PanelRequest } from './learnerPanel';
export function createTutorTools(
  data: ReturnType<typeof studentData>,
  attachment: { value: string },
  key: string,
  scrollDown: () => Promise<void>,
) {
  const { study, ext: extSnapshot } = data;
  const panel = View.state<LearnerPanel | null>(null);
  const allowKey = key + ':allow-add';

  function readPermission() {
    try {
      return localStorage.getItem(allowKey) === 'yes';
    } catch {
      return false;
    }
  }
  const allowAdds = View.state(readPermission());
  function setPermission(allow: boolean) {
    allowAdds.value = allow;
    try {
      localStorage.setItem(allowKey, allow ? 'yes' : 'no');
    } catch {
      allowAdds.value = false;
    }
  }
  const safeAdds = new Set([
    'study.save_note',
    'study.create_todo',
    'study.add_vocabulary',
    'study.save_word',
  ]);
  const pendingApproval = View.state<{ req: TutorApprovalRequest; resolve: (ok: boolean) => void } | null>(
    null,
  );
  function settleApproval(ok: boolean) {
    if (!pendingApproval.value) return;
    pendingApproval.value.resolve(ok);
    pendingApproval.value = null;
  }

  function requestApproval(req: TutorApprovalRequest) {
    if (!req.afterRead && allowAdds.value && readPermission() && safeAdds.has(req.action)) return Promise.resolve(true);
    settleApproval(false);
    return new Promise<boolean>((resolve) => {
      pendingApproval.value = { req, resolve };
      void scrollDown();
    });
  }
  function showPanel(request: PanelRequest) {
    if (request.approved && request.result) {
      const saved = saveWorkflowResult(request, study, extSnapshot);
      data.save();
      return saved;
    }
    panel.value = projectLearning(
      request,
      study,
      extSnapshot,
      attachment.value,
      localeStore.value.startsWith('zh'),
    );
    return undefined;
  }
  function applyApproved(action: string, text: string) {
    const applied = applyStudyDraft(study, extSnapshot, action, text, t.value.teacher);
    if (applied) data.save();
    if (action === 'study.batch') return { applied, answer: applied ? t.value.batchSaved : t.value.batchFailed };
    if (!applied) return { applied, answer: t.value.changeFailed };
    panel.value = {
      rows: [t.value.changeSaved],
      href: destinations.get(action),
    };
    return { applied };
  }
  return {
    panel,
    allowAdds,
    setPermission,
    pendingApproval,
    requestApproval,
    settleApproval,
    showPanel,
    applyApproved,
  };
}
