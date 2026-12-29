import { Flag } from 'lucide-react';
import type { MockPractice } from '../../views/site/pages/mockPractice';
import { teacherText as t } from '../../i18n/teacher';
import { examText as m } from '../../i18n/SpeakingMock';
import MockCountdown from '../../views/site/pages/MockCountdown';
import { createPortal } from 'react-dom';
import * as View from '../../react/view';
import './PracticeBottomBar.css';
import { onMount } from '../../react/view';
import { examText as e } from '../../i18n/exam';
import { elapsedTime } from '../../site/examReview';

export interface BottomPartItem {
  label: string;
  ids: string[];
  numbers: number[];
  timing: { elapsedSeconds?: number; submitted?: boolean };
  active: boolean;
}
type ViewProps = {
  parts: BottomPartItem[];
  mock?: MockPractice;
  clockTarget?: HTMLElement;
  answeredMap: Record<string, string>;
  resultMap?: Record<string, boolean>;
  onSelectPart: (index: number) => void;
  onJump: (id: string) => void;
  onSubmit?: () => void;
  onExit?: () => void;
  submitLabel?: string;
  exitLabel?: string;
};
const PracticeBottomBar = View.component<ViewProps>(function PracticeBottomBar(__input) {
  const mock = View.prop(__input, 'mock');
  const clockTarget = View.prop(__input, 'clockTarget');
  const parts = View.prop(__input, 'parts');
  const answeredMap = View.prop(__input, 'answeredMap');
  const resultMap = View.prop(__input, 'resultMap', () => undefined);
  const onSelectPart = View.prop(__input, 'onSelectPart');
  const onJump = View.prop(__input, 'onJump');
  const onSubmit = View.prop(__input, 'onSubmit', () => undefined);
  const onExit = View.prop(__input, 'onExit', () => undefined);
  const submitLabel = View.prop(__input, 'submitLabel', () => 'Submit' as const);
  const exitLabel = View.prop(__input, 'exitLabel', () => 'Exit' as const);

  const total = View.computed(() => parts.value.reduce((sum, part) => sum + (part.timing.elapsedSeconds ?? 0), 0));
  const pending = View.state(0);
  let last: BottomPartItem['timing'] | undefined;

  // Write back on navigation and periodically, not on every tick of the display.
  function flushTimer() {
    if (last && pending.value) last.elapsedSeconds = (last.elapsedSeconds ?? 0) + pending.value;
    pending.value = 0;
  }

  onMount(() => {
    if (resultMap.value || mock.value) return;
    const interval = setInterval(() => {
      const active = parts.value.find((part) => part.active)?.timing;
      if (active !== last || active?.submitted || document.hidden) flushTimer();
      last = active;
      if (active && !active.submitted && !document.hidden) pending.value++;
      if (pending.value >= 15) flushTimer();
    }, 1000);
    document.addEventListener('visibilitychange', flushTimer);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', flushTimer);
      flushTimer();
    };
  });
  function clock() {
    if (resultMap.value) return null;
    const display = mock.value
      ? <MockCountdown remaining={mock.value.remaining()} />
      : <strong aria-label={e.value.elapsed}>{elapsedTime(total.value + pending.value)}</strong>;
    if (clockTarget.value) return createPortal(display, clockTarget.value);
    return <span className="clock view-practicebottombar">{display}</span>;
  }

  View.expose({ flushTimer });
  return () => (
    <nav aria-label="Question navigator" className={View.classes('exam-bottom-bar', 'view-practicebottombar')}>
      <div className={View.classes('parts-row', 'view-practicebottombar')}>
        {View.items(parts.value).map((part, pi) => (
          <View.Fragment key={View.keyFor(pi)}>
            {(() => {
              const doneCount = part.ids.filter((qid) =>
                resultMap.value ? resultMap.value[qid] : Boolean(answeredMap.value[qid]?.trim()),
              ).length;
              return (
                <div className={View.classes('part-col', part.active && 'active', 'view-practicebottombar')}>
                  <div aria-hidden="true" className={View.classes('mini-progress', 'view-practicebottombar')}>
                    {View.items(part.ids).map((qid, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {(() => {
                          const res = resultMap.value?.[qid];
                          const filled = Boolean(answeredMap.value[qid]?.trim());
                          return (
                            <span
                              className={View.classes(
                                'seg',
                                (resultMap.value ? res === true : filled) && 'done',
                                resultMap.value && res === true && 'correct',
                                resultMap.value !== undefined && res === false && 'wrong',
                                'view-practicebottombar',
                              )}
                            />
                          );
                        })()}
                      </View.Fragment>
                    ))}
                  </div>
                  {part.active ? (
                    <div className={View.classes('pills-line', 'view-practicebottombar')}>
                      <strong className={View.classes('part-name', 'view-practicebottombar')}>
                        {part.label}
                        {' · '}
                        {doneCount}
                        {'/'}
                        {part.ids.length}
                      </strong>
                      {View.items(part.ids).map((qid, qi) => (
                        <View.Fragment key={View.keyFor(qi)}>
                          {(() => {
                            const res = resultMap.value?.[qid];
                            const filled = Boolean(answeredMap.value[qid]?.trim());
                            return (
                              <button
                                type="button"
                                onClick={() => onJump.value(qid)}
                                className={View.classes(
                                  'q-pill',
                                  (resultMap.value ? res === true : filled) && 'filled',
                                  resultMap.value && res === true && 'correct',
                                  resultMap.value !== undefined && res === false && 'wrong',
                                  'view-practicebottombar',
                                )}
                              >
                                {mock.value?.part.marked?.includes(qid) && <Flag size={11} aria-label={m.value.marked} />}
                                {part.numbers[qi] ?? qi + 1}
                              </button>
                            );
                          })()}
                        </View.Fragment>
                      ))}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        flushTimer();
                        onSelectPart.value(pi);
                      }}
                      className={View.classes('part-collapsed', 'view-practicebottombar')}
                    >
                      <strong className="view-practicebottombar">{part.label}</strong>
                      <span className="view-practicebottombar">
                        {doneCount}
                        {'/'}
                        {part.ids.length}
                      </span>
                    </button>
                  )}
                </div>
              );
            })()}
          </View.Fragment>
        ))}
      </div>
      {onSubmit.value || onExit.value ? (
        <div className={View.classes('action-row', 'view-practicebottombar')}>
          {clock()}
          {onExit.value ? (
            <button
              type="button"
              onClick={() => {
                flushTimer();
                onExit.value?.();
              }}
              className={View.classes('site-btn sm', 'view-practicebottombar')}
            >
              {mock.value ? t.value.exitPart : exitLabel.value}
            </button>
          ) : null}
          {onSubmit.value ? (
            <button
              type="button"
              onClick={() => {
                flushTimer();
                onSubmit.value?.();
              }}
              className={View.classes('site-btn primary sm', 'view-practicebottombar')}
            >
              {mock.value ? t.value.turnIn : submitLabel.value}
            </button>
          ) : null}
        </div>
      ) : null}
    </nav>
  );
});
export default PracticeBottomBar;
