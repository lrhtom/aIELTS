import { useEffect, useRef, useState } from 'react';
import type { Avatar, ExaminerRig, Expression } from './rig';
import type { ExaminerMotion } from './ExaminerMotion';
import { examinerText } from './labels';
import './ExaminerStage.css';

const credits = {
  female: {
    name: 'DeepSeek-chan · xunbile',
    href: 'https://sketchfab.com/3d-models/deepseek-chan-4c6608ffc47047cab78f0c91ff038e39',
  },
  male: {
    name: 'Buisness man (With talking animation) · art.piskov',
    href: 'https://sketchfab.com/3d-models/buisness-man-with-talking-animation-3fe2b15e0c884b66b987f6f48e420f56',
  },
};

const controls: Expression[] = ['yaw', 'nod', 'gaze', 'blink', 'brows', 'open', 'round', 'smile'];

type Props = { motion: ExaminerMotion; locale: string };

export default function ExaminerStage({ motion, locale }: Props) {
  const t = examinerText(locale);
  const [avatar, setAvatar] = useState<Avatar>(motion.avatar);
  const [closeup, setCloseup] = useState(false);
  const [visible, setVisible] = useState(true);
  const [revision, reload] = useState(0);
  const [state, setState] = useState<'pending' | 'ready' | 'failed'>('pending');
  const [supported, setSupported] = useState<Expression[]>([]);
  const [values, setValues] = useState<Partial<Record<Expression, number>>>({});
  const canvas = useRef<HTMLCanvasElement>(null);
  const source = credits[avatar];

  useEffect(() => {
    const surface = canvas.current;
    if (!surface || !visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    let current: ExaminerRig | undefined;
    setState('pending');
    setValues({});
    setCloseup(false);
    function fail() {
      if (signal.aborted) return;
      if (current) motion.detach(current);
      current = undefined;
      setState('failed');
    }
    surface.addEventListener('webglcontextlost', fail);
    async function load(element: HTMLCanvasElement) {
      try {
        if (!window.WebGL2RenderingContext || !window.ResizeObserver) {
          fail();
          return;
        }
        const { loadRig } = await import('./rig.js');
        signal.throwIfAborted();
        const rig = await loadRig(element, avatar, signal);
        if (signal.aborted) {
          rig.dispose();
          return;
        }
        current = rig;
        motion.attach(rig, () => setValues({}));
        setSupported(controls.filter((control) => rig.supports[control]));
        setState('ready');
      } catch {
        fail();
      }
    }
    void load(surface);
    return () => {
      controller.abort();
      surface.removeEventListener('webglcontextlost', fail);
      if (current) motion.detach(current);
    };
  }, [avatar, visible, revision, motion]);

  function choose(next: Avatar) {
    if (next === avatar) return;
    motion.avatar = next;
    setAvatar(next);
  }

  return (
    <section className="examiner-stage" aria-label={t.title}>
      <header>
        <strong>{t.title}</strong>
        <button type="button" onClick={() => setVisible(!visible)}>
          {visible ? t.hide : t.show}
        </button>
      </header>
      {visible && (
        <>
          <div className="examiner-options">
            {(['female', 'male'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={avatar === option}
                onClick={() => choose(option)}
              >
                {t[option]}
              </button>
            ))}
          </div>
          <div className="examiner-frame" data-state={state}>
            <canvas ref={canvas} key={avatar + revision} aria-label={t[avatar]} />
            {state === 'ready' ? (
              <button
                className="examiner-camera"
                type="button"
                aria-pressed={closeup}
                onClick={() => {
                  setCloseup(!closeup);
                  motion.closeup(!closeup);
                }}
              >
                {closeup ? t.half : t.close}
              </button>
            ) : (
              <div role="status">
                {state === 'failed' ? t.unavailable : t.pending}
                {state === 'failed' && (
                  <button type="button" onClick={() => reload(revision + 1)}>
                    {t.retry}
                  </button>
                )}
              </div>
            )}
          </div>
          <small className="examiner-credit">
            <a href={source.href} rel="noreferrer" target="_blank">
              {source.name}
            </a>
            {' · '}
            <a href="https://creativecommons.org/licenses/by/4.0/" rel="noreferrer" target="_blank">
              CC BY 4.0
            </a>
            <span>{t.adapted}</span>
          </small>
          {state === 'ready' && (
            <details>
              <summary>{t.expression}</summary>
              <p>{t.speech}</p>
              {supported.map((key) => (
                <label key={key}>
                  {t[key]}
                  <input
                    type="range"
                    min={['yaw', 'nod', 'gaze', 'brows'].includes(key) ? -100 : 0}
                    max={100}
                    value={values[key] ?? 0}
                    onChange={(event) => {
                      const next = event.currentTarget.valueAsNumber;
                      motion.pose(key, next);
                      setValues((previous) => ({ ...previous, [key]: next }));
                    }}
                  />
                </label>
              ))}
              <div className="examiner-options">
                <button type="button" onClick={() => motion.reset()}>
                  {t.reset}
                </button>
                {supported.includes('open') && (
                  <button type="button" onClick={() => motion.demo()}>
                    {t.demo}
                  </button>
                )}
              </div>
            </details>
          )}
        </>
      )}
    </section>
  );
}
