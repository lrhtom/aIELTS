export type Point = { x: number; y: number };
export type Size = { width: number; height: number };
export type View = Point & { scale: number };
type Node = Size & Point & { rows: string[] };

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(value, max));

// Width estimates keep the same line breaks on screen and in the exported PNG.
function wrap(text: string, width: number) {
  const rows: string[] = [];
  let row = '';
  let used = 0;
  for (const word of text.split(/(\n|\s+|[\p{Script=Han}])/u)) {
    if (!word) continue;
    const units = Array.from(word).reduce((sum, char) => sum + (/[^\x00-\x7f]/.test(char) ? 17 : 9), 0);
    if (word.includes('\n') || (row && used + units > width)) {
      if (row.trim()) rows.push(row.trim());
      row = '';
      used = 0;
    }
    if (units > width) {
      for (const char of word) {
        if (used + 17 > width) {
          rows.push(row);
          row = '';
          used = 0;
        }
        row += char;
        used += 10;
      }
    } else {
      row += word;
      used += units;
    }
  }
  if (row.trim()) rows.push(row.trim());
  return rows;
}

function block(value: string, width: number, padding: number): Node {
  const rows = wrap(value, width - padding);
  return { x: 0, y: 0, width, height: rows.length * 24 + 32, rows };
}

export function layoutOutline(title: string, lines: string[], compact: boolean) {
  const root = block(title, compact ? 338 : 254, 36);
  let cursor = compact ? root.height + 30 : 0;
  const items = lines.map((line) => {
    const item = block(line, compact ? 314 : 452, 64);
    item.x = compact ? 24 : 322;
    item.y = cursor;
    cursor += item.height + 16;
    return item;
  });
  const height = Math.max(root.height, cursor - 16);
  if (!compact) {
    root.y = (height - root.height) / 2;
    for (const item of items) item.y += (height - cursor + 16) / 2;
  }
  const start = compact ? 7 : root.width;
  const branch = compact ? 7 : start + 34;
  const middle = compact ? root.height : height / 2;
  const paths = items.map((node) => 'M' + start + ' ' + middle + ' H' + branch + ' V' + (node.y + node.height / 2) + ' H' + node.x);
  return { root, items, paths, width: compact ? 338 : 774, height };
}

export function fitOutline(area: Size, graph: Size, fitHeight: boolean): View {
  const scale = Math.max(0.01, Math.min(1, (area.width - 28) / graph.width, fitHeight ? (area.height - 28) / graph.height : 1));
  return {
    x: (area.width - graph.width * scale) / 2,
    y: Math.max(14, (area.height - graph.height * scale) / 2),
    scale,
  };
}

// Keep the focal point under the user's fingers while pinching and leave a visible edge at every pan limit.
export function adjustOutline(view: View, from: Point, to: Point, factor: number, area: Size, graph: Size): View {
  const scale = clamp(view.scale * factor, Math.min(0.25, fitOutline(area, graph, true).scale), 3);
  const ratio = scale / view.scale;
  return {
    scale,
    x: clamp(to.x - (from.x - view.x) * ratio, 48 - graph.width * scale, area.width - 48),
    y: clamp(to.y - (from.y - view.y) * ratio, 48 - graph.height * scale, area.height - 48),
  };
}

export function gesture(points: Point[]) {
  const [a, b] = points;
  if (!a || !b) return { center: a ?? { x: 0, y: 0 }, distance: 0 };
  return {
    center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    distance: Math.hypot(b.x - a.x, b.y - a.y),
  };
}
