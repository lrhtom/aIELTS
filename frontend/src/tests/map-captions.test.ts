import { expect, it } from 'vitest';
import { mapCaptions } from '../lib/site/mapCaptions';

it('keeps nearby landmarks legible without moving the answer locations', () => {
  const markers = [{ key: 'A', label: 'A', x: 50, y: 50 }];
  const points = [
    { label: 'Main Entrance', x: 50, y: 50 },
    { label: 'Bike Racks', x: 50, y: 51 },
    { label: 'Outdoor Stage', x: 50, y: 51 },
    { label: 'River', x: 100, y: 100 },
  ];
  const captions = mapCaptions(points, markers);
  expect(captions.map((caption) => caption.label)).toEqual(points.map((point) => point.label));
  expect(captions[0]!.origin).toEqual({ x: 180, y: 120 });
  for (const [index, label] of captions.entries()) {
    expect(label.x - label.halfWidth).toBeGreaterThanOrEqual(11);
    expect(label.x + label.halfWidth).toBeLessThanOrEqual(349);
    expect(Math.abs(label.x - 180) >= 18 + label.halfWidth || Math.abs(label.y - 120) >= 26).toBe(true);
    for (const other of captions.slice(0, index)) {
      expect(Math.abs(label.x - other.x) >= label.halfWidth + other.halfWidth - 0.01 ||
        Math.abs(label.y - other.y) >= 16).toBe(true);
    }
  }
});
