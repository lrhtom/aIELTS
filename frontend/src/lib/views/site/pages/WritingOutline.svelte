<script lang="ts">
  import { Download, Maximize2, Minus, Plus } from '@lucide/svelte';
  import { writingText as w } from '../../../i18n/writing';
  import { adjustOutline, fitOutline, gesture, layoutOutline, type Point } from '../../../site/writingOutline';

  let { title, lines }: { title: string; lines: string[] } = $props();
  let failed = $state(false);
  let saving = $state(false);
  let dragging = $state(false);
  let width = $state(0);
  let height = $state(0);
  let graphic: SVGSVGElement;
  let canvas: HTMLButtonElement;
  let origin: Point | null = null;
  const area = $derived({ width, height });
  const graph = $derived(layoutOutline(title, lines, width < 610));
  let view = $derived(fitOutline(area, graph, false));
  const center = $derived({ x: width / 2, y: height / 2 });
  const pointers = new Map<number, Point>();

  function position(event: PointerEvent) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function start(event: PointerEvent) {
    if (event.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, position(event));
    origin = pointers.size === 1 ? position(event) : null;
    dragging = true;
  }

  function move(event: PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    const before = gesture([...pointers.values()]);
    const point = position(event);
    if (origin && Math.hypot(point.x - origin.x, point.y - origin.y) > 3) origin = null;
    pointers.set(event.pointerId, point);
    const after = gesture([...pointers.values()]);
    const factor = before.distance > 0 ? after.distance / before.distance : 1;
    view = adjustOutline(view, before.center, after.center, factor, area, graph);
  }

  function end(event: PointerEvent) {
    pointers.delete(event.pointerId);
    dragging = pointers.size > 0;
  }

  function zoom(factor: number) {
    view = adjustOutline(view, center, center, factor, area, graph);
  }

  function key(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const offset: Record<string, Point> = {
      ArrowUp: { x: 0, y: 48 }, ArrowDown: { x: 0, y: -48 },
      ArrowLeft: { x: 48, y: 0 }, ArrowRight: { x: -48, y: 0 },
    };
    const direction = offset[event.key];
    if (direction) view = adjustOutline(view, { x: 0, y: 0 }, direction, 1, area, graph);
    else if (event.key === '+' || event.key === '=') zoom(1.25);
    else if (event.key === '-') zoom(0.8);
    else if (event.key === 'Home') view = fitOutline(area, graph, true);
    else return;
    event.preventDefault();
  }

  async function download() {
    if (saving) return;
    failed = false;
    saving = true;
    let source = '';
    try {
      // The viewport transform lives outside the SVG so export always includes every node.
      const xml = new XMLSerializer().serializeToString(graphic);
      source = URL.createObjectURL(new Blob([xml], { type: 'image/svg+xml;charset=utf-8' }));
      const image = new Image();
      image.src = source;
      await image.decode();
      const output = document.createElement('canvas');
      const context = output.getContext('2d');
      if (!context) throw new Error();
      const scale = Math.min(2, 15000 / image.naturalHeight);
      output.width = Math.ceil(image.naturalWidth * scale) + 64;
      output.height = Math.ceil(image.naturalHeight * scale) + 64;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, output.width, output.height);
      context.drawImage(image, 32, 32, output.width - 64, output.height - 64);
      const file = await new Promise<Blob | null>((resolve) => output.toBlob(resolve));
      if (!file) throw new Error();
      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = 'aIELTS-writing.png';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    } catch {
      failed = true;
    } finally {
      if (source) URL.revokeObjectURL(source);
      saving = false;
    }
  }
</script>

<div class="site-row tools">
  <button class="site-btn sm" aria-label={$w.zoomOut} onclick={() => zoom(0.8)}><Minus size={14} /></button>
  <span>{Math.round(view.scale * 100)}%</span>
  <button class="site-btn sm" aria-label={$w.zoomIn} disabled={view.scale >= 3} onclick={() => zoom(1.25)}><Plus size={14} /></button>
  <button class="site-btn sm" onclick={() => view = fitOutline(area, graph, true)}><Maximize2 size={14} />{$w.fit}</button>
  <button class="site-btn sm" disabled={saving} onclick={download}><Download size={13} />{$w.saveDiagram}</button>
</div>
{#if failed}<p role="alert" class="site-alert error">{$w.diagramError}</p>{/if}
<p class="site-note">{$w.panHint}</p>
<button class="viewport" class:dragging type="button" aria-label={$w.logic + ' · ' + $w.fit}
  bind:this={canvas} bind:clientWidth={width} bind:clientHeight={height}
  onclick={(event) => { if (!event.detail || origin) view = fitOutline(area, graph, true); }}
  onpointerdown={start} onpointermove={move} onpointerup={end} onpointercancel={end}
  onlostpointercapture={end} onkeydown={key}>
  <span class="plane" style:transform={'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')'}>
    <svg bind:this={graphic} xmlns="http://www.w3.org/2000/svg" width={graph.width} height={graph.height}
      viewBox={'0 0 ' + graph.width + ' ' + graph.height} role="img" aria-label={$w.logic}
      font-family="system-ui, sans-serif" font-size="15">
      {#each graph.paths as path}
        <path d={path} stroke="#a8bcde" stroke-width="2" fill="none" />
      {/each}
      {#each [graph.root, ...graph.items] as node, index}
        <g transform={'translate(' + node.x + ',' + node.y + ')'}>
          <rect x="1" y="1" width={node.width - 2} height={node.height - 2} rx="12"
            fill={index ? '#fff' : '#1e4781'} stroke={index ? '#cad7ea' : '#1e4781'} />
          {#if index}
            <circle cx="24" cy="28" r="13" fill="#ecf3ff" />
            <text x="24" y="33" font-weight="600" font-size="13" text-anchor="middle" fill="#205cbf">{index}</text>
          {/if}
          {#each node.rows as row, i}
            <text x={index ? 46 : 18} y={33 + i * 24} fill={index ? '#182f51' : '#fff'}>{row}</text>
          {/each}
        </g>
      {/each}
    </svg>
  </span>
</button>
<ol>{#each lines as line}<li>{line}</li>{/each}</ol>

<style>
  .tools { flex-wrap:wrap; }
  .tools span { min-width:4ch; text-align:center; font-size:13px; font-variant-numeric:tabular-nums; }
  .site-note { margin:8px 0; }
  .viewport {
    display:block; padding:0; text-align:left;
    position:relative; overflow:hidden; width:100%; height:clamp(275px, 52dvh, 620px);
    touch-action:none; user-select:none; cursor:grab; border:1px solid #dae3ef; border-radius:14px;
    background:radial-gradient(circle at 1px 1px,#dbe6f6 1px,transparent 1px) 0 0 / 18px 18px,#fafcff;
  }
  .viewport:focus-visible { outline:2px solid #2563d9; outline-offset:3px; }
  .dragging { cursor:grabbing; }
  .plane { position:absolute; top:0; left:0; display:block; width:max-content; transform-origin:top left; pointer-events:none; }
  svg { display:block; max-width:none; }
  ol { display:none; }
  @media print {
    .tools, .site-note, .viewport { display:none; }
    ol { display:block; padding-left:24px; list-style:decimal; }
    li { break-inside:avoid; }
  }
</style>
