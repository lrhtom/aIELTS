import { describe, expect, it, vi } from 'vitest';
import { ExaminerMotion } from '../lib/examiner/ExaminerMotion';
import type { ExaminerRig } from '../lib/examiner/rig';

function sampleRig(): ExaminerRig {
  const manual: ExaminerRig['manual'] = {};
  return {
    supports: {
      yaw: true,
      nod: true,
      gaze: true,
      blink: true,
      open: true,
      round: true,
      brows: true,
      smile: true,
    },
    manual,
    demo: vi.fn(),
    closeup: vi.fn(),
    boundary: vi.fn(),
    talk: vi.fn(),
    dispose: vi.fn(),
    reset: vi.fn(() => {
      for (const key of Object.keys(manual)) Reflect.deleteProperty(manual, key);
    }),
  };
}

describe('Speaking examiner', () => {
  it('switches models mid-question without losing playback or leaving a renderer running', () => {
    const motion = new ExaminerMotion();
    const first = sampleRig();
    const second = sampleRig();
    motion.attach(first, vi.fn());
    motion.talk(true);
    motion.boundary('o');
    expect(first.boundary).toHaveBeenCalledWith('o');
    motion.detach(first);
    motion.attach(second, vi.fn());
    expect(second.talk).toHaveBeenCalledWith(true);
    motion.progress('hello', 0.8, 1);
    expect(second.boundary).toHaveBeenCalledWith('o');
    motion.talk(false);
    motion.progress('hello', 0.2, 1);
    expect(second.boundary).toHaveBeenCalledTimes(1);
    motion.detach(first);
    motion.detach(second);
    expect(first.dispose).toHaveBeenCalledOnce();
    expect(second.dispose).toHaveBeenCalledOnce();
  });

  it('uses the source control scale, clears manual expression on speech, and isolates sessions', () => {
    const a = new ExaminerMotion();
    const b = new ExaminerMotion();
    const rig = sampleRig();
    const resetControls = vi.fn();
    a.attach(rig, resetControls);
    a.pose('yaw', -25);
    a.pose('smile', 75);
    expect(rig.manual).toEqual({ yaw: -0.25, smile: 0.75 });
    b.talk(true);
    expect(resetControls).not.toHaveBeenCalled();
    a.talk(true);
    expect(rig.manual).toEqual({});
    expect(resetControls).toHaveBeenCalledOnce();
    a.closeup(true);
    expect(rig.closeup).toHaveBeenCalledWith(true);
    a.demo();
    expect(rig.demo).toHaveBeenCalledOnce();
  });

  it('chooses local English voices for both avatars when available', () => {
    const motion = new ExaminerMotion();
    const voices = [
      { lang: 'en-GB', name: 'Sonia', localService: false },
      { lang: 'en-GB', name: 'Daniel', localService: true },
      { lang: 'en-US', name: 'Zira', localService: true },
    ] as SpeechSynthesisVoice[];
    expect(motion.preferredVoice(voices)?.name).toBe('Zira');
    motion.avatar = 'male';
    expect(motion.preferredVoice(voices)?.name).toBe('Daniel');
  });
});
