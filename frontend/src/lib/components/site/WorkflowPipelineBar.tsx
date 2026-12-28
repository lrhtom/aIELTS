import * as View from '../../react/view';
import './WorkflowPipelineBar.css';
import { CheckCircle2, Circle, LoaderCircle, MinusCircle, XCircle } from 'lucide-react';
import { siteText as s } from '../../i18n/site';
import type { WorkflowRunMeta, WorkflowStageId } from '../../site/types';
type ViewProps = { meta: WorkflowRunMeta | null };
const WorkflowPipelineBar = View.component<ViewProps>(function WorkflowPipelineBar(__input) {
  const meta = View.prop(__input, 'meta');

  function stageLabel(id: WorkflowStageId): string {
    switch (id) {
      case 'validate':
        return s.value.wfValidate;
      case 'prepare':
        return s.value.wfPrepare;
      case 'invoke':
        return s.value.wfInvoke;
      case 'parse':
        return s.value.wfParse;
      case 'schema':
        return s.value.wfSchema;
      case 'retry':
        return s.value.wfRetry;
      case 'process':
        return s.value.wfProcess;
      case 'persist':
        return s.value.wfPersist;
    }
  }
  return () => (
    <>
      {meta.value ? (
        <div role="status" aria-label={s.value.wfTitle} className={View.classes('wf-bar', 'view-workflowpipelinebar')}>
          <div className={View.classes('wf-head', 'view-workflowpipelinebar')}>
            <strong className="view-workflowpipelinebar">{s.value.wfTitle}</strong>
            <small className="view-workflowpipelinebar">
              {meta.value.endpoint}
              {' · #'}
              {meta.value.attempts}
            </small>
            {meta.value.error ? (
              <span className={View.classes('wf-err', 'view-workflowpipelinebar')}>{meta.value.error}</span>
            ) : null}
          </div>
          <ol className={View.classes('wf-steps', 'view-workflowpipelinebar')}>
            {View.items(meta.value.stages).map((stage, __index) => (
              <View.Fragment key={View.keyFor(stage.id)}>
                {
                  <li className={View.classes(`wf-${stage.status}`, 'view-workflowpipelinebar')}>
                    {stage.status === 'done' ? (
                      <CheckCircle2 size={14} />
                    ) : (
                      <>
                        {stage.status === 'running' ? (
                          <LoaderCircle size={14} className="animate-spin" />
                        ) : (
                          <>
                            {stage.status === 'error' ? (
                              <XCircle size={14} />
                            ) : (
                              <>{stage.status === 'skipped' ? <MinusCircle size={14} /> : <Circle size={14} />}</>
                            )}
                          </>
                        )}
                      </>
                    )}
                    <span className="view-workflowpipelinebar">{stageLabel(stage.id)}</span>
                  </li>
                }
              </View.Fragment>
            ))}
          </ol>
        </div>
      ) : null}
    </>
  );
});
export default WorkflowPipelineBar;
