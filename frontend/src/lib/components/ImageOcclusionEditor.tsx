import * as View from '../react/view';
import { onMount, untrack } from '../react/view';
import { t } from '../i18n';
import {
  assignOrdinal,
  createShape,
  documentMode,
  documentShapes,
  parseOcclusionField,
  serializeOcclusionField,
  setDocumentMode,
  setShapeGeometry,
  setShapeOccludeInactive,
  shapeGeometry,
  type OcclusionDocument,
  type OcclusionGeometry,
  type OcclusionMode,
  type OcclusionShape,
  type OcclusionShapeKind,
} from '../image-occlusion/markup';
import { geometryFromObject, type ShapeObject } from '../image-occlusion/geometry';

/**
 * The mask editor of an image-occlusion note.
 *
 * A note stores one deletion per shape, so the canvas is a view of the field value rather than a
 * separate document: every shape change is written straight back through `onchange`, and nothing is
 * normalized until the user actually changes a shape. That is what makes reopening a note and saving
 * it unchanged a no-op on the stored bytes.
 *
 * The drawing library is loaded on mount, never during SSR. A client without a canvas (the test
 * environment) still gets the model controls, because adding, grouping and deleting a shape only
 * changes the field and does not need a working paint surface.
 */

interface Props {
  /** The current value of the note type's occlusion field. */
  value: string;
  /** URL of the note's first image, drawn under the masks. */
  imageSrc?: string;
  /** Called with the complete field value whenever a shape or a group changes. */
  onchange?: (value: string) => void;
}

