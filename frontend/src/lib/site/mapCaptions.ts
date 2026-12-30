import type { ListeningSectionData } from './types';

type Point = { x: number; y: number };
type Box = Point & { halfWidth: number; halfHeight: number };

function fromPercent({ x, y }: Point): Point {
  return { x: 24 + x * 3.12, y: 24 + y * 1.92 };
}

// The SVG is 360 × 240. Keep answer markers fixed and move only the captions.
export function mapCaptions(
  points: ListeningSectionData['mapFeatures'],
  markers: ListeningSectionData['mapLabels'],
) {
  const occupied: Box[] = (markers ?? []).map((point) => ({
    ...fromPercent(point),
    halfWidth: 18,
    halfHeight: 18,
  }));
  return (points ?? []).map((feature) => {
    const origin = fromPercent(feature);
    const label = feature.label;
    // Allow room for capitals, wide glyphs and the white halo around the text.
    const width = Array.from(label).reduce((total, c) => {
      if (/[ilI .,'!]/.test(c)) return total + 3.5;
      if (/[a-z0-9]/.test(c)) return total + 6.2;
      return total + 10;
    }, 0);
    const halfWidth = Math.min(160, width / 2 + 3);
    const halfHeight = 8;
    const minX = 11 + halfWidth;
    const maxX = 349 - halfWidth;
    const x0 = Math.max(minX, Math.min(maxX, origin.x));
    let best = { x: x0, y: origin.y };
    let distance = Infinity;

    // Each candidate touches the edge of an obstacle or sits on the original axis.
    const ys = [origin.y, 19, 221];
    for (const box of occupied) {
      ys.push(box.y - box.halfHeight - halfHeight, box.y + box.halfHeight + halfHeight);
    }
    for (const y of ys) {
      if (y < 19 || y > 221 || Math.abs(y - origin.y) >= distance) continue;
      const row = occupied.filter((box) => Math.abs(y - box.y) < box.halfHeight + halfHeight - 0.01);
      const xs = [x0];
      for (const box of row) {
        xs.push(box.x - box.halfWidth - halfWidth, box.x + box.halfWidth + halfWidth);
      }
      for (const x of xs) {
        if (x < minX || x > maxX) continue;
        const offset = Math.hypot(x - origin.x, y - origin.y);
        if (offset >= distance || row.some((box) => Math.abs(x - box.x) < box.halfWidth + halfWidth - 0.01)) continue;
        distance = offset;
        best = { x, y };
      }
    }
    occupied.push({ ...best, halfWidth, halfHeight });
    return { ...best, origin, label, halfWidth, moved: distance > 6 };
  });
}
