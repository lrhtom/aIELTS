import { projectLearning, type LearnerPanel } from './learnerPanel';
import { attempt, skills, type Skill } from './study';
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
    if (!req.afterRead && allowAdds.value && safeAdds.has(req.action)) return Promise.resolve(true);
    settleApproval(false);
    return new Promise<boolean>((resolve) => {
      pendingApproval.value = { req, resolve };
      void scrollDown();
    });
  }
  function showPanel(request: PanelRequest) {
    const result = request.result;
    if (request.approved && result) {
      if (typeof result.feedback === 'string' && result.feedback.trim()) {
        panel.value = { rows: [result.feedback] };
        return;
      }
      if (
        typeof result.prompt === 'string' &&
        result.prompt.trim() &&
        typeof result.skill === 'string' &&
        skills.some((s) => s === result.skill)
      ) {
        const skill = result.skill as Skill;
        const exercise = attempt({
          prompt: result.prompt,
          passage: typeof result.passage === 'string' ? result.passage : undefined,
          choices: Array.isArray(result.choices)
            ? result.choices.filter((s): s is string => typeof s === 'string')
            : undefined,
          correct: typeof result.correct === 'number' ? result.correct : undefined,
          explanation: typeof result.explanation === 'string' ? result.explanation : undefined,
        });
        exercise.generated = true;
        study.archive.unshift({ skill, attempt: exercise });
        data.save();
        panel.value = { rows: [result.prompt], href: '/practice/ai/bank?skill=' + skill };
        return;
      }
    }
    panel.value = projectLearning(
      request,
      study,
      extSnapshot,
      attachment.value,
      localeStore.value.startsWith('zh'),
    );
  }
  function applyApproved(action: string, text: string) {
    const applied = applyStudyDraft(study, extSnapshot, action, text, t.value.teacher);
    if (applied) data.save();
    if (action === 'study.batch') return applied ? t.value.batchSaved : t.value.batchFailed;
    if (!applied) return t.value.changeFailed;
    panel.value = {
      rows: [t.value.changeSaved],
      href: destinations.get(action),
    };
    return undefined;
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
