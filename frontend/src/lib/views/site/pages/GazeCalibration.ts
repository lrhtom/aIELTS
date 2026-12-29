export type Point = { x: number; y: number };
export type Sample = { target: Point; eyes: number[] };
export const dwellMs = { scan: 150, rating: 600 };
export const calibrationPoints = [0.1, 0.5, 0.9].flatMap((y) => [0.1, 0.5, 0.9].map((x) => ({ x, y })));
export const repetitions = 3;

export function gazeTargets(word: string) {
  const trimmed = word.trim();
  if (trimmed.length > 12 && /\s/.test(trimmed)) return trimmed.split(/\s+/);
  return Array.from(trimmed).filter((letter) => letter.trim());
}

// Sample only the two regions the learner marked in the mirrored preview. The
// normalized luminance features are never serialized or sent to the server.
export function readEyes(video: HTMLVideoElement, canvas: HTMLCanvasElement, centers: Point[]) {
  const [left, right] = centers;
  if (!left || !right || video.readyState < 2) return null;
  const { videoWidth: width, videoHeight: height } = video;
  const span = Math.abs(left.x - right.x) * width;
  if (!width || !height || span < width * 0.08 || span > width * 0.65) return null;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const result: number[] = [];
  const w = span * 0.55;
  const h = span * 0.27;
  for (const center of centers) {
    const x = (1 - center.x) * width - w / 2;
    const y = center.y * height - h / 2;
    if (x < 0 || x + w > width || y < 0 || y + h > height) return null;
    context.drawImage(video, x, y, w, h, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    const intensity: number[] = [];
    for (let i = 0; i < pixels.length; i += 4) {
      intensity.push((pixels[i]! + 2 * pixels[i + 1]! + pixels[i + 2]!) / 4);
    }
    const mean = intensity.reduce((sum, value) => sum + value, 0) / intensity.length;
    const energy = Math.sqrt(intensity.reduce((sum, value) => sum + (value - mean) ** 2, 0));
    if (energy < Math.sqrt(intensity.length) * 5) return null;
    for (const value of intensity) result.push((value - mean) / energy);
  }
  return result;
}

function dot(a: number[], b: number[]) {
  return a.reduce((sum, value, index) => sum + value * b[index]!, 0);
}

// Solve a small ridge regression in sample space. The two right-hand columns
// map the same normalized eye features to horizontal and vertical positions.
export function fitGaze(samples: Sample[]) {
  if (!samples.length || !samples[0]!.eyes.length) return null;
  const width = samples[0]!.eyes.length;
  if (samples.some((sample) => sample.eyes.length !== width || !sample.eyes.every(Number.isFinite))) return null;
  const mean = Array.from({ length: width }, (_, i) => samples.reduce((sum, sample) => sum + sample.eyes[i]!, 0) / samples.length);
  const center = (values: number[]) => values.map((value, i) => value - mean[i]!);
  const training = samples.map((sample) => center(sample.eyes));
  const n = training.length;
  const matrix = training.map((vector, i) => [
    ...training.map((other, j) => dot(vector, other) + (i === j ? 0.012 : 0)),
    samples[i]!.target.x - 0.5, samples[i]!.target.y - 0.5,
  ]);
  for (let i = 0; i < n; i++) {
    const pivot = matrix[i]!;
    const scale = pivot[i]!;
    if (!Number.isFinite(scale) || scale < 1e-8) return null;
    for (let k = i; k < n + 2; k++) pivot[k] = pivot[k]! / scale;
    for (let j = 0; j < n; j++) {
      if (i === j) continue;
      const row = matrix[j]!;
      const factor = row[i]!;
      for (let k = i; k < n + 2; k++) row[k] = row[k]! - factor * pivot[k]!;
    }
  }

  function predict(values: number[]) {
    if (values.length !== width) return null;
    const features = center(values);
    let x = 0.5;
    let y = 0.5;
    training.forEach((vector, i) => {
      const weight = dot(features, vector);
      x += weight * matrix[i]![n]!;
      y += weight * matrix[i]![n + 1]!;
    });
    if (!Number.isFinite(x + y) || x < -0.1 || x > 1.1 || y < -0.1 || y > 1.1) return null;
    return { x, y };
  }
  const error = samples.reduce((total, sample) => {
    const estimate = predict(sample.eyes);
    return total + (estimate ? Math.hypot(estimate.x - sample.target.x, estimate.y - sample.target.y) : 1);
  }, 0);
  return error / n < 0.21 ? predict : null;
}

// One trigger per uninterrupted dwell; always leave the target to rearm.
export class Dwell {
  private target = '';
  private entered = 0;
  private fired = false;
  reset() { this.target = ''; this.entered = 0; this.fired = false; }
  advance(target: string, now: number, threshold: number) {
    if (!target || this.target !== target) {
      this.reset();
      this.target = target;
      this.entered = now;
    }
    if (!target || this.fired) return { progress: 0, trigger: false };
    const progress = Math.min(1, (now - this.entered) / threshold);
    this.fired = progress >= 1;
    return { progress, trigger: this.fired };
  }
}
