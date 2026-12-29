import { useSignals } from '@preact/signals-react/runtime';
import { Check, ChevronRight, CircleAlert, RotateCw, ShieldCheck, X } from 'lucide-react';
import { progressText as t } from '../../i18n/tutorProgress';
import { retryLimit, visibleSteps, type Step } from '../../site/tutorProgress';
import './TutorProgress.css';

function StepIcon({ step }: { step: Step }) {
  if (step.status === 'running')
    return step.phase === 'confirming' ? <ShieldCheck size={15} /> : <span className="activity-ring" />;
  if (step.status === 'retried') return <RotateCw size={14} />;
  if (step.status === 'failed') return <CircleAlert size={15} />;
  if (step.status === 'cancelled') return <X size={15} />;
  return <Check size={15} />;
}

export function TutorProgress({ steps }: { steps?: Step[] }) {
  useSignals();
  const rows = visibleSteps(steps);
  const last = rows.at(-1);
  if (!last) return null;
  const text = t.value;
  const active = last.status === 'running';
  const trouble = rows.find((row) => row.status === 'failed' || row.status === 'cancelled');
  const label = (step: Step) =>
    text.activity[step.phase] +
    (step.retry ? ' ' + step.retry + '/' + retryLimit : '') +
    (step.subject ? ' · ' + text.subjects[step.subject] : '');
  return (
    <details className="tutor-progress">
      <summary>
        <span
          className={active ? 'tutor-activity' : 'step-total'}
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <StepIcon step={active ? last : (trouble ?? last)} />
          {active ? label(last) : text.steps + (trouble ? ' · ' + text[trouble.status] : '')}
          <span className="step-count">{rows.length}</span>
        </span>
        <ChevronRight className="step-chevron" size={15} aria-hidden="true" />
      </summary>
      <ol>
        {rows.map((step, index) => (
          <li
            key={index}
            data-status={step.status}
            aria-current={step.status === 'running' ? 'step' : undefined}
          >
            <StepIcon step={step} />
            <span>{label(step)}</span>
            <small>{text[step.status]}</small>
          </li>
        ))}
      </ol>
    </details>
  );
}
