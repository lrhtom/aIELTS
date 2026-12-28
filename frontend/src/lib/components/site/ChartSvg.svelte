<script lang="ts">
  import type { WritingChartSeries } from '../../site/types';

  let {
    type = 'line',
    labels,
    series,
  }: {
    type?: string;
    labels: string[];
    series: WritingChartSeries[];
  } = $props();

  const palette = ['#2563d9', '#0f766e', '#d97706', '#475569'];
  const maxVal = $derived(
    Math.max(10, ...series.flatMap((s) => s.values), 0),
  );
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
    return padT + plotH - (v / maxVal) * plotH;
  }
  const pieTotal = $derived(
    series.reduce((sum, s) => sum + (s.values[0] ?? 0), 0) || 1,
  );
  const pieSlices = $derived.by(() => {
    let acc = 0;
    return series.map((s, idx) => {
      const val = Math.max(0, s.values[0] ?? 0);
      const start = acc / pieTotal;
      acc += val;
      const end = acc / pieTotal;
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
</script>

<div class="chart-wrap">
  {#if type === 'pie'}
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Task 1 pie chart">
      {#each pieSlices as slice}
        <path d={slice.d} fill={slice.color} stroke="#ffffff" stroke-width="2" />
      {/each}
      {#each pieSlices as slice, idx}
        <rect x="260" y={42 + idx * 28} width="12" height="12" rx="3" fill={slice.color} />
        <text x="280" y={52 + idx * 28} font-size="13" fill="#344054">{slice.label}: {slice.val}%</text>
      {/each}
    </svg>
  {:else if type === 'horizontal'}
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Task 1 horizontal bar chart">
      {#each labels as label, li}
        {@const rowH = plotH / Math.max(labels.length, 1)}
        {@const barH = Math.min(18, (rowH - 12) / Math.max(series.length, 1))}
        <text x={padL + 22} y={padT + li * rowH + rowH / 2 + 4} font-size="12" text-anchor="end" fill="#475467">{label}</text>
        {#each series as s, si}
          {@const val = s.values[li] ?? 0}
          {@const barW = (val / maxVal) * (plotW - 36)}
          <rect x={padL + 30} y={padT + li * rowH + 6 + si * barH} width={Math.max(4, barW)} height={Math.max(8, barH - 2)} rx="3" fill={palette[si % palette.length]} />
        {/each}
      {/each}
    </svg>
  {:else if type === 'map'}
    <svg viewBox="0 0 560 220" role="img" aria-label="Task 1 before and after map">
      <rect x="12" y="18" width="256" height="184" rx="10" fill="#f8fafc" stroke="#cbd5e1" />
      <text x="140" y="38" font-size="12" font-weight="600" text-anchor="middle" fill="#334155">Before (2010)</text>
      <rect x="34" y="62" width="84" height="54" rx="4" fill="#e2e8f0" stroke="#64748b" />
      <text x="76" y="93" font-size="11" text-anchor="middle" fill="#1e293b">Car Park</text>
      <rect x="150" y="62" width="90" height="54" rx="4" fill="#dcfce7" stroke="#22c55e" />
      <text x="195" y="93" font-size="11" text-anchor="middle" fill="#166534">Farmland</text>
      <line x1="20" y1="154" x2="260" y2="154" stroke="#94a3b8" stroke-width="8" />
      <text x="140" y="180" font-size="10" text-anchor="middle" fill="#475569">Main Road</text>

      <rect x="292" y="18" width="256" height="184" rx="10" fill="#f8fafc" stroke="#cbd5e1" />
      <text x="420" y="38" font-size="12" font-weight="600" text-anchor="middle" fill="#334155">After (2025)</text>
      <rect x="314" y="62" width="84" height="54" rx="4" fill="#dbeafe" stroke="#2563d9" />
      <text x="356" y="93" font-size="11" text-anchor="middle" fill="#1e40af">Cycle Hub</text>
      <rect x="430" y="62" width="90" height="54" rx="4" fill="#e0f2fe" stroke="#0284c7" />
      <text x="475" y="93" font-size="11" text-anchor="middle" fill="#075985">Library</text>
      <line x1="300" y1="154" x2="540" y2="154" stroke="#64748b" stroke-width="8" />
      <text x="420" y="180" font-size="10" text-anchor="middle" fill="#475569">Bus &amp; Bike Lane</text>
    </svg>
  {:else if type === 'bar'}
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Task 1 bar chart">
      {#each [0, 0.25, 0.5, 0.75, 1] as tick}
        {@const y = padT + plotH * (1 - tick)}
        <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#eaecf0" />
        <text x={padL - 8} y={y + 4} font-size="11" text-anchor="end" fill="#667085">{Math.round(maxVal * tick)}</text>
      {/each}
      {#each labels as label, li}
        {@const groupW = plotW / Math.max(labels.length, 1)}
        {@const barW = Math.min(28, (groupW - 18) / Math.max(series.length, 1))}
        {#each series as s, si}
          {@const val = s.values[li] ?? 0}
          {@const x = padL + li * groupW + 9 + si * barW}
          {@const y = yAt(val)}
          <rect {x} {y} width={Math.max(8, barW - 3)} height={padT + plotH - y} rx="3" fill={palette[si % palette.length]} />
        {/each}
        <text x={padL + li * groupW + groupW / 2} y={height - 10} font-size="12" text-anchor="middle" fill="#475467">{label}</text>
      {/each}
    </svg>
  {:else}
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Task 1 trend chart">
      {#each [0, 0.25, 0.5, 0.75, 1] as tick}
        {@const y = padT + plotH * (1 - tick)}
        <line x1={padL} x2={width - padR} y1={y} y2={y} stroke="#eaecf0" />
        <text x={padL - 8} y={y + 4} font-size="11" text-anchor="end" fill="#667085">{Math.round(maxVal * tick)}</text>
      {/each}
      {#each labels as label, li}
        <text x={xAt(li, labels.length)} y={height - 10} font-size="12" text-anchor="middle" fill="#475467">{label}</text>
      {/each}
      {#each series as s, si}
        {@const pts = s.values.map((v, i) => `${xAt(i, s.values.length).toFixed(1)},${yAt(v).toFixed(1)}`).join(' ')}
        <polyline fill="none" stroke={palette[si % palette.length]} stroke-width="2.4" points={pts} />
        {#each s.values as v, i}
          <circle cx={xAt(i, s.values.length)} cy={yAt(v)} r="3.5" fill={palette[si % palette.length]} />
        {/each}
      {/each}
    </svg>
  {/if}
  <div class="legend">
    {#each series as s, si}
      <span><i style={`background:${palette[si % palette.length]}`}></i>{s.label}</span>
    {/each}
  </div>
</div>

<style>
  .chart-wrap { border: 1px solid #e7e8eb; border-radius: 10px; background: #fff; padding: 12px; margin: 12px 0; }
  svg { width: 100%; height: auto; display: block; }
  .legend { display: flex; flex-wrap: wrap; gap: 14px; font-size: 12px; color: #475467; padding-top: 8px; }
  .legend span { display: inline-flex; align-items: center; gap: 6px; }
  .legend i { width: 10px; height: 10px; border-radius: 2px; display: inline-block; }
</style>
