import { ChevronDown, ChevronRight, WandSparkles } from 'lucide-react';
import * as View from '../../react/view';
import { examText as e } from '../../i18n/exam';
import { siteText as s } from '../../i18n/site';
import { paperLabel, questionHint, readingTopics, sectionForType, sectionScenarios } from '../../i18n/paperLabels';
import { paperOptionsText as t } from '../../i18n/paperOptions';
import { readingGroups, validWordRange } from '../../site/paperWorkflow';
import {
  listeningGroups, missingVocabulary, sections, selectedScenario, toggleMix, type PaperConfig,
} from '../../site/paperOptions';
import type { DifficultyBand, LearningPlan, ListeningQuestionType, ReadingQuestionType } from '../../site/types';
import ExamVocabularyConfig from './ExamVocabularyConfig';
import './PaperOptions.css';

type Props = {
  config: PaperConfig;
  plans: LearningPlan[];
  busy: boolean;
  generate: () => void;
  startSample: () => void;
};
const difficulties: DifficultyBand[] = ['6.0', '6.5', '7.0', '7.5', '8.0', '8.5'];
type Group = keyof typeof readingGroups | keyof typeof listeningGroups;
type Question = ReadingQuestionType | ListeningQuestionType;

function groupOf(config: PaperConfig) {
  const type = 'questionType' in config ? config.questionType : config.practiceType;
  const groups = 'questionType' in config ? readingGroups : listeningGroups;
  return Object.entries(groups).find(([, types]) => types.some((item: Question) => item === type))?.[0];
}

