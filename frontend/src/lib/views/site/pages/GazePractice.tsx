import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Volume2 } from 'lucide-react';
import type { GazeLabels } from '../../../i18n/Gaze';
import type { SiteLabels } from '../../../i18n/site';
import type { Rating } from '../../../site/fsrs';
import type { PlanWord } from '../../../site/types';
import {
  calibrationPoints, Dwell, dwellMs, fitGaze, gazeTargets, readEyes, repetitions,
  type Point, type Sample,
} from './GazeCalibration';
import './GazePractice.css';

type Mode = 'manual' | 'mouse' | 'eye';
type Phase = 'off' | 'loading' | 'align' | 'calibrate' | 'ready' | 'tracking';
type Props = {
  labels: GazeLabels;
  site: SiteLabels;
  word: PlanWord;
  cardId: string;
  revealed: boolean;
  reviewOnly: boolean;
  intervals: Record<Rating, string>;
  reveal: () => void;
  rate: (rating: Rating) => void;
  speak: () => void;
};

function shutdown(stream: MediaStream | null) {
  stream?.getTracks().forEach((track) => {
    track.onended = null;
    track.stop();
  });
}

export default function GazePractice({ labels, site, word, cardId, revealed, reviewOnly, intervals, reveal, rate, speak }: Props) {
  const [mode, setMode] = useState<Mode>('manual');
  const [phase, setPhase] = useState<Phase>('off');
  const [warning, setWarning] = useState('');
  const [scanned, setScanned] = useState<Set<number>>(new Set());
  const [eyes, setEyes] = useState<Point[]>([]);
  const [step, setStep] = useState(0);
  const [lost, setLost] = useState(false);
  const camera = useRef<MediaStream | null>(null);
  const generation = useRef(0);
  const video = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const region = useRef<HTMLDivElement>(null);
  const marker = useRef<HTMLDivElement>(null);
  const samples = useRef<Sample[]>([]);
  const predict = useRef<ReturnType<typeof fitGaze>>(null);
  const pointer = useRef<Point | null>(null);
  const dwell = useRef(new Dwell());
  const submitted = useRef(false);
  const targets = gazeTargets(word.word);
  const ratings: Rating[] = reviewOnly ? [3] : [1, 2, 3, 4];
  const captions = [site.rateAgain, site.rateHard, site.rateGood, site.rateEasy];
  const running = mode === 'mouse' || phase === 'tracking';
  const pointIndex = Math.floor(step / repetitions);

  function resetProgress() {
    pointer.current = null;
    dwell.current.reset();
    setScanned(new Set());
    setLost(false);
  }

  function release() {
    generation.current++;
    shutdown(camera.current);
    camera.current = null;
    if (video.current) video.current.srcObject = null;
    samples.current = [];
    predict.current = null;
    if (canvas.current) canvas.current.width = canvas.current.width;
    pointer.current = null;
    dwell.current.reset();
  }

  function change(next: Mode, message = '') {
    release();
    resetProgress();
    setPhase('off');
    setMode(next);
    setEyes([]);
    setStep(0);
    setWarning(message);
  }

  function align(message = '') {
    predict.current = null;
    samples.current = [];
    resetProgress();
    setStep(0);
    setEyes([]);
    setWarning(message);
    setPhase('align');
  }

  async function start() {
    if (phase !== 'off') return;
    const request = ++generation.current;
    setWarning('');
    setPhase('loading');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      if (request !== generation.current || document.hidden) { shutdown(stream); return; }
      camera.current = stream;
      for (const track of stream.getVideoTracks()) {
        track.onended = () => { if (request === generation.current) change('manual', labels.denied); };
      }
      align();
    } catch {
      if (request === generation.current) change('manual', labels.denied);
    }
  }

  useEffect(() => {
    const hide = () => change('manual');
    const visibility = () => { if (document.hidden) hide(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      release();
    };
  }, []);

  useEffect(() => {
    if (phase !== 'align' || !video.current || !camera.current) return;
    const request = generation.current;
    video.current.srcObject = camera.current;
    void video.current.play().catch(() => {
      if (request === generation.current) change('manual', labels.denied);
    });
  }, [phase, labels.denied]);

  useLayoutEffect(() => {
    submitted.current = false;
    resetProgress();
  }, [cardId]);

  function mark(x: number, y: number) {
    if (phase !== 'align') return;
    setWarning('');
    setEyes((previous) => previous.length >= 2 ? [{ x, y }] : [...previous, { x, y }]);
  }

  function calibrate() {
    const point = calibrationPoints[pointIndex];
    if (!point || !video.current || !canvas.current) return;
    const features = readEyes(video.current, canvas.current, eyes);
    if (!features) { align(labels.bad); return; }
    samples.current.push({ target: point, eyes: features });
    setStep((count) => count + 1);
    if (samples.current.length < calibrationPoints.length * repetitions) return;
    predict.current = fitGaze(samples.current);
    samples.current = [];
    if (!predict.current) { align(labels.bad); return; }
    setPhase('ready');
  }

  function submit(value: Rating) {
    if (!revealed || submitted.current) return;
    submitted.current = true;
    pointer.current = null;
    dwell.current.reset();
    rate(value);
  }

  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && mode === 'eye') { change('manual'); return; }
      if (event.repeat || event.ctrlKey || event.altKey || event.metaKey || event.isComposing) return;
      if (phase !== 'off' && phase !== 'tracking') return;
      if (event.target instanceof HTMLElement && event.target.closest('input,select,textarea,[contenteditable=true]')) return;
      if (event.code === 'Space' && !revealed && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault();
        reveal();
      }
      const rating = Number(event.key) as Rating;
      if (revealed && ratings.includes(rating)) submit(rating);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  });

  useEffect(() => {
    if (!running) return;
    let highlighted: HTMLElement | null = null;
    let previous: Point | null = null;
    const timer = window.setInterval(() => {
      if (document.hidden || !region.current || submitted.current) return;
      let position = pointer.current;
      if (mode === 'eye' && video.current && canvas.current && predict.current) {
        const features = readEyes(video.current, canvas.current, eyes);
        const estimate = features ? predict.current(features) : null;
        setLost(!estimate);
        if (!estimate) previous = position = null;
        else {
          const target = { x: estimate.x * window.innerWidth, y: estimate.y * window.innerHeight };
          position = previous ? { x: previous.x * 0.65 + target.x * 0.35, y: previous.y * 0.65 + target.y * 0.35 } : target;
          previous = position;
        }
        if (marker.current) {
          marker.current.hidden = !position;
          if (position) marker.current.style.transform = 'translate(' + position.x + 'px, ' + position.y + 'px)';
        }
      }
      const options = Array.from(region.current.querySelectorAll<HTMLElement>('[data-dwell]'));
      const hit = position && options.find((element) => {
        const rect = element.getBoundingClientRect();
        return position!.x >= rect.left && position!.x <= rect.right && position!.y >= rect.top && position!.y <= rect.bottom;
      });
      if (highlighted && highlighted !== hit) highlighted.style.removeProperty('--dwell');
      highlighted = hit ?? null;
      const action = dwell.current.advance(hit?.dataset.dwell ?? '', performance.now(), revealed ? dwellMs.rating : dwellMs.scan);
      if (!hit) return;
      hit.style.setProperty('--dwell', Math.round(action.progress * 100) + '%');
      if (!action.trigger) return;
      const index = Number(hit.dataset.dwell);
      if (revealed) submit(index as Rating);
      else {
        const next = new Set(scanned).add(index);
        setScanned(next);
        if (next.size === targets.length) {
          pointer.current = null;
          dwell.current.reset();
          reveal();
        }
      }
    }, mode === 'mouse' ? 30 : 60);
    return () => {
      window.clearInterval(timer);
      highlighted?.style.removeProperty('--dwell');
    };
  }, [running, mode, eyes, scanned, revealed, cardId, targets.length, reveal, rate]);

  const overlay = phase === 'align' || phase === 'calibrate' || phase === 'ready';
  return (
    <div className="gaze-practice">
      <div className="site-row">
        {(['manual', 'mouse', 'eye'] as const).map((option) => (
          <button key={option} className={'site-btn sm' + (mode === option ? ' primary' : '')}
            aria-pressed={mode === option} onClick={() => { if (option !== mode) change(option); }}>{labels[option]}</button>
        ))}
        {phase === 'tracking' && <button className="site-btn sm" onClick={() => align()}>{labels.retry}</button>}
        {phase !== 'off' && <button className="site-btn sm" onClick={() => change('manual')}>{labels.stop}</button>}
      </div>
      {warning && !overlay && <p role="alert" className="site-alert error">{warning}</p>}
      {mode === 'eye' && <div className="site-row">
        <p className="site-note">{labels.notice}</p>
        {phase === 'off' && <button className="site-btn primary sm" onClick={start}>{labels.start}</button>}
        {phase === 'loading' && <p role="status">{labels.waiting}</p>}
      </div>}
      <canvas hidden width="24" height="12" ref={canvas} />
      {mode === 'eye' && createPortal(
        <div className={overlay ? 'gaze-overlay' : 'gaze-camera-hidden'} role={overlay ? 'dialog' : undefined}
          aria-modal={overlay ? true : undefined} aria-label={labels.calibrate}>
          <div className="gaze-setup">
            {phase === 'align' && <><strong>{labels.align}</strong><p>{labels.alignHelp}</p></>}
            <button type="button" className={'gaze-preview' + (phase !== 'align' ? ' gaze-camera-hidden' : '')}
              aria-label={labels.mark} disabled={phase !== 'align'} onClick={(event) => {
                const box = event.currentTarget.getBoundingClientRect();
                mark((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height);
              }}>
              <video muted playsInline ref={video} />
              {eyes.map((eye, i) => <span key={i} style={{ left: eye.x * 100 + '%', top: eye.y * 100 + '%' }} />)}
            </button>
            {phase === 'align' && <>
              {warning && <p role="alert">{warning}</p>}
              <button type="button" onClick={() => align()}>{labels.reset}</button>
              <button type="button" disabled={eyes.length !== 2} onClick={() => setPhase('calibrate')}>{labels.begin}</button>
            </>}
            {phase === 'calibrate' && <>
              <p className="gaze-instructions">{labels.instructions} · {pointIndex + 1}/9</p>
              {calibrationPoints.map((point, i) => (
                <button key={i} type="button" disabled={pointIndex !== i} onClick={calibrate}
                  className={'gaze-dot' + (i < pointIndex ? ' done' : '')} aria-label={labels.focus + ' ' + (i + 1)}
                  style={{ left: point.x * 100 + '%', top: point.y * 100 + '%' }}>
                  {i < pointIndex ? '✓' : i === pointIndex ? repetitions - step % repetitions : ''}
                </button>
              ))}
            </>}
            {phase === 'ready' && <>
              <strong>{labels.calibrated}</strong>
              <button type="button" onClick={() => setPhase('tracking')}>{labels.beginStudy}</button>
              <button type="button" onClick={() => align()}>{labels.retry}</button>
            </>}
            {overlay && <button type="button" className="gaze-close" onClick={() => change('manual')}>{labels.close}</button>}
          </div>
        </div>, document.body,
      )}
      {phase === 'tracking' && createPortal(<div ref={marker} hidden className="gaze-marker" />, document.body)}
      <div className="study-card gaze-card" ref={region}
        onPointerMove={(event) => { if (mode === 'mouse') pointer.current = { x: event.clientX, y: event.clientY }; }}
        onPointerLeave={() => { if (mode === 'mouse') { pointer.current = null; dwell.current.reset(); } }}>
        <p className="site-note">{mode === 'manual' ? labels.manualHint : mode === 'mouse' ? labels.mouseHint : labels.eyeHint}</p>
        {phase === 'tracking' && <span className="site-pill">{lost ? labels.inactive : labels.local}</span>}
        <button type="button" className="site-btn sm" aria-label={labels.speak} onClick={speak}><Volume2 size={16} />{labels.speak}</button>
        {running && !revealed ? (
          <>
            <div className="gaze-word" aria-label={word.word}>
              {targets.map((token, i) => (
                <span key={i} data-dwell={i} className={scanned.has(i) ? 'scanned' : ''}>{token}</span>
              ))}
            </div>
            <p className="site-note">{labels.mouseReady} · {scanned.size}/{targets.length}</p>
          </>
        ) : <strong className="gaze-term">{word.word}</strong>}
        {word.phonetic && <p className="site-note">{word.phonetic}</p>}
        {revealed ? <>
          <strong>{word.meaning}</strong>
          {word.example && <p>{word.example}</p>}
          <div className="gaze-ratings">
            {ratings.map((rating) => (
              <button key={rating} type="button" className="site-btn" data-dwell={rating} onClick={() => submit(rating)}>
                {reviewOnly ? site.nextPage : captions[rating - 1]}
                {!reviewOnly && <small>[{rating}] · {intervals[rating]}</small>}
              </button>
            ))}
          </div>
        </> : <button className="site-btn primary" onClick={reveal}>{site.revealAnswer}</button>}
      </div>
    </div>
  );
}
