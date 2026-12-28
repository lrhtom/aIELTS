import * as View from '../../react/view';
import './ChartSvg.css';
import type { WritingChartSeries } from '../../site/types';
type ViewProps = {
  type?: string;
  labels: string[];
  series: WritingChartSeries[];
};
const ChartSvg = View.component<ViewProps>(function ChartSvg(__input) {
  const type = View.prop(__input, 'type', () => 'line' as const);
  const labels = View.prop(__input, 'labels');
  const series = View.prop(__input, 'series');

  const palette = ['#2563d9', '#0f766e', '#d97706', '#475569'];
  const maxVal = View.computed(() => Math.max(10, ...series.value.flatMap((s) => s.values), 0));
  const width = 560;
  const height = 220;
  const padL = 42;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const plotW = width - padL - padR;
  const plotH = height - padT - padB;

  function xAt(i: number, len: number): number {
    if (len <= 1) return padL + plotW / 2;
    return padL + (i / (len - 1)) * plotW;
  }
  function yAt(v: number): number {
    return padT + plotH - (v / maxVal.value) * plotH;
  }
  const pieTotal = View.computed(() => series.value.reduce((sum, s) => sum + (s.values[0] ?? 0), 0) || 1);
  const pieSlices = View.computed(() => {
    let acc = 0;
    return series.value.map((s, idx) => {
      const val = Math.max(0, s.values[0] ?? 0);
      const start = acc / pieTotal.value;
      acc += val;
      const end = acc / pieTotal.value;
      const r = 74;
      const cx = 130;
      const cy = 108;
      const a0 = start * Math.PI * 2 - Math.PI / 2;
      const a1 = end * Math.PI * 2 - Math.PI / 2;
      const x0 = cx + r * Math.cos(a0);
      const y0 = cy + r * Math.sin(a0);
      const x1 = cx + r * Math.cos(a1);
      const y1 = cy + r * Math.sin(a1);
      const large = end - start > 0.5 ? 1 : 0;
      return {
        label: s.label,
        val,
        color: palette[idx % palette.length]!,
        d: `M ${cx} ${cy} L ${x0.toFixed(2)} ${y0.toFixed(2)} A ${r} ${r} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)} Z`,
      };
    });
  });
  return () => (
    <div className={View.classes('chart-wrap', 'view-chartsvg')}>
      {type.value === 'pie' ? (
        <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Task 1 pie chart" className="view-chartsvg">
          {View.items(pieSlices.value).map((slice, __index) => (
            <View.Fragment key={View.keyFor(__index)}>
              {<path d={slice.d} fill={slice.color} stroke="#ffffff" strokeWidth="2" className="view-chartsvg" />}
            </View.Fragment>
          ))}
          {View.items(pieSlices.value).map((slice, idx) => (
            <View.Fragment key={View.keyFor(idx)}>
              {
                <>
                  <rect
                    x="260"
                    y={42 + idx * 28}
                    width="12"
                    height="12"
                    rx="3"
                    fill={slice.color}
                    className="view-chartsvg"
                  />
                  <text x="280" y={52 + idx * 28} fontSize="13" fill="#344054" className="view-chartsvg">
                    {slice.label}
                    {': '}
                    {slice.val}
                    {'%'}
                  </text>
                </>
              }
            </View.Fragment>
          ))}
        </svg>
      ) : (
        <>
          {type.value === 'horizontal' ? (
            <svg
              viewBox={`0 0 ${width} ${height}`}
              role="img"
              aria-label="Task 1 horizontal bar chart"
              className="view-chartsvg"
            >
              {View.items(labels.value).map((label, li) => (
                <View.Fragment key={View.keyFor(li)}>
                  {(() => {
                    const rowH = plotH / Math.max(labels.value.length, 1);
                    const barH = Math.min(18, (rowH - 12) / Math.max(series.value.length, 1));
                    return (
                      <>
                        <text
                          x={padL + 22}
                          y={padT + li * rowH + rowH / 2 + 4}
                          fontSize="12"
                          textAnchor="end"
                          fill="#475467"
                          className="view-chartsvg"
                        >
                          {label}
                        </text>
                        {View.items(series.value).map((s, si) => (
                          <View.Fragment key={View.keyFor(si)}>
                            {(() => {
                              const val = s.values[li] ?? 0;
                              const barW = (val / maxVal.value) * (plotW - 36);
                              return (
                                <rect
                                  x={padL + 30}
                                  y={padT + li * rowH + 6 + si * barH}
                                  width={Math.max(4, barW)}
                                  height={Math.max(8, barH - 2)}
                                  rx="3"
                                  fill={palette[si % palette.length]}
                                  className="view-chartsvg"
                                />
                              );
                            })()}
                          </View.Fragment>
                        ))}
                      </>
                    );
                  })()}
                </View.Fragment>
              ))}
            </svg>
          ) : (
            <>
              {type.value === 'map' ? (
                <svg
                  viewBox="0 0 560 220"
                  role="img"
                  aria-label="Task 1 before and after map"
                  className="view-chartsvg"
                >
                  <rect
                    x="12"
                    y="18"
                    width="256"
                    height="184"
                    rx="10"
                    fill="#f8fafc"
                    stroke="#cbd5e1"
                    className="view-chartsvg"
                  />
                  <text
                    x="140"
                    y="38"
                    fontSize="12"
                    fontWeight="600"
                    textAnchor="middle"
                    fill="#334155"
                    className="view-chartsvg"
                  >
                    {'Before (2010)'}
                  </text>
                  <rect
                    x="34"
                    y="62"
                    width="84"
                    height="54"
                    rx="4"
                    fill="#e2e8f0"
                    stroke="#64748b"
                    className="view-chartsvg"
                  />
                  <text x="76" y="93" fontSize="11" textAnchor="middle" fill="#1e293b" className="view-chartsvg">
                    {'Car Park'}
                  </text>
                  <rect
                    x="150"
                    y="62"
                    width="90"
                    height="54"
                    rx="4"
                    fill="#dcfce7"
                    stroke="#22c55e"
                    className="view-chartsvg"
                  />
                  <text x="195" y="93" fontSize="11" textAnchor="middle" fill="#166534" className="view-chartsvg">
                    {'Farmland'}
                  </text>
                  <line x1="20" y1="154" x2="260" y2="154" stroke="#94a3b8" strokeWidth="8" className="view-chartsvg" />
                  <text x="140" y="180" fontSize="10" textAnchor="middle" fill="#475569" className="view-chartsvg">
                    {'Main Road'}
                  </text>
                  <rect
                    x="292"
                    y="18"
                    width="256"
                    height="184"
                    rx="10"
                    fill="#f8fafc"
                    stroke="#cbd5e1"
                    className="view-chartsvg"
                  />
                  <text
                    x="420"
                    y="38"
                    fontSize="12"
                    fontWeight="600"
                    textAnchor="middle"
                    fill="#334155"
                    className="view-chartsvg"
                  >
                    {'After (2025)'}
                  </text>
                  <rect
                    x="314"
                    y="62"
                    width="84"
                    height="54"
                    rx="4"
                    fill="#dbeafe"
                    stroke="#2563d9"
                    className="view-chartsvg"
                  />
                  <text x="356" y="93" fontSize="11" textAnchor="middle" fill="#1e40af" className="view-chartsvg">
                    {'Cycle Hub'}
                  </text>
                  <rect
                    x="430"
                    y="62"
                    width="90"
                    height="54"
                    rx="4"
                    fill="#e0f2fe"
                    stroke="#0284c7"
                    className="view-chartsvg"
                  />
                  <text x="475" y="93" fontSize="11" textAnchor="middle" fill="#075985" className="view-chartsvg">
                    {'Library'}
                  </text>
                  <line
                    x1="300"
                    y1="154"
                    x2="540"
                    y2="154"
                    stroke="#64748b"
                    strokeWidth="8"
                    className="view-chartsvg"
                  />
                  <text x="420" y="180" fontSize="10" textAnchor="middle" fill="#475569" className="view-chartsvg">
                    {'Bus & Bike Lane'}
                  </text>
                </svg>
              ) : (
                <>
                  {type.value === 'bar' ? (
                    <svg
                      viewBox={`0 0 ${width} ${height}`}
                      role="img"
                      aria-label="Task 1 bar chart"
                      className="view-chartsvg"
                    >
                      {View.items([0, 0.25, 0.5, 0.75, 1]).map((tick, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {(() => {
                            const y = padT + plotH * (1 - tick);
                            return (
                              <>
                                <line
                                  x1={padL}
                                  x2={width - padR}
                                  y1={y}
                                  y2={y}
                                  stroke="#eaecf0"
                                  className="view-chartsvg"
                                />
                                <text
                                  x={padL - 8}
                                  y={y + 4}
                                  fontSize="11"
                                  textAnchor="end"
                                  fill="#667085"
                                  className="view-chartsvg"
                                >
                                  {Math.round(maxVal.value * tick)}
                                </text>
                              </>
                            );
                          })()}
                        </View.Fragment>
                      ))}
                      {View.items(labels.value).map((label, li) => (
                        <View.Fragment key={View.keyFor(li)}>
                          {(() => {
                            const groupW = plotW / Math.max(labels.value.length, 1);
                            const barW = Math.min(28, (groupW - 18) / Math.max(series.value.length, 1));
                            return (
                              <>
                                {View.items(series.value).map((s, si) => (
                                  <View.Fragment key={View.keyFor(si)}>
                                    {(() => {
                                      const val = s.values[li] ?? 0;
                                      const x = padL + li * groupW + 9 + si * barW;
                                      const y = yAt(val);
                                      return (
                                        <rect
                                          x={x}
                                          y={y}
                                          width={Math.max(8, barW - 3)}
                                          height={padT + plotH - y}
                                          rx="3"
                                          fill={palette[si % palette.length]}
                                          className="view-chartsvg"
                                        />
                                      );
                                    })()}
                                  </View.Fragment>
                                ))}
                                <text
                                  x={padL + li * groupW + groupW / 2}
                                  y={height - 10}
                                  fontSize="12"
                                  textAnchor="middle"
                                  fill="#475467"
                                  className="view-chartsvg"
                                >
                                  {label}
                                </text>
                              </>
                            );
                          })()}
                        </View.Fragment>
                      ))}
                    </svg>
                  ) : (
                    <svg
                      viewBox={`0 0 ${width} ${height}`}
                      role="img"
                      aria-label="Task 1 trend chart"
                      className="view-chartsvg"
                    >
                      {View.items([0, 0.25, 0.5, 0.75, 1]).map((tick, __index) => (
                        <View.Fragment key={View.keyFor(__index)}>
                          {(() => {
                            const y = padT + plotH * (1 - tick);
                            return (
                              <>
                                <line
                                  x1={padL}
                                  x2={width - padR}
                                  y1={y}
                                  y2={y}
                                  stroke="#eaecf0"
                                  className="view-chartsvg"
                                />
                                <text
                                  x={padL - 8}
                                  y={y + 4}
                                  fontSize="11"
                                  textAnchor="end"
                                  fill="#667085"
                                  className="view-chartsvg"
                                >
                                  {Math.round(maxVal.value * tick)}
                                </text>
                              </>
                            );
                          })()}
                        </View.Fragment>
                      ))}
                      {View.items(labels.value).map((label, li) => (
                        <View.Fragment key={View.keyFor(li)}>
                          {
                            <text
                              x={xAt(li, labels.value.length)}
                              y={height - 10}
                              fontSize="12"
                              textAnchor="middle"
                              fill="#475467"
                              className="view-chartsvg"
                            >
                              {label}
                            </text>
                          }
                        </View.Fragment>
                      ))}
                      {View.items(series.value).map((s, si) => (
                        <View.Fragment key={View.keyFor(si)}>
                          {(() => {
                            const pts = s.values
                              .map((v, i) => `${xAt(i, s.values.length).toFixed(1)},${yAt(v).toFixed(1)}`)
                              .join(' ');
                            return (
                              <>
                                <polyline
                                  fill="none"
                                  stroke={palette[si % palette.length]}
                                  strokeWidth="2.4"
                                  points={pts}
                                  className="view-chartsvg"
                                />
                                {View.items(s.values).map((v, i) => (
                                  <View.Fragment key={View.keyFor(i)}>
                                    {
                                      <circle
                                        cx={xAt(i, s.values.length)}
                                        cy={yAt(v)}
                                        r="3.5"
                                        fill={palette[si % palette.length]}
                                        className="view-chartsvg"
                                      />
                                    }
                                  </View.Fragment>
                                ))}
                              </>
                            );
                          })()}
                        </View.Fragment>
                      ))}
                    </svg>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      <div className={View.classes('legend', 'view-chartsvg')}>
        {View.items(series.value).map((s, si) => (
          <View.Fragment key={View.keyFor(si)}>
            {
              <span className="view-chartsvg">
                <i className="view-chartsvg" style={{ ...View.style(`background:${palette[si % palette.length]}`) }} />
                {s.label}
              </span>
            }
          </View.Fragment>
        ))}
      </div>
    </div>
  );
});
export default ChartSvg;
