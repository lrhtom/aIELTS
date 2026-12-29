import { assetText } from '../../i18n/assetHistory';
import ProfileControls, { backgrounds, profileBackground } from '../../components/site/ProfileControls';
import PracticeInsights, { SyncMessage } from '../../components/site/PracticeInsights';
import { practiceResults } from '../../site/platformStats';
import { platformText as t } from '../../i18n/platform';
import * as View from '../../react/view';
import ModelsPanel from '../../components/site/ModelsPanel';
import { authStore } from '../../auth';
import FeedbackPanel from '../../components/site/FeedbackPanel';
import { siteText as s } from '../../i18n/site';
import { countWords } from '../../site/storage';
import { isDueToday } from '../../site/fsrs';
import { bankEntries, skills, type Study } from '../teacher/study';
import { currentPart } from '../teacher/exams';
import type { ExtendedSiteState } from '../../site/types';
type ViewProps = {
  initialTab?: 'insights' | 'profile' | 'models' | 'feedback';
  study: Study;
  ext: ExtendedSiteState;
};
const PlatformToolsPage = View.component<ViewProps>(function PlatformToolsPage(__input) {
  const initialTab = View.prop(__input, 'initialTab', () => 'profile' as const);
  const study = View.prop(__input, 'study');
  const ext = View.prop(__input, 'ext');

  const tab = View.state<'insights' | 'profile' | 'models' | 'feedback'>(initialTab.value);

  View.watch(() => {
    tab.value = initialTab.value;
  });

  const statusMsg = View.state('');
  const entries = View.computed(() => bankEntries(study.value));
  const results = View.computed(() => practiceResults(study.value, ext.value));
  const doneCount = View.computed(() => results.value.filter((e) => e.done).length);
  const examDone = View.computed(() => study.value.exams.filter((e) => !currentPart(e)).length);
  const totalWords = View.computed(
    () =>
      ext.value.writingDrafts.reduce((sum, d) => sum + countWords(d.response), 0) +
      entries.value.filter((e) => e.skill === 'writing').reduce((sum, e) => sum + countWords(e.attempt.response), 0),
  );
  const vocabDue = View.computed(
    () =>
      ext.value.plans.reduce((s, p) => s + p.words.filter((w) => isDueToday(w.fsrs)).length, 0) +
      ext.value.customDecks.reduce((s, d) => s + d.cards.filter((c) => isDueToday(c.fsrs)).length, 0),
  );
  return () => (
    <section className="site-page">
      <div className="site-head">
        <div>
          <h1>
            {tab.value === 'insights'
              ? s.value.insights
              : tab.value === 'profile'
                ? s.value.profile
                : tab.value === 'models'
                  ? s.value.models
                  : s.value.feedback}
          </h1>
          <p>
            {tab.value === 'insights' ? (
              <SyncMessage />
            ) : tab.value === 'profile' ? (
              s.value.profileSubtitle
            ) : tab.value === 'models' ? (
              s.value.modelsSubtitle
            ) : (
              s.value.feedbackSubtitle
            )}
          </p>
        </div>
      </div>
      <div className="site-tabs">
        <button aria-pressed={tab.value === 'insights'} onClick={() => (tab.value = 'insights')} className="site-tab">
          {s.value.insights}
        </button>
        <button aria-pressed={tab.value === 'profile'} onClick={() => (tab.value = 'profile')} className="site-tab">
          {s.value.profile}
        </button>
        <button aria-pressed={tab.value === 'models'} onClick={() => (tab.value = 'models')} className="site-tab">
          {s.value.models}
        </button>
        <button aria-pressed={tab.value === 'feedback'} onClick={() => (tab.value = 'feedback')} className="site-tab">
          {s.value.feedback}
        </button>
      </div>
      {statusMsg.value && tab.value !== 'feedback' && tab.value !== 'models' ? (
        <div role="status" className="site-alert info">
          <SyncMessage />
        </div>
      ) : null}
      {tab.value === 'insights' ? (
        <>
          <div className="site-stat-bar">
            <div className="site-stat">
              <span>{s.value.completedCount}</span>
              <strong>{doneCount.value}</strong>
            </div>
            <div className="site-stat">
              <span>{s.value.mock}</span>
              <strong>{examDone.value}</strong>
            </div>
            <div className="site-stat">
              <span>{s.value.dueWords}</span>
              <strong>{vocabDue.value}</strong>
            </div>
            <div className="site-stat">
              <span>
                {s.value.writing} {s.value.wordCounter}
              </span>
              <strong>{totalWords.value}</strong>
            </div>
          </div>
          <div className="site-section">
            <h2>{s.value.groupPractice}</h2>
            <div className="site-list">
              {View.items(skills).map((skill, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {(() => {
                    const total = results.value.filter((e) => e.skill === skill).length;
                    const done = results.value.filter((e) => e.skill === skill && e.done).length;
                    return (
                      <div className="site-list-row">
                        <span style={View.style('width:90px;')}>
                          <strong>{s.value[skill]}</strong>
                        </span>
                        <progress
                          max={Math.max(1, total)}
                          value={done}
                          style={View.style('flex:1;height:7px;accent-color:#2563d9;')}
                        />
                        <span className="site-note">
                          {done}
                          {' / '}
                          {total}
                        </span>
                      </div>
                    );
                  })()}
                </View.Fragment>
              ))}
            </div>
          </div>
          <PracticeInsights results={results.value} plans={ext.value.plans} exams={study.value.exams} />
        </>
      ) : (
        <>
          {tab.value === 'profile' ? (
            <>
              <div className="site-row">
                <a className="site-btn" href="/assets">{s.value.assets}</a>
                <a className="site-btn" href="/assets?panel=calendar">{assetText.value.calendar}</a>
                <a className="site-btn" href="/assets?panel=backpack">{assetText.value.backpack}</a>
                <a className="site-btn" href="/assets?panel=ledger">{s.value.txHistory}</a>
              </div>
              <div className="site-panel" style={View.style('display:grid;gap:14px;')}>
                <div className="site-grid-2">
                  <label className="site-field">
                    <span>{s.value.displayName}</span>
                    <input
                      maxLength={40}
                      value={ext.value.goals.displayName ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.displayName = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.displayName,
                        );
                      }}
                    />
                  </label>
                  <label className="site-field">
                    <span>{s.value.examDate}</span>
                    <input
                      type="date"
                      value={ext.value.goals.examDate ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.examDate = View.inputValue(__event.currentTarget, ext.value.goals.examDate);
                      }}
                    />
                  </label>
                  <label className="site-field">
                    <span>{s.value.targetOverall}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="4"
                      max="9"
                      value={ext.value.goals.targetOverall ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.targetOverall = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.targetOverall,
                        );
                      }}
                    />
                  </label>
                  <label className="site-field">
                    <span>{s.value.dailyMinutes}</span>
                    <input
                      type="number"
                      step="10"
                      min="10"
                      max="480"
                      value={ext.value.goals.dailyMinutes ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.dailyMinutes = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.dailyMinutes,
                        );
                      }}
                    />
                  </label>
                </div>
                <div className="site-grid-4">
                  <label className="site-field">
                    <span>{s.value.listening}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="4"
                      max="9"
                      value={ext.value.goals.targetListening ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.targetListening = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.targetListening,
                        );
                      }}
                    />
                  </label>
                  <label className="site-field">
                    <span>{s.value.reading}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="4"
                      max="9"
                      value={ext.value.goals.targetReading ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.targetReading = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.targetReading,
                        );
                      }}
                    />
                  </label>
                  <label className="site-field">
                    <span>{s.value.writing}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="4"
                      max="9"
                      value={ext.value.goals.targetWriting ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.targetWriting = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.targetWriting,
                        );
                      }}
                    />
                  </label>
                  <label className="site-field">
                    <span>{s.value.speaking}</span>
                    <input
                      type="number"
                      step="0.5"
                      min="4"
                      max="9"
                      value={ext.value.goals.targetSpeaking ?? ''}
                      onInput={(__event) => {
                        ext.value.goals.targetSpeaking = View.inputValue(
                          __event.currentTarget,
                          ext.value.goals.targetSpeaking,
                        );
                      }}
                    />
                  </label>
                </div>
                <div className="site-row">
                  <label className="site-field" style={View.style('width:200px;')}>
                    <span>{t.value.background}</span>
                    <select
                      style={{
                        background: profileBackground(ext.value.goals.backgroundStyle),
                      }}
                      value={
                        backgrounds.includes(ext.value.goals.backgroundStyle)
                          ? ext.value.goals.backgroundStyle
                          : 'clean'
                      }
                      onChange={(e) =>
                        Object.assign(ext.value.goals, {
                          backgroundStyle: e.currentTarget.value,
                        })
                      }
                    >
                      {backgrounds.map((value, i) => (
                        <option key={value} value={value}>
                          {t.value.presets[i]}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button
                    onClick={() => (statusMsg.value = s.value.saved)}
                    className="site-btn primary sm"
                    style={View.style('margin-top:20px;')}
                  >
                    {s.value.saveGoals}
                  </button>
                  <button
                    onClick={() => {
                      const blob = new Blob([JSON.stringify({ study: study.value, ext: ext.value }, null, 2)], {
                        type: 'application/json',
                      });
                      const url = URL.createObjectURL(blob);
                      const a = document.createElement('a');
                      a.href = url;
                      a.download = 'aielts-local-backup.json';
                      a.click();
                      URL.revokeObjectURL(url);
                    }}
                    className="site-btn sm"
                    style={View.style('margin-top:20px;')}
                  >
                    {s.value.exportJson}
                  </button>
                </div>
              </div>
              <ProfileControls goals={ext.value.goals} />
              <div className="site-section">
                <h2>{s.value.manualTitle}</h2>
                <p className="site-note">{s.value.manualBody}</p>
              </div>
            </>
          ) : (
            <>
              {tab.value === 'models' ? (
                <>
                  {!authStore.value.initialized || authStore.value.loading ? (
                    <div role="status" className="site-empty">
                      {s.value.loading}
                    </div>
                  ) : (
                    <>
                      {authStore.value.authenticated && authStore.value.user ? (
                        <View.Fragment key={View.keyFor(authStore.value.user.id)}>
                          {<ModelsPanel owner={authStore.value.user.id} ext={ext.value} />}
                        </View.Fragment>
                      ) : (
                        <>
                          {!authStore.value.user && !authStore.value.authenticated && !authStore.value.error ? (
                            <ModelsPanel owner={null} ext={ext.value} />
                          ) : (
                            <div role="alert" className="site-alert error">
                              {s.value.failed}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              ) : (
                <>
                  {!authStore.value.initialized || authStore.value.loading ? (
                    <div role="status" className="site-empty">
                      {s.value.loading}
                    </div>
                  ) : (
                    <>
                      {authStore.value.authenticated && authStore.value.user ? (
                        <View.Fragment key={View.keyFor(authStore.value.user.id)}>
                          {<FeedbackPanel owner={authStore.value.user.id} />}
                        </View.Fragment>
                      ) : (
                        <>
                          {!authStore.value.authenticated && !authStore.value.user && !authStore.value.error ? (
                            <FeedbackPanel owner={null} demo={ext.value} />
                          ) : (
                            <div role="alert" className="site-alert error">
                              {s.value.failed}
                            </div>
                          )}
                        </>
                      )}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
});
export default PlatformToolsPage;
