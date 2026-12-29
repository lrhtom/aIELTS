import * as View from '../../../react/view';
import { speakingPractice as p } from '../../../i18n/SpeakingPractice';
import { examText as t } from '../../../i18n/SpeakingMock';
import { average, displayBand, evaluating, rowFor, scoreKeys, summaryScores, validScore, voiceKeys, type ScoreKey, type SpeakingTurn } from './SpeakingScores';
import './SpeakingScoresView.css';

export function metricName(key: ScoreKey) {
  return key in p.value ? p.value[key as keyof typeof p.value] : t.value[key as keyof typeof t.value];
}

export const TurnPronunciation = View.component<{ turn: SpeakingTurn }>(function TurnPronunciation(input) {
  const turn = View.prop(input, 'turn');
  return () => {
    if (evaluating(turn.value)) return <p className="site-note" role="status">{p.value.scoring}</p>;
    const audio = turn.value.pronunciation;
    if (audio === undefined) return null;
    if (!validScore(audio)) return <p className="site-note">{p.value.noScore}</p>;
    const row = rowFor(turn.value);
    return (
      <div className="speech-turn-grade">
        <strong>{p.value.grade} · {p.value.local}</strong>
        <div className="speech-voice-grid">
          {voiceKeys.map((key) => (
            <div key={key}>
              <span>{p.value[key]}</span>
              <strong>{displayBand(row[key])} / 9</strong>
              <small>{Math.round(audio[key])} / 100</small>
            </div>
          ))}
        </div>
      </div>
    );
  };
});

type Props = { turns: SpeakingTurn[]; feedback?: string; reviewPath?: string; audioOnly?: boolean };

export const SpeakingScoresView = View.component<Props>(function SpeakingScoresView(input) {
  const turns = View.prop(input, 'turns');
  const feedback = View.prop(input, 'feedback');
  const path = View.prop(input, 'reviewPath');
  const audioOnly = View.prop(input, 'audioOnly');
  return () => {
    const items = turns.value;
    if (!items.length) return null;
    const keys = audioOnly.value ? voiceKeys : scoreKeys;
    const summary = summaryScores(items, feedback.value);
    const rows = items.map(rowFor);
    const available = items.filter((turn) => validScore(turn.pronunciation)).length;
    const failed = items.some((turn) => turn.pronunciation === null && !evaluating(turn));
    return (
      <section className="site-panel speech-results">
        <header>
          <strong>{p.value.overview}</strong>
          <span className="site-note">{p.value.recorded} · {available}/{items.length}</span>
        </header>
        <div className="speech-metrics">
          {keys.map((key) => (
            <div key={key}>
              <span>{metricName(key)}</span>
              <strong>{displayBand(summary[key])}</strong>
              {summary[key] !== undefined && <meter min="0" max="9" value={summary[key]} aria-label={metricName(key)} />}
            </div>
          ))}
        </div>
        <p className="site-note">{p.value.localHint} {!audioOnly.value && p.value.text}</p>
        {items.some(evaluating) && <p className="site-note" role="status">{p.value.scoring}</p>}
        {failed && <p className="site-note">{p.value.noScore}</p>}
        <strong>{p.value.table}</strong>
        <div className="site-table-wrap">
          <table className="site-table">
            <thead><tr><th>{p.value.round}</th>{keys.map((key) => <th key={key}>{metricName(key)}</th>)}<th>{p.value.average}</th></tr></thead>
            <tbody>
              {rows.map((row, i) => (
                <tr key={i}>
                  <th>{path.value ? <a href={path.value + '&turn=' + (i + 1)}>{i + 1} · {p.value.action}</a> : i + 1}</th>
                  {keys.map((key) => <td key={key}>{displayBand(row[key])}</td>)}
                  <td>{displayBand(average(keys.map((key) => row[key])))}</td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr>
              <th>{p.value.average}</th>
              {keys.map((key) => <td key={key}>{displayBand(average(rows.map((row) => row[key])))}</td>)}
              <td>{displayBand(average(rows.map((row) => average(keys.map((key) => row[key])))))}</td>
            </tr></tfoot>
          </table>
        </div>
      </section>
    );
  };
});
