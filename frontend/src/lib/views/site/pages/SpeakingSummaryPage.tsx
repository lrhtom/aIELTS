import { reportImage, copyReport, downloadReport } from './SpeakingImage';
import { recordAssessment } from '../../../site/assessmentHistory';
import * as View from '../../../react/view';
import './SpeakingSummaryPage.css';
import { onDestroy } from '../../../react/view';
import { ArrowLeft, WandSparkles } from 'lucide-react';
import { apiClient } from '../../../api';
import { siteText as s } from '../../../i18n/site';
import { examText as t } from '../../../i18n/SpeakingMock';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { countWords } from '../../../site/storage';
import SpeakingFeedback from './SpeakingFeedback';
import { speakingPractice as p } from '../../../i18n/SpeakingPractice';
import { RecordingPreview } from '../../../examiner/recordings';
import { SpeakingScoresView, TurnPronunciation, metricName } from './SpeakingScoresView';
import { average, displayBand, rowFor, summaryScores, validScore, voiceKeys } from './SpeakingScores';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, SpeakingSessionRecord, WorkflowRunMeta } from '../../../site/types';
import { assessOral, assessmentInput, dimensions, oralReport, usedTargets, oralConfig, partReports, type Part, type PartSession } from './SpeakingSession';
type ViewProps = { ext: ExtendedSiteState };
const SpeakingSummaryPage = View.component<ViewProps>(function SpeakingSummaryPage(__input) {
  const ext = View.prop(__input, 'ext');
  const fromBank = View.computed(() => routeStore.value.query.bankId !== undefined);
  const targetId = View.computed(() => routeStore.value.query.bankId ?? routeStore.value.query.id);
  const analysis = View.computed(() => routeStore.value.path.endsWith('/analysis'));
  const session = View.computed(() =>
    targetId.value === undefined
      ? ext.value.speakingSessions[0]
      : ext.value.speakingSessions.find((x) => x.id === targetId.value),
  );
  const candidateTurns = View.computed(() => session.value?.turns.filter((turn) => turn.role === 'candidate') ?? []);
  const suffix = View.computed(
    () => '?' + (fromBank.value ? 'bankId=' : 'id=') + encodeURIComponent(session.value?.id ?? ''),
  );
  const totalWords = View.computed(() => candidateTurns.value.reduce((sum, turn) => sum + countWords(turn.text), 0));
  const used = View.computed(() => (session.value ? usedTargets(session.value) : []));
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');
  let request: AbortController | undefined;

  onDestroy(() => request?.abort());

  const imageMessage=View.state('');
  async function exportImage(copy:boolean) {
    const current=session.value;
    if(!current) return;
    imageMessage.value='';
    try {
      const scores=summaryScores(candidateTurns.value,current.feedback);
      const sections=[{
        heading:t.value.overall+' · '+displayBand(average(Object.values(scores)))+' / 9',
        lines:[voiceKeys.map(key=>metricName(key)+' '+displayBand(scores[key])).join('   '),
          dimensions.map(key=>metricName(key)+' '+displayBand(scores[key])).join('   '),
          p.value.localHint,p.value.text,oralReport(current.feedback).advice].filter(Boolean),
      }];
      for(const report of partReports(current)) {
        const scored=oralReport(report.feedback??'');
        const metrics=summaryScores(report.turns,report.feedback);
        sections.push({
          heading:report.part.toUpperCase()+' · '+t.value.answered+' '+(report.indices.length-report.missing.length)+'/'+report.indices.length,
          lines:[voiceKeys.map(key=>metricName(key)+' '+displayBand(metrics[key])).join('   '),
            dimensions.map(key=>metricName(key)+' '+displayBand(metrics[key])).join('   '),scored.advice].filter(Boolean),
        });
      }
      const image=reportImage(p.value.report,sections);
      if(copy) imageMessage.value=(await copyReport(image))?p.value.copied:p.value.refused;
      else downloadReport(await image,'speaking-report.png');
    } catch { imageMessage.value=p.value.failedImage; }
  }

  function exportReport() {
    if (!session.value) return;
    const lines = [s.value.speakingSummary, p.value.localHint, p.value.text];
    function feedback(text: string) {
      const report = oralReport(text);
      if (report.band !== null) {
        lines.push(t.value.language + ' · ' + report.band.toFixed(1));
        dimensions.forEach((key, i) => lines.push(t.value[key] + ' · ' + report.scores[i]));
      }
      if (report.advice) lines.push(report.advice);
    }
    feedback(session.value.feedback);
    for(const report of partReports(session.value)) {
      lines.push('',report.part.toUpperCase()+' · '+t.value.answered+' '+(report.indices.length-report.missing.length)+'/'+report.indices.length);
      for(const i of report.missing) lines.push('#'+(i+1)+' '+t.value.waiting+' · '+session.value.prompts[i]);
      if(report.feedback) feedback(report.feedback);
    }
    if (session.value.targetWords?.length) lines.push(t.value.used + ' · ' + used.value.join(', '));
    for (const turn of session.value.turns) {
      lines.push('', turn.role === 'examiner' ? t.value.examiner : t.value.candidate, turn.text);
      if (validScore(turn.pronunciation)) {
        const row = rowFor(turn);
        lines.push(p.value.local + ' · ' + voiceKeys.map((key) => metricName(key) + ' ' + displayBand(row[key])).join(' / '));
      }
      if (turn.feedback) feedback(turn.feedback);
    }
    downloadReport(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), 'speaking-report.txt');
  }

  async function evaluate(turn?: SpeakingSessionRecord['turns'][number], part?:Part) {
    if (!session.value || busy.value || !candidateTurns.value.length) return;
    const current:PartSession = session.value;
    const view = routeStore.value.path;
    const input = part ? partReports(current).find(item=>item.part===part) : assessmentInput(current, turn);
    if(!input?.answer.trim()) return;
    busy.value = true;
    errorMsg.value = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    try {
      const result = await assessOral(
        input.prompt,
        input.answer,
        apiClient.getCsrfToken(),
        signal,
        (meta) => (wfMeta.value = meta),
        ext.value.aiRetryLimit, oralConfig(current,turn,part),
      );
      signal.throwIfAborted();
      if (!result.data) {
        errorMsg.value = t.value.failure;
        return;
      }
      if(current !== session.value) return;
      if (turn) turn.feedback = result.data;
      else if (part) current.partFeedback = {...current.partFeedback,[part]:result.data};
      else recordAssessment(current, input.answer, result.data);
      if (!part && current === session.value && !analysis.value && routeStore.value.path === view)
        navigate('/speaking/analysis' + suffix.value);
    } catch {
      if (!request.signal.aborted) errorMsg.value = t.value.failure;
    } finally {
      busy.value = false;
    }
  }
  async function repeat(source: SpeakingSessionRecord) {
    const id = crypto.randomUUID();
    const createdAt = Date.now();
    ext.value.speakingSessions.unshift({
      id, createdAt, copyOf: source.id, source: source.source, mode: source.mode, part: source.part,
      scenario: source.scenario, prompts: [...source.prompts], modifiers: View.snapshot(source.modifiers),
      targetWords: source.targetWords ? [...source.targetWords] : undefined, voiceOnly: source.voiceOnly,
      showSubtitles: source.showSubtitles, speechLanguage: source.speechLanguage,
      transcriptNotes: '', feedback: '', continuedPart3: source.continuedPart3,
      turns: [{ role: 'examiner', promptIndex: 0, text: source.prompts[0] ?? '', at: createdAt }],
    });
    await View.tick();
    navigate('/speaking/chat?' + (fromBank.value ? 'bankId=' : 'id=') + encodeURIComponent(id));
  }

  return () => {
    const current = session.value;
    const turns = candidateTurns.value;
    const summary = summaryScores(turns, current?.feedback);
    const overall = average(Object.values(summary));
    const words = current?.targetWords ?? [];
    const requestedTurn = Number(routeStore.value.query.turn ?? 0);
    const focus = Number.isInteger(requestedTurn) && requestedTurn > 0 && requestedTurn <= turns.length ? requestedTurn : 0;
    const reportPath = '/speaking/summary' + suffix.value;
    const analysisPath = '/speaking/analysis' + suffix.value;
    return (
      <section className="site-page speaking-report">
        <div className="site-head">
          <div>
            <a className="site-btn sm" href={fromBank.value ? '/practice/ai/bank?skill=speaking' : links.speaking}>
              <ArrowLeft size={14} />{fromBank.value ? s.value.backToBank : s.value.backToConfig}
            </a>
            <h1>{analysis.value ? p.value.answerReview : p.value.report}</h1>
          </div>
          {current && <div className="site-row">
            <a className="site-btn sm" href={'/speaking/chat' + suffix.value}>{p.value.resume}</a>
            <button className="site-btn sm" disabled={busy.value} onClick={() => repeat(current)}>{p.value.practiceAgain}</button>
            <button className="site-btn sm" onClick={exportReport}>{t.value.exportReport}</button>
            <button className="site-btn sm" onClick={()=>exportImage(false)}>{p.value.image}</button>
            <button className="site-btn sm" onClick={()=>exportImage(true)}>{p.value.copy}</button>
            {imageMessage.value && <small role="status">{imageMessage.value}</small>}
            <a className="site-btn sm primary" href={analysis.value ? reportPath : analysisPath}>
              {analysis.value ? s.value.returnResult : s.value.reviewAnswers}
            </a>
          </div>}
        </div>
        {errorMsg.value && <div role="alert" className="site-alert error">{errorMsg.value}</div>}
        <WorkflowPipelineBar meta={wfMeta.value} />
        {!current ? <p className="site-empty">{s.value.noActiveSession}</p> : <>
          {!analysis.value && <>
            <div className="speech-hero">
              <div><span>{t.value.overall}</span><strong>{displayBand(overall)} <small>/ 9</small></strong></div>
              <div><span>{p.value.coverage}</span><strong>{words.length ? Math.round(100 * used.value.length / words.length) + '%' : '—'}</strong></div>
              <div><span>{t.value.rounds}</span><strong>{turns.length}</strong></div>
              <div><span>{s.value.wordCounter}</span><strong>{totalWords.value}</strong></div>
            </div>
            <SpeakingScoresView turns={turns} feedback={current.feedback} reviewPath={analysisPath} />
            {current.scenario && <article className="site-panel"><strong>{s.value.spScenario}</strong><p>{current.scenario}</p></article>}
            {words.length > 0 && <article className="site-panel">
              <strong>{p.value.words} · {used.value.length}/{words.length}</strong>
              <div className="site-row">{words.map((word) => (
                <span key={word} className={'site-pill' + (used.value.includes(word) ? ' blue' : '')}>{used.value.includes(word) && '✓ '}{word}</span>
              ))}</div>
            </article>}
          </>}
          {current.mode==='exam' && <>
            {turns.some(turn=>turn.promptIndex===undefined) && <p className="site-note">{p.value.unknown}</p>}
            {partReports(current).map(report=><section key={report.part} className="site-panel">
              <div className="site-row">
                <strong>{report.part.toUpperCase()}</strong>
                <span>{t.value.answered} {report.indices.length-report.missing.length}/{report.indices.length}</span>
                <button className="site-btn sm" disabled={busy.value||!report.turns.length} onClick={()=>evaluate(undefined,report.part)}>{p.value.reviewPart}</button>
              </div>
              {report.missing.map(i=><p key={i} className="site-note">{t.value.waiting} · {i+1}. {current.prompts[i]}</p>)}
              {report.turns.map((turn:{durationMs?:number; text:string},idx)=>turn.durationMs?<span key={idx} className="site-pill">{p.value.duration} · {Math.round(turn.durationMs/1000)}</span>:null)}
              {report.feedback && <SpeakingFeedback feedback={report.feedback}/>}
            </section>)}
          </>}
          <section className="site-panel">
            <div className="site-row">
              <strong>{p.value.overallReport}</strong>
              <span className="site-pill blue">{current.mode === 'exam' ? current.part.toUpperCase() : current.mode === 'chat' ? s.value.spChat : s.value.spScenario}</span>
              <button className="site-btn primary sm" disabled={busy.value || !turns.length} onClick={() => evaluate()}>
                <WandSparkles size={14} />{s.value.requestAssess}
              </button>
              <span className="site-note">{p.value.text}</span>
            </div>
            {current.feedback && <SpeakingFeedback feedback={current.feedback} />}
            <RecordingPreview session={current.id} />
          </section>
          {!turns.length && <p className="site-note">{t.value.noTurn}</p>}
          {analysis.value && <>
            <nav className="site-row">
              <a className={'site-btn sm' + (!focus ? ' primary' : '')} href={analysisPath}>{p.value.all}</a>
              {turns.map((_, i) => (
                <a key={i} className={'site-btn sm' + (i + 1 === focus ? ' primary' : '')}
                  href={analysisPath + '&turn=' + (i + 1)}>{i + 1}</a>
              ))}
            </nav>
            {turns.map((turn, i) => {
              if (focus && i + 1 !== focus) return null;
              const question = turn.promptIndex === undefined ? undefined : current.prompts[turn.promptIndex];
              return (
                <article className="site-panel" key={i}>
                  <div className="site-row">
                    <span className="site-pill blue">{p.value.round} {i + 1}</span>
                    <span className="site-note">{countWords(turn.text)} {s.value.wordCounter}</span>
                    <button className="site-btn sm" disabled={busy.value} onClick={() => evaluate(turn)}>{t.value.review}</button>
                  </div>
                  {question && <p><strong>{t.value.examiner}</strong> · {question}</p>}
                  <p className="speech-answer"><strong>{t.value.candidate}</strong> · {turn.text}</p>
                  <TurnPronunciation turn={turn} />
                  {turn.pronunciation === undefined && <p className="site-note">{p.value.noRecording}</p>}
                  {turn.feedback && <SpeakingFeedback feedback={turn.feedback} />}
                </article>
              );
            })}
            <details className="site-panel" open={turns.some((turn) => turn.promptIndex === undefined)}>
              <summary>{t.value.examiner} · {current.prompts.length} {s.value.questionCount}</summary>
              {current.prompts.map((question, i) => <p key={i}>{i + 1}. {question}</p>)}
            </details>
          </>}
        </>}
      </section>
    );
  };
});
export default SpeakingSummaryPage;
