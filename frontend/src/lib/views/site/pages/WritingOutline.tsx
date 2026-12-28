import * as View from '../../../react/view';
import './WritingOutline.css';
import { Download, Maximize2, Minus, Plus } from 'lucide-react';
import { writingText as w } from '../../../i18n/writing';
import { adjustOutline, fitOutline, gesture, layoutOutline, type Point } from '../../../site/writingOutline';
type ViewProps = { title: string; lines: string[] };
const WritingOutline = View.component<ViewProps>(function WritingOutline(__input) {
  const title = View.prop(__input, 'title');
  const lines = View.prop(__input, 'lines');
  const failed = View.state(false);
  const saving = View.state(false);
  const dragging = View.state(false);
  const width = View.state(0);
  const height = View.state(0);
  let graphic: SVGSVGElement;
  let canvas: HTMLButtonElement;
  let origin: Point | null = null;
  const area = View.computed(() => ({ width: width.value, height: height.value }));
  const graph = View.computed(() => layoutOutline(title.value, lines.value, width.value < 610));
  const view = View.editable(() => fitOutline(area.value, graph.value, false));
  const center = View.computed(() => ({ x: width.value / 2, y: height.value / 2 }));
  const pointers = new Map<number, Point>();

  function position(event: React.PointerEvent) {
    const bounds = canvas.getBoundingClientRect();
    return { x: event.clientX - bounds.left, y: event.clientY - bounds.top };
  }

  function start(event: React.PointerEvent) {
    if (event.button !== 0 || pointers.size >= 2) return;
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, position(event));
    origin = pointers.size === 1 ? position(event) : null;
    dragging.value = true;
  }

  function move(event: React.PointerEvent) {
    if (!pointers.has(event.pointerId)) return;
    const before = gesture([...pointers.values()]);
    const point = position(event);
    if (origin && Math.hypot(point.x - origin.x, point.y - origin.y) > 3) origin = null;
    pointers.set(event.pointerId, point);
    const after = gesture([...pointers.values()]);
    const factor = before.distance > 0 ? after.distance / before.distance : 1;
    view.value = adjustOutline(view.value, before.center, after.center, factor, area.value, graph.value);
  }

  function end(event: React.PointerEvent) {
    pointers.delete(event.pointerId);
    dragging.value = pointers.size > 0;
  }

  function zoom(factor: number) {
    view.value = adjustOutline(view.value, center.value, center.value, factor, area.value, graph.value);
  }

  function key(event: React.KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const offset: Record<string, Point> = {
      ArrowUp: { x: 0, y: 48 },
      ArrowDown: { x: 0, y: -48 },
      ArrowLeft: { x: 48, y: 0 },
      ArrowRight: { x: -48, y: 0 },
    };
    const direction = offset[event.key];
    if (direction) view.value = adjustOutline(view.value, { x: 0, y: 0 }, direction, 1, area.value, graph.value);
    else if (event.key === '+' || event.key === '=') zoom(1.25);
    else if (event.key === '-') zoom(0.8);
    else if (event.key === 'Home') view.value = fitOutline(area.value, graph.value, true);
    else return;
    event.preventDefault();
  }

  async function download() {
    if (saving.value) return;
    failed.value = false;
    saving.value = true;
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
      failed.value = true;
    } finally {
      if (source) URL.revokeObjectURL(source);
      saving.value = false;
    }
  }
  return () => (
    <>
      <div className={View.classes('site-row tools', 'view-writingoutline')}>
        <button
          aria-label={w.value.zoomOut}
          onClick={() => zoom(0.8)}
          className={View.classes('site-btn sm', 'view-writingoutline')}
        >
          <Minus size={14} />
        </button>
        <span className="view-writingoutline">
          {Math.round(view.value.scale * 100)}
          {'%'}
        </span>
        <button
          aria-label={w.value.zoomIn}
          disabled={view.value.scale >= 3}
          onClick={() => zoom(1.25)}
          className={View.classes('site-btn sm', 'view-writingoutline')}
        >
          <Plus size={14} />
        </button>
        <button
          onClick={() => (view.value = fitOutline(area.value, graph.value, true))}
          className={View.classes('site-btn sm', 'view-writingoutline')}
        >
          <Maximize2 size={14} />
          {w.value.fit}
        </button>
        <button
          disabled={saving.value}
          onClick={download}
          className={View.classes('site-btn sm', 'view-writingoutline')}
        >
          <Download size={13} />
          {w.value.saveDiagram}
        </button>
      </div>
      {failed.value ? (
        <p role="alert" className={View.classes('site-alert error', 'view-writingoutline')}>
          {w.value.diagramError}
        </p>
      ) : null}
      <p className={View.classes('site-note', 'view-writingoutline')}>{w.value.panHint}</p>
      <button
        type="button"
        aria-label={w.value.logic + ' · ' + w.value.fit}
        onClick={(event) => {
          if (!event.detail || origin) view.value = fitOutline(area.value, graph.value, true);
        }}
        onPointerDown={start}
        onPointerMove={move}
        onPointerUp={end}
        onPointerCancel={end}
        onLostPointerCapture={end}
        onKeyDown={key}
        className={View.classes('viewport', dragging.value && 'dragging', 'view-writingoutline')}
        ref={View.measure(__input, 4829, (__node) => {
          View.refFor(__input, 'canvas', (__node) => {
            canvas = __node;
          })(__node);
          width.value = __node.clientWidth;
          height.value = __node.clientHeight;
        })}
      >
        <span
          className={View.classes('plane', 'view-writingoutline')}
          style={{
            transform: 'translate(' + view.value.x + 'px,' + view.value.y + 'px) scale(' + view.value.scale + ')',
          }}
        >
          <svg
            xmlns="http://www.w3.org/2000/svg"
            width={graph.value.width}
            height={graph.value.height}
            viewBox={'0 0 ' + graph.value.width + ' ' + graph.value.height}
            role="img"
            aria-label={w.value.logic}
            fontFamily="system-ui, sans-serif"
            fontSize="15"
            className="view-writingoutline"
            ref={View.refFor(__input, 'graphic', (__node) => {
              graphic = __node;
            })}
          >
            {View.items(graph.value.paths).map((path, __index) => (
              <View.Fragment key={View.keyFor(__index)}>
                {<path d={path} stroke="#a8bcde" strokeWidth="2" fill="none" className="view-writingoutline" />}
              </View.Fragment>
            ))}
            {View.items([graph.value.root, ...graph.value.items]).map((node, index) => (
              <View.Fragment key={View.keyFor(index)}>
                {
                  <g transform={'translate(' + node.x + ',' + node.y + ')'} className="view-writingoutline">
                    <rect
                      x="1"
                      y="1"
                      width={node.width - 2}
                      height={node.height - 2}
                      rx="12"
                      fill={index ? '#fff' : '#1e4781'}
                      stroke={index ? '#cad7ea' : '#1e4781'}
                      className="view-writingoutline"
                    />
                    {index ? (
                      <>
                        <circle cx="24" cy="28" r="13" fill="#ecf3ff" className="view-writingoutline" />
                        <text
                          x="24"
                          y="33"
                          fontWeight="600"
                          fontSize="13"
                          textAnchor="middle"
                          fill="#205cbf"
                          className="view-writingoutline"
                        >
                          {index}
                        </text>
                      </>
                    ) : null}
                    {View.items(node.rows).map((row, i) => (
                      <View.Fragment key={View.keyFor(i)}>
                        {
                          <text
                            x={index ? 46 : 18}
                            y={33 + i * 24}
                            fill={index ? '#182f51' : '#fff'}
                            className="view-writingoutline"
                          >
                            {row}
                          </text>
                        }
                      </View.Fragment>
                    ))}
                  </g>
                }
              </View.Fragment>
            ))}
          </svg>
        </span>
      </button>
      <ol className="view-writingoutline">
        {View.items(lines.value).map((line, __index) => (
          <View.Fragment key={View.keyFor(__index)}>{<li className="view-writingoutline">{line}</li>}</View.Fragment>
        ))}
      </ol>
    </>
  );
});
export default WritingOutline;
