import * as View from '../../../react/view';
import './WritingVisual.css';
import type { WritingTaskDraft } from '../../../site/types';
import { writingText as w } from '../../../i18n/writing';
import { mapPanels } from '../../../site/writingWorkflow';
import { Maximize2, X } from 'lucide-react';
import ChartSvg from '../../../components/site/ChartSvg';
export type WritingFigure = Pick<WritingTaskDraft,
  'subType' | 'table' | 'chartLabels' | 'chartSeries' | 'mapSvgNote' | 'flowchartSteps' | 'source'
>;
type ViewProps = { draft: WritingFigure };
const WritingVisual = View.component<ViewProps>(function WritingVisual(__input) {
  const draft = View.prop(__input, 'draft');
  const panels = View.computed(() => mapPanels(draft.value.mapSvgNote ?? ''));
  const preview = View.state<HTMLDialogElement>();
  const zoomed = View.state(false);
  const visible = View.computed(
    () =>
      draft.value.subType === 'map' ||
      draft.value.chartSeries?.length ||
      draft.value.flowchartSteps?.length ||
      draft.value.table?.length,
  );
  return () =>
    (() => {
      const table = (rows: string[][]) => (
        <div className={View.classes('site-table-wrap', 'view-writingvisual')}>
          <table className={View.classes('site-table', 'view-writingvisual')}>
            <tbody className="view-writingvisual">
              {View.items(rows).map((row, i) => (
                <View.Fragment key={View.keyFor(i)}>
                  {
                    <tr className="view-writingvisual">
                      {View.items(row).map((cell, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {
                            <>
                              {i === 0 ? (
                                <th className="view-writingvisual">{cell}</th>
                              ) : (
                                <td className="view-writingvisual">{cell}</td>
                              )}
                            </>
                          }
                        </View.Fragment>
                      ))}
                    </tr>
                  }
                </View.Fragment>
              ))}
            </tbody>
          </table>
        </div>
      );
      const visual = () => (
        <>
          {draft.value.subType === 'map' ? (
            <>
              {panels.value.length ? (
                <div className={View.classes('maps', 'view-writingvisual')}>
                  {View.items(panels.value).map((panel, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <div className={View.classes('plan', 'view-writingvisual')}>
                          <strong className="view-writingvisual">{panel.year}</strong>
                          <span className={View.classes('north', 'view-writingvisual')}>{'N ↑'}</span>
                          {View.items(panel.locations).map((label, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <div
                                  className={View.classes(
                                    'lot',
                                    /park|garden|forest|farm|grass|wood/i.test(label) && 'park',
                                    /river|creek|pond|lake|sea|pool/i.test(label) && 'water',
                                    /road|street|lane|highway|path/i.test(label) && 'road',
                                    'view-writingvisual',
                                  )}
                                >
                                  {label}
                                </div>
                              }
                            </View.Fragment>
                          ))}
                        </div>
                      }
                    </View.Fragment>
                  ))}
                </div>
              ) : (
                <>
                  {draft.value.source === 'local' ? <ChartSvg type="map" labels={[]} series={[]} /> : null}
                  {draft.value.mapSvgNote ? <p className="view-writingvisual">{draft.value.mapSvgNote}</p> : null}
                </>
              )}
            </>
          ) : (
            <>
              {draft.value.chartLabels?.length && draft.value.chartSeries?.length ? (
                <>
                  {draft.value.subType === 'pie' ? (
                    <>
                      {View.items(draft.value.chartLabels).map((label, i) => (
                        <View.Fragment key={View.keyFor(i)}>
                          {
                            <>
                              <strong className="view-writingvisual">{label}</strong>
                              <ChartSvg
                                type="pie"
                                labels={[label]}
                                series={(draft.value.chartSeries ?? []).map((row) => ({
                                  label: row.label,
                                  values: [row.values[i] ?? 0],
                                }))}
                              />
                            </>
                          }
                        </View.Fragment>
                      ))}
                    </>
                  ) : (
                    <ChartSvg
                      type={draft.value.subType === 'mixed' ? 'line' : draft.value.subType}
                      labels={draft.value.chartLabels}
                      series={draft.value.chartSeries}
                    />
                  )}
                  <details className="view-writingvisual">
                    <summary className="view-writingvisual">{w.value.visual}</summary>
                    {table([
                      ['', ...draft.value.chartLabels],
                      ...draft.value.chartSeries.map((row) => [row.label, ...row.values.map(String)]),
                    ])}
                  </details>
                </>
              ) : null}
            </>
          )}
          {draft.value.flowchartSteps ? (
            <ol className="view-writingvisual">
              {View.items(draft.value.flowchartSteps).map((step, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {<li className="view-writingvisual">{step}</li>}
                </View.Fragment>
              ))}
            </ol>
          ) : null}
          {draft.value.table ? <>{table(draft.value.table)}</> : null}
        </>
      );
      return (
        <>
          {visible.value ? (
            <>
              <div className="view-writingvisual">
                {visual()}
                <button
                  onClick={() => {
                    zoomed.value = true;
                    preview.value?.showModal();
                  }}
                  className={View.classes('site-btn sm', 'view-writingvisual')}
                >
                  <Maximize2 size={13} />
                  {w.value.zoom}
                </button>
              </div>
              <dialog
                onClose={() => (zoomed.value = false)}
                aria-label={w.value.zoom}
                className="view-writingvisual"
                ref={View.refFor(__input, 'preview', (__node) => {
                  preview.value = __node;
                })}
              >
                <button
                  onClick={() => preview.value?.close()}
                  className={View.classes('site-btn sm', 'view-writingvisual')}
                >
                  <X size={14} />
                  {w.value.close}
                </button>
                {zoomed.value ? <>{visual()}</> : null}
              </dialog>
            </>
          ) : null}
        </>
      );
    })();
});
export default WritingVisual;
