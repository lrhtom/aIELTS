import { RecordingPreview } from '../../examiner/recordings';
import * as View from '../../react/view';
import { ShieldCheck, X, ArrowUpRight } from 'lucide-react';
import { navigate } from '../../router';
import { teacherText as t } from '../../i18n/teacher';

import { useSignals } from '@preact/signals-react/runtime';
import type { TutorSession } from './tutorSession';

export function TutorToolsPanel({ session }: { session: TutorSession }) {
  useSignals();
  const { draft, input, panel, pendingApproval, settleApproval } = session;

  return (
    <>
      {' '}
      {panel.value && (
        <section data-testid="learning-panel" className="example-box">
          <div className="box-head">
            <strong>{t.value.teacher}</strong>
            <button
              aria-label={t.value.cancel}
              onClick={() => {
                panel.value = null;
              }}
            >
              <X />
            </button>
          </div>
          {panel.value.progress && (
            <progress
              max={panel.value.rows.length}
              value={panel.value.rows.filter((row) => /^\s*(\[x\]|✓)/i.test(row)).length}
            />
          )}
          <div className="private-rows">
            {panel.value.rows.map((row, i) => (
              <p key={i}>{row}</p>
            ))}
          </div>
          {panel.value.audio && <RecordingPreview session={panel.value.audio} />}
          {panel.value.references?.map((ref) => (
            <a
              className="study-source"
              key={ref.url}
              target="_blank"
              rel="noreferrer noopener"
              href={ref.url}
            >
              {ref.title} ↗
            </a>
          ))}
          <div className="next-actions">
            {panel.value.choices?.map((choice, i) => (
              <button
                className="stroke"
                key={i}
                onClick={() => {
                  draft.value = choice;
                  input.value?.focus();
                }}
              >
                {choice}
              </button>
            ))}
            {panel.value.href && (
              <button
                className="stroke"
                onClick={() => {
                  if (panel.value?.href) navigate(panel.value.href);
                }}
              >
                {t.value.openPage}
                <ArrowUpRight />
              </button>
            )}
          </div>
        </section>
      )}
      {pendingApproval.value ? (
        <div role="alertdialog" aria-label={t.value.permissions} className="warning">
          <div
            style={View.style('display:flex;align-items:center;gap:6px;font-weight:600;margin-bottom:6px;')}
          >
            <ShieldCheck size={16} />
            {t.value.draftTitles[pendingApproval.value.req.action as keyof typeof t.value.draftTitles]}
          </div>
          {pendingApproval.value.req.calls && (
            <p>{t.value.paperCalls.replace('{n}', String(pendingApproval.value.req.calls))}</p>
          )}
          {pendingApproval.value.req.edits ? (
            <ol className="edit-preview">
              {pendingApproval.value.req.edits.map((edit, index) => (
                <li key={index}>
                  <strong>{t.value.draftTitles[edit.action as keyof typeof t.value.draftTitles]}</strong>
                  <p>{edit.text}</p>
                </li>
              ))}
            </ol>
          ) : (
            <p style={{ whiteSpace: 'pre-wrap', marginBottom: 10 }}>{pendingApproval.value.req.summary}</p>
          )}
          <div className="next-actions" style={View.style('margin-top:0;')}>
            <button onClick={() => settleApproval(true)} className="solid">
              {t.value.approvedLabel}
            </button>
            <button onClick={() => settleApproval(false)} className="stroke">
              {t.value.cancel}
            </button>
          </div>
        </div>
      ) : null}
    </>
  );
}