const PaperOptions = View.component<Props>(function PaperOptions(input) {
  const config = View.prop(input, 'config');
  const plans = View.prop(input, 'plans');
  const busy = View.prop(input, 'busy');
  const generate = View.prop(input, 'generate');
  const startSample = View.prop(input, 'startSample');
  const expanded = View.state<string | undefined>(groupOf(config.value));

  function choose(type: Question) {
    const c = config.value;
    if ('questionType' in c) c.questionType = type as ReadingQuestionType;
    else {
      const previous = sectionForType[c.practiceType];
      c.practiceType = type as ListeningQuestionType;
      if (sectionForType[c.practiceType] !== previous) c.scenario = 'random';
    }
  }

  return () => {
    const c = config.value;
    const reading = 'questionType' in c;
    const single = c.mode === 'single';
    const onePart = !single && c.fullScope === 'single';
    const current = reading ? c.questionType : c.practiceType;
    const groups = reading ? readingGroups : listeningGroups;
    const binary = reading && current === 'true_false' && c.judgementMode === 'easy';
    const valid = validWordRange(c);
    return (
      <div className="paper-options">
        <aside className="site-panel">
          <strong>{t.value.mode}</strong>
          <div className="paper-modes" role="group" aria-label={t.value.mode}>
            {(['single', 'full'] as const).map((mode) => (
              <button key={mode} type="button" aria-pressed={c.mode === mode}
                onClick={() => { c.mode = mode; expanded.value = groupOf(c); }}>{t.value[mode]}</button>
            ))}
          </div>
          {single ? (
            <nav aria-label={s.value.questionType}>
              <strong>{s.value.questionType}</strong>
              {Object.entries(groups).map(([key, items]) => {
                const open = expanded.value === key;
                const Icon = open ? ChevronDown : ChevronRight;
                return (
                  <div key={key}>
                    <button type="button" aria-expanded={open}
                      onClick={() => { expanded.value = open ? undefined : key; }}>
                      <Icon size={14} /> {t.value.groups[key as Group]}
                    </button>
                    {open && items.map((item: Question) => (
                      <button key={item} type="button" aria-pressed={item === current} onClick={() => choose(item)}>
                        {paperLabel(item)}
                      </button>
                    ))}
                  </div>
                );
              })}
            </nav>
          ) : <p className="site-note">{reading ? t.value.reading : t.value.listening}</p>}
        </aside>
        <div className="paper-editor">
          <header aria-live="polite">
            <h2>{single ? paperLabel(current) : t.value.full}</h2>
            <p className="site-note">{single ? binary ? t.value.binaryHint : questionHint(current)
              : onePart ? reading ? t.value.passages[c.passageNum - 1] : t.value.sections[(c.sectionNum ?? 1) - 1]
              : reading ? t.value.reading : t.value.listening}</p>
          </header>
          <section className="site-panel">
            <h3>{t.value.details}</h3>
            <label className="site-field">{e.value.customName}
              <input maxLength={80} value={c.customName ?? ''}
                onChange={(event) => { c.customName = event.currentTarget.value; }} />
            </label>
            <label className="site-field">{t.value.description}
              <textarea maxLength={300} rows={2} value={c.customDescription ?? ''}
                onChange={(event) => { c.customDescription = event.currentTarget.value; }} />
            </label>
            <label className="site-field">{s.value.customPrompt}
              <textarea rows={2} value={c.customPrompt}
                onChange={(event) => { c.customPrompt = event.currentTarget.value; }} />
            </label>
          </section>
          <section className="site-panel">
            <h3>{t.value.setup}</h3>
            {!single && (
              <>
                <div className="paper-row">
                  <strong>{e.value.scope}</strong>
                  <div className="paper-modes" role="group" aria-label={e.value.scope}>
                    {(['all', 'single'] as const).map((scope) => (
                      <button type="button" key={scope} aria-pressed={(c.fullScope ?? 'all') === scope}
                        onClick={() => { c.fullScope = scope; }}>
                        {scope === 'all' ? e.value.paper : reading ? e.value.passage : e.value.section}
                      </button>
                    ))}
                  </div>
                </div>
                {onePart && (
                  <label className="paper-row site-field">
                    {reading ? e.value.passage : e.value.section}
                    <select value={reading ? c.passageNum : c.sectionNum ?? 1} onChange={(event) => {
                      const number = Number(event.currentTarget.value);
                      if (reading) c.passageNum = number as 1 | 2 | 3;
                      else c.sectionNum = number as 1 | 2 | 3 | 4;
                    }}>
                      {(reading ? t.value.passages : t.value.sections).map((label, i) => (
                        <option key={i} value={i + 1}>{label}</option>
                      ))}
                    </select>
                  </label>
                )}
                {onePart && reading && (
                  <div className="paper-mix">
                    <div className="site-row">
                      <strong>{e.value.mix} · {c.questionTypes?.length ?? 0}/3</strong>
                      <button type="button" className="site-btn sm" onClick={() => { c.questionTypes = []; }}>
                        {e.value.resetMix}
                      </button>
                    </div>
                    <p className="site-note">{t.value.mixHint} {e.value.fullOnly}</p>
                    <div className="site-row">
                      {Object.values(readingGroups).flat().map((type) => {
                        const selected = c.questionTypes?.includes(type) ?? false;
                        return (
                          <button className="site-btn sm" key={type} type="button" aria-pressed={selected}
                            disabled={!selected && (c.questionTypes?.length ?? 0) >= 3}
                            onClick={() => toggleMix(c, type)} title={questionHint(type)}>{paperLabel(type)}</button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </>
            )}
            <div className="paper-row">
              <strong>{s.value.difficulty}</strong>
              <div className="paper-bands" role="group" aria-label={s.value.difficulty}>
                {difficulties.map((difficulty) => (
                  <button key={difficulty} type="button" className="site-btn sm" aria-pressed={c.difficulty === difficulty}
                    onClick={() => { c.difficulty = difficulty; }}>{difficulty}</button>
                ))}
              </div>
            </div>
            {reading ? (
              <>
                <label className="paper-row site-field">{s.value.topic}
                  <select value={c.topic} onChange={(event) => { c.topic = event.currentTarget.value; }}>
                    {readingTopics.map((topic) => <option key={topic} value={topic}>{paperLabel(topic)}</option>)}
                  </select>
                </label>
                {single && current === 'true_false' && (
                  <label className="paper-row site-field">{s.value.judgementMode}
                    <select value={c.judgementMode} onChange={(event) => {
                      c.judgementMode = event.currentTarget.value === 'easy' ? 'easy' : 'normal';
                    }}>
                      <option value="normal">{t.value.normal}</option>
                      <option value="easy">{t.value.easy}</option>
                    </select>
                  </label>
                )}
              </>
            ) : sections.map((number) => {
              if (single && number !== sectionForType[c.practiceType]) return null;
              if (onePart && number !== (c.sectionNum ?? 1)) return null;
              return (
                <label key={number} className="paper-row site-field">
                  {single && current === 'map' ? t.value.mapScenario : e.value.scenario} · S{number}
                  <select value={selectedScenario(c, single ? undefined : number)} onChange={(event) => {
                    if (single) c.scenario = event.currentTarget.value;
                    else c[`scenarioS${number}`] = event.currentTarget.value;
                  }}>
                    {sectionScenarios[number].map((topic) => <option key={topic} value={topic}>{paperLabel(topic)}</option>)}
                  </select>
                </label>
              );
            })}
            <ExamVocabularyConfig config={c} plans={plans.value} />
            {!valid && <p className="site-alert error" role="alert">{e.value.range.replace('{max}', reading ? '4' : '3')}</p>}
          </section>
          <footer>
            <div className="site-row">
              <button type="button" className="site-btn primary" onClick={generate.value}
                disabled={busy.value || !valid || missingVocabulary(c)}>
                <WandSparkles size={15} />{s.value.generateWorkflow}
              </button>
              <button type="button" className="site-btn" onClick={startSample.value}>
                {reading ? s.value.startReadingPractice : s.value.startListeningPractice}
              </button>
            </div>
            <p className="site-note">{e.value.sample}</p>
          </footer>
        </div>
      </div>
    );
  };
});
export default PaperOptions;