type FabricTagged = import('fabric').FabricObject & { occlusionShapeId?: string };
type ViewProps = Props;
const ImageOcclusionEditor = View.component<ViewProps>(function ImageOcclusionEditor(__input) {
  const value = View.prop(__input, 'value');
  const imageSrc = View.prop(__input, 'imageSrc', () => '' as const);
  const onchange = View.prop(__input, 'onchange');

  const tools: OcclusionShapeKind[] = ['rect', 'ellipse', 'polygon', 'text'];
  const SHAPE_MASK_COLOR = '#ffeba2';
  const SHAPE_STROKE = '#212121';
  const TEXT_COLOR = '#000000';
  const TEXT_FONT_SIZE = 40;
  const FALLBACK_SIZE = { width: 800, height: 600 };

  const document_ = View.state<OcclusionDocument>({ parts: [] });
  const cloze = View.state(1);
  const mode = View.state<OcclusionMode>('hideOne');
  const chosen = View.state<string[]>([]);
  const natural = View.state({ width: 0, height: 0 });
  const canvasAvailable = View.state(false);

  let lastEmitted = '';
  const canvasEl = View.state<HTMLCanvasElement | null>(null);
  const imageEl = View.state<HTMLImageElement | null>(null);
  let canvas: import('fabric').Canvas | null = null;
  let fabric: typeof import('fabric') | null = null;
  let disposed = false;

  const shapes = View.computed(() => documentShapes(document_.value));
  const canvasSize = View.computed(() =>
    natural.value.width > 0 && natural.value.height > 0
      ? { width: natural.value.width, height: natural.value.height }
      : FALLBACK_SIZE,
  );

  /** The field value, emitted once per change. */
  function emit(): void {
    const next = serializeOcclusionField(document_.value);
    lastEmitted = next;
    onchange.value?.(next);
  }

  /** Re-reads the field because the parent replaced it (a reopened note, or a note type change). */
  function reload(next: string): void {
    document_.value = parseOcclusionField(next);
    mode.value = documentMode(document_.value);
    chosen.value = [];
    lastEmitted = next;
    rebuildCanvas();
  }

  View.watch(() => {
    const next = value.value;
    if (next === lastEmitted) return;
    untrack(() => reload(next));
  });

  function shapeById(id: string): OcclusionShape | undefined {
    return shapes.value.find((shape) => shape.id === id);
  }

  /** The shapes an action applies to: the chosen ones, or the last shape when nothing is chosen. */
  function targets(): OcclusionShape[] {
    const picked = chosen.value
      .map((id) => shapeById(id))
      .filter((shape): shape is OcclusionShape => shape !== undefined);
    if (picked.length > 0) return picked;
    const last = shapes.value[shapes.value.length - 1];
    return last ? [last] : [];
  }

  /** A placement that does not stack every new shape on the same spot. */
  function defaultGeometry(kind: OcclusionShapeKind, index: number): OcclusionGeometry {
    const offset = (index % 6) * 0.03;
    switch (kind) {
      case 'rect':
        return { left: 0.1 + offset, top: 0.1 + offset, width: 0.2, height: 0.12 };
      case 'ellipse':
        return { left: 0.55 + offset, top: 0.1 + offset, rx: 0.1, ry: 0.08 };
      case 'polygon':
        return {
          left: 0.1 + offset,
          top: 0.5 + offset,
          points: [
            { x: 0.1 + offset, y: 0.5 + offset },
            { x: 0.28 + offset, y: 0.5 + offset },
            { x: 0.19 + offset, y: 0.64 + offset },
          ],
        };
      case 'text':
        return { left: 0.55 + offset, top: 0.5 + offset, text: '', scale: 1, fontSize: 0.06 };
    }
  }

  /** Adds one shape of the chosen kind and assigns it to the current cloze number. */
  function addShape(kind: OcclusionShapeKind): void {
    const shape = createShape(kind, Math.max(1, cloze.value), defaultGeometry(kind, shapes.value.length));
    if (mode.value === 'hideAll') setShapeOccludeInactive(shape, true);
    document_.value.parts.push({ type: 'shape', shape });
    chosen.value = [shape.id];
    emit();
    rebuildCanvas();
  }

  /** Puts every chosen shape (or the last one) under the same cloze number, which is how a group is made. */
  function applyCloze(): void {
    const picked = targets();
    if (picked.length === 0) return;
    for (const shape of picked) assignOrdinal(shape, Math.max(1, cloze.value));
    emit();
    rebuildCanvas();
  }

  function removeShape(id: string): void {
    document_.value.parts = document_.value.parts.filter((part) => part.type !== 'shape' || part.shape.id !== id);
    chosen.value = chosen.value.filter((current) => current !== id);
    emit();
    rebuildCanvas();
  }

  function toggleShape(id: string): void {
    chosen.value = chosen.value.includes(id) ? chosen.value.filter((current) => current !== id) : [...chosen.value, id];
    if (!canvas) return;
    const object = canvas.getObjects().find((item) => (item as FabricTagged).occlusionShapeId === id);
    if (!object) return;
    if (chosen.value.includes(id)) {
      const active = canvas.getActiveObjects();
      if (active.includes(object)) return;
      canvas.setActiveObject(object);
    } else {
      canvas.discardActiveObject();
    }
    canvas.requestRenderAll();
  }

  function changeMode(next: string): void {
    mode.value = next === 'hideAll' ? 'hideAll' : 'hideOne';
    setDocumentMode(document_.value, mode.value);
    emit();
    rebuildCanvas();
  }

  /** Adapts a fabric object to the plain shape the conversion module reads. */
  function asShapeObject(object: import('fabric').FabricObject): ShapeObject {
    const padded = object as unknown as {
      width?: number;
      height?: number;
      rx?: number;
      ry?: number;
      points?: Array<{ x: number; y: number }>;
      pathOffset?: { x: number; y: number };
      text?: string;
      fontSize?: number;
    };
    return {
      center: object.getCenterPoint(),
      width: padded.width ?? 0,
      height: padded.height ?? 0,
      scaleX: object.scaleX,
      scaleY: object.scaleY,
      angle: object.angle,
      rx: padded.rx,
      ry: padded.ry,
      points: padded.points,
      pathOffset: padded.pathOffset,
      text: padded.text,
      fontSize: padded.fontSize,
    };
  }

  /** Builds the canvas object of one stored shape, in the canvas's pixel space. */
  function objectFor(shape: OcclusionShape): import('fabric').FabricObject | null {
    if (!fabric) return null;
    const { width, height } = canvasSize.value;
    const geometry = shapeGeometry(shape);
    const fill = geometry.fill ?? SHAPE_MASK_COLOR;
    const common = {
      angle: geometry.angle ?? 0,
      fill,
      stroke: SHAPE_STROKE,
      strokeWidth: 1,
      cornerColor: SHAPE_STROKE,
      cornerStrokeColor: SHAPE_STROKE,
      transparentCorners: false,
    };
    let object: import('fabric').FabricObject;
    switch (shape.kind) {
      case 'rect': {
        const w = (geometry.width ?? 0) * width;
        const h = (geometry.height ?? 0) * height;
        object = new fabric.Rect({
          ...common,
          left: geometry.left * width + w / 2,
          top: geometry.top * height + h / 2,
          width: w,
          height: h,
          originX: 'center',
          originY: 'center',
        });
        break;
      }
      case 'ellipse': {
        const rx = (geometry.rx ?? 0) * width;
        const ry = (geometry.ry ?? 0) * height;
        object = new fabric.Ellipse({
          ...common,
          left: geometry.left * width + rx,
          top: geometry.top * height + ry,
          rx,
          ry,
          originX: 'center',
          originY: 'center',
        });
        break;
      }
      case 'polygon': {
        const absolute = (geometry.points ?? []).map((point) => ({ x: point.x * width, y: point.y * height }));
        const first = absolute[0];
        if (!first) return null;
        let minX = first.x;
        let minY = first.y;
        for (const point of absolute) {
          if (point.x < minX) minX = point.x;
          if (point.y < minY) minY = point.y;
        }
        const relative = absolute.map((point) => ({ x: point.x - minX, y: point.y - minY }));
        const polygon = new fabric.Polygon(relative, common);
        // The constructor puts the object at the centre of its own vertices; move that centre onto
        // the image and the stored absolute points are reproduced exactly.
        polygon.set({ left: polygon.left + minX, top: polygon.top + minY });
        polygon.setCoords();
        object = polygon;
        break;
      }
      case 'text': {
        const fontSize = (geometry.fontSize ?? TEXT_FONT_SIZE / height) * height;
        object = new fabric.Text(geometry.text ?? '', {
          ...common,
          fill: geometry.fill ?? TEXT_COLOR,
          strokeWidth: 0,
          left: geometry.left * width,
          top: geometry.top * height,
          fontSize,
          originX: 'left',
          originY: 'top',
        });
        break;
      }
    }
    (object as FabricTagged).occlusionShapeId = shape.id;
    return object;
  }

  /** Replaces the canvas contents with the current model. Cheap enough for a shape list of mask size. */
  function rebuildCanvas(): void {
    if (!canvas) return;
    canvas
      .getObjects()
      .slice()
      .forEach((object) => canvas?.remove(object));
    for (const shape of shapes.value) {
      const object = objectFor(shape);
      if (object) canvas.add(object);
    }
    canvas.requestRenderAll();
  }

  /** Writes a dragged, resized or rotated object back into its stored shape. */
  function onObjectModified(event: { target?: import('fabric').FabricObject }): void {
    const object = event.target as FabricTagged | undefined;
    if (!object?.occlusionShapeId) return;
    const shape = shapeById(object.occlusionShapeId);
    if (!shape) return;
    setShapeGeometry(shape, geometryFromObject(shape.kind, asShapeObject(object), canvasSize.value));
    emit();
  }

  function syncSelection(): void {
    if (!canvas) return;
    chosen.value = canvas
      .getActiveObjects()
      .map((object) => (object as FabricTagged).occlusionShapeId)
      .filter((id): id is string => id !== undefined);
  }

  function resizeCanvas(): void {
    if (!canvas) return;
    canvas.setDimensions({ width: canvasSize.value.width, height: canvasSize.value.height });
    canvas.requestRenderAll();
  }

  function onImageLoad(): void {
    if (!imageEl.value) return;
    const width = imageEl.value.naturalWidth;
    const height = imageEl.value.naturalHeight;
    if (width > 0 && height > 0) {
      natural.value = { width, height };
      resizeCanvas();
      rebuildCanvas();
    }
  }

  onMount(() => {
    void (async () => {
      try {
        const module = await import('fabric');
        if (disposed || !canvasEl.value) return;
        fabric = module;
        canvas = new module.Canvas(canvasEl.value, {
          width: canvasSize.value.width,
          height: canvasSize.value.height,
          selection: true,
          preserveObjectStacking: true,
        });
        canvas.on('object:modified', onObjectModified);
        canvas.on('selection:created', syncSelection);
        canvas.on('selection:updated', syncSelection);
        canvas.on('selection:cleared', syncSelection);
        canvasAvailable.value = true;
        rebuildCanvas();
      } catch {
        // A canvas that cannot be created leaves the model controls usable; the field stays editable.
        canvasAvailable.value = false;
      }
    })();
    return () => {
      disposed = true;
      canvas?.dispose();
      canvas = null;
    };
  });
  return () => (
    <section data-testid="occlusion-editor" className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{t.value('occlusion.title')}</h3>
        <span data-testid="occlusion-shape-count" className="text-xs text-muted-foreground">
          {t.value('occlusion.shape_count', { count: shapes.value.length })}
        </span>
      </div>
      <p className="text-xs text-muted-foreground">{t.value('occlusion.hint')}</p>
      {!imageSrc.value ? (
        <p data-testid="occlusion-no-image" className="text-xs text-warning-foreground">
          {t.value('occlusion.no_image')}
        </p>
      ) : null}
      <div
        data-testid="occlusion-stage"
        className="relative overflow-hidden rounded-md border border-border bg-muted"
        style={{
          ...View.style(
            natural.value.width > 0 && natural.value.height > 0
              ? `aspect-ratio: ${natural.value.width} / ${natural.value.height}`
              : 'aspect-ratio: 4 / 3',
          ),
        }}
      >
        {imageSrc.value ? (
          <>
            {' '}
            <img
              src={imageSrc.value}
              alt=""
              draggable="false"
              onLoad={onImageLoad}
              className="absolute inset-0 size-full object-contain select-none"
              ref={View.refFor(__input, 'imageEl', (__node) => {
                imageEl.value = __node;
              })}
            />
          </>
        ) : null}
        <canvas
          data-testid="occlusion-canvas"
          className="absolute inset-0 size-full"
          ref={View.refFor(__input, 'canvasEl', (__node) => {
            canvasEl.value = __node;
          })}
        />
        {!canvasAvailable.value ? (
          <p
            data-testid="occlusion-canvas-fallback"
            className="absolute inset-x-0 bottom-0 bg-surface/90 p-1 text-center text-[11px] text-muted-foreground"
          >
            {t.value('occlusion.canvas_unavailable')}
          </p>
        ) : null}
      </div>
      <div role="toolbar" aria-label={t.value('occlusion.tools')} className="flex flex-wrap gap-2">
        {View.items(tools).map((kind, __index) => (
          <View.Fragment key={View.keyFor(__index)}>
            {
              <button
                type="button"
                data-testid={`occlusion-add-${kind}`}
                onClick={() => addShape(kind)}
                className="inline-flex cursor-pointer items-center rounded-md border border-border bg-background px-2.5 py-1 text-xs text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {t.value(`occlusion.tool.${kind}`)}
              </button>
            }
          </View.Fragment>
        ))}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-xs font-medium text-foreground">
          {t.value('occlusion.cloze')}{' '}
          <input
            type="number"
            min="1"
            step="1"
            data-testid="occlusion-cloze"
            className="field-input mt-1 block w-20 text-sm"
            value={cloze.value ?? ''}
            onInput={(__event) => {
              cloze.value = View.inputValue(__event.currentTarget, cloze.value);
            }}
          />
        </label>
        <button
          type="button"
          data-testid="occlusion-apply-cloze"
          onClick={applyCloze}
          className="inline-flex cursor-pointer items-center rounded-md border border-border bg-background px-2.5 py-1.5 text-xs text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {t.value('occlusion.apply_cloze')}
        </button>
        <label className="text-xs font-medium text-foreground">
          {t.value('occlusion.mode.label')}{' '}
          <select
            data-testid="occlusion-mode"
            value={mode.value}
            onChange={(event) => changeMode(event.currentTarget.value)}
            className="field-input mt-1 block text-sm"
          >
            <option value="hideOne">{t.value('occlusion.mode.hide_one')}</option>
            <option value="hideAll">{t.value('occlusion.mode.hide_all')}</option>
          </select>
        </label>
      </div>
      <p className="text-xs text-muted-foreground">{t.value('occlusion.mode.hint')}</p>
      {shapes.value.length === 0 ? (
        <p data-testid="occlusion-empty" className="text-xs text-muted-foreground">
          {t.value('occlusion.empty')}
        </p>
      ) : (
        <ul aria-label={t.value('occlusion.shapes')} className="space-y-1">
          {View.items(shapes.value).map((shape, index) => (
            <View.Fragment key={View.keyFor(shape.id)}>
              {
                <li className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid={`occlusion-shape-${index}`}
                    aria-pressed={chosen.value.includes(shape.id)}
                    onClick={() => toggleShape(shape.id)}
                    className="min-w-0 flex-1 cursor-pointer truncate rounded-md border border-border px-2 py-1 text-left text-xs hover:bg-muted aria-pressed:border-ring aria-pressed:bg-muted"
                  >
                    {t.value('occlusion.shape', {
                      ordinal: shape.ordinal,
                      kind: t.value(`occlusion.tool.${shape.kind}`),
                    })}
                  </button>
                  <button
                    type="button"
                    data-testid={`occlusion-remove-${index}`}
                    aria-label={t.value('occlusion.remove')}
                    title={t.value('occlusion.remove')}
                    onClick={() => removeShape(shape.id)}
                    className="cursor-pointer rounded-md border border-border px-2 py-1 text-xs text-destructive-foreground hover:bg-muted"
                  >
                    {'\n            ×\n          '}
                  </button>
                </li>
              }
            </View.Fragment>
          ))}
        </ul>
      )}
    </section>
  );
});
export default ImageOcclusionEditor;
