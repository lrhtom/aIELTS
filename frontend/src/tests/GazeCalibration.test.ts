import { describe, expect, it } from 'vitest';
import { calibrationPoints, Dwell, dwellMs, fitGaze, gazeTargets, repetitions } from '../lib/views/site/pages/GazeCalibration';

describe('Local gaze calibration', () => {
  it('uses all nine positions and three samples per point to reconstruct gaze coordinates', () => {
    const samples = calibrationPoints.flatMap((target) => Array.from({ length: repetitions }, (_, i) => ({
      target, eyes: [target.x, target.y, target.x + target.y, 0.001 * i],
    })));
    expect(samples).toHaveLength(27);
    const predict = fitGaze(samples);
    const position = predict?.([0.25, 0.8, 1.05, 0.001]);
    expect(position?.x).toBeCloseTo(0.25, 2);
    expect(position?.y).toBeCloseTo(0.8, 2);
  });

  it('rejects empty, invalid and invariant eye samples', () => {
    expect(fitGaze([])).toBeNull();
    expect(fitGaze(calibrationPoints.map((target) => ({ target, eyes: [0, NaN] })))).toBeNull();
    expect(fitGaze(calibrationPoints.map((target) => ({ target, eyes: [0, 1] })))).toBeNull();
  });

  it('requires a full uninterrupted dwell, suppresses repeats, and supports phrase scanning', () => {
    const trigger = new Dwell();
    expect(trigger.advance('0', 0, dwellMs.scan).trigger).toBe(false);
    expect(trigger.advance('0', 150, dwellMs.scan).trigger).toBe(true);
    expect(trigger.advance('0', 300, dwellMs.scan).trigger).toBe(false);
    expect(trigger.advance('3', 400, dwellMs.rating).trigger).toBe(false);
    expect(trigger.advance('', 890, dwellMs.rating).trigger).toBe(false);
    expect(trigger.advance('3', 1000, dwellMs.rating).trigger).toBe(false);
    expect(trigger.advance('3', 1599, dwellMs.rating).trigger).toBe(false);
    expect(trigger.advance('3', 1600, dwellMs.rating).trigger).toBe(true);
    expect(gazeTargets('talk')).toEqual(['t', 'a', 'l', 'k']);
    expect(gazeTargets('in other words')).toEqual(['in', 'other', 'words']);
  });
});
