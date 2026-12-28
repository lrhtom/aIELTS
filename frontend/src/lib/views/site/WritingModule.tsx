import * as View from '../../react/view';
import './WritingModule.css';
import { Plus, Star, Trash2, WandSparkles } from 'lucide-react';
import { apiClient } from '../../api';
import { siteText as s } from '../../i18n/site';
import { countWords } from '../../site/storage';
import { runAssessWorkflow, runGenerateExerciseWorkflow } from '../../site/workflows';
import ChartSvg from '../../components/site/ChartSvg';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import type {
  ExtendedSiteState,
  WorkflowRunMeta,
  WritingTask1Type,
  WritingTask2Type,
  WritingTaskDraft,
} from '../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingModule = View.component<ViewProps>(function WritingModule(__input) {
  const ext = View.prop(__input, 'ext');

  const t1Types: WritingTask1Type[] = [
    'line',
    'bar',
    'pie',
    'horizontal',
    'table',
    'mixed',
    'map',
    'flowchart',
    'random',
  ];
  const t2Types: WritingTask2Type[] = [
    'opinion_agree',
    'opinion_discuss',
    'opinion_advantages',
    'report',
    'mixed',
    'innovation',
    'random',
  ];
  const t2Topics = [
    'all',
    'education',
    'technology',
    'culture',
    'urbanization',
    'government',
    'environment',
    'media',
    'society',
    'abstract',
  ];

  const tab = View.state<'task1' | 'task2' | 'full' | 'drill' | 'chat' | 'lessons'>('task1');
  const drillIndex = View.state(0);
  const drillAnswer = View.state('');
  const drillRecords = View.state<{ prompt: string; answer: string }[]>([]);
  const drillPrompts = [
    'Some people argue that university education should be free for all students. State your thesis and two supporting reasons in 60–100 words.',
    'Should cities ban private cars from central shopping streets? Write a balanced topic sentence and one concrete counter-argument.',
    'Is remote work more likely to strengthen or weaken local neighbourhood economies? Give one cause-and-effect chain.',
  ];
  const chartType = View.state<WritingTask1Type>('line');
  const essayType = View.state<WritingTask2Type>('opinion_agree');
  const topic = View.state('environment');
  const selectedDraftId = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');

  const filteredDrafts = View.computed(() => {
    if (tab.value === 'task1') return ext.value.writingDrafts.filter((d) => d.taskKind === 'task1');
    if (tab.value === 'task2') return ext.value.writingDrafts.filter((d) => d.taskKind === 'task2');
    if (tab.value === 'full')
      return ext.value.writingDrafts.filter((d) => d.taskKind === 'full_t1' || d.taskKind === 'full_t2');
    if (tab.value === 'chat')
      return ext.value.writingDrafts.filter((d) => d.taskKind === 'chat' || d.taskKind === 'opinion_drill');
    return [];
  });
  const activeDraft = View.computed(
    () => filteredDrafts.value.find((d) => d.id === selectedDraftId.value) ?? filteredDrafts.value[0] ?? null,
  );
  const words = View.computed(() => (activeDraft.value ? countWords(activeDraft.value.response) : 0));

  function createDraft(kind: WritingTaskDraft['taskKind']) {
    const isT1 = kind === 'task1' || kind === 'full_t1';
    const draft: WritingTaskDraft = {
      id: crypto.randomUUID(),
      taskKind: kind,
      subType: isT1 ? chartType.value : essayType.value,
      topic: topic.value,
      prompt: isT1
        ? `Summarise the key features of this ${chartType.value} task about ${topic.value}. Write at least 150 words.`
        : `Write an IELTS Task 2 essay (${essayType.value.replaceAll('_', ' ')}) on ${topic.value}. Write at least 250 words.`,
      chartLabels: isT1 ? ['2015', '2020', '2025'] : undefined,
      chartSeries:
        isT1 && ['line', 'bar', 'pie', 'horizontal'].includes(chartType.value)
          ? [
              { label: 'Group A', values: [42, 55, 68] },
              { label: 'Group B', values: [58, 45, 32] },
            ]
          : undefined,
      flowchartSteps:
        chartType.value === 'flowchart'
          ? ['Collect raw input', 'Clean & sort', 'Thermal process', 'Quality check', 'Package']
          : undefined,
      response: '',
      updatedAt: Date.now(),
      submittedAt: null,
      feedback: '',
      source: 'local',
    };
    ext.value.writingDrafts.unshift(draft);
    selectedDraftId.value = draft.id;
  }

  function createFullSet() {
    createDraft('full_t2');
    createDraft('full_t1');
  }

  async function assessActive() {
    if (!activeDraft.value || busy.value || !activeDraft.value.response.trim()) return;
    busy.value = true;
    errorMsg.value = '';
    const controller = new AbortController();
    const res = await runAssessWorkflow(
      'writing',
      { prompt: activeDraft.value.prompt, table: activeDraft.value.table },
      activeDraft.value.response,
      apiClient.getCsrfToken(),
      controller.signal,
      (m) => (wfMeta.value = m),
      ext.value.aiRetryLimit,
    );
    busy.value = false;
    if (res.ok && res.data) {
      activeDraft.value.feedback = res.data;
      activeDraft.value.submittedAt = Date.now();
    } else {
      errorMsg.value = s.value.wfUnavailable;
    }
  }

  async function generateLesson() {
    if (busy.value) return;
    busy.value = true;
    errorMsg.value = '';
    const controller = new AbortController();
    const res = await runGenerateExerciseWorkflow(
      'writing',
      `lesson:${essayType.value}:${topic.value}`,
      { mode: 'ai_teacher', essayType: essayType.value, topic: topic.value },
      apiClient.getCsrfToken(),
      controller.signal,
      (m) => (wfMeta.value = m),
      ext.value.aiRetryLimit,
    );
    busy.value = false;
    if (res.ok && res.data) {
      ext.value.writingLessons.unshift({
        id: crypto.randomUUID(),
        kind: 'task2',
        title: `${topic.value} · ${essayType.value}`,
        subType: essayType.value,
        outline: [res.data.prompt],
        keyVocabulary: [],
        sampleParagraph: res.data.passage ?? '',
        favorite: false,
        createdAt: Date.now(),
        source: 'workflow',
      });
    } else {
      errorMsg.value = s.value.wfUnavailable;
    }
  }
  return () => {
    const visibleActiveDraft = activeDraft.value;
    return (
      <section className={View.classes('site-page', 'view-writingmodule')}>
        <div className={View.classes('site-head', 'view-writingmodule')}>
          <div className="view-writingmodule">
            <h1 className="view-writingmodule">{s.value.writing}</h1>
            <p className="view-writingmodule">{s.value.writingSubtitle}</p>
          </div>
          <span className={View.classes('site-pill blue', 'view-writingmodule')}>{s.value.workflowTag}</span>
        </div>
        <div className={View.classes('site-tabs', 'view-writingmodule')}>
          <button
            aria-pressed={tab.value === 'task1'}
            onClick={() => {
              tab.value = 'task1';
              selectedDraftId.value = '';
            }}
            className={View.classes('site-tab', 'view-writingmodule')}
          >
            {s.value.tabTask1}
          </button>
          <button
            aria-pressed={tab.value === 'task2'}
            onClick={() => {
              tab.value = 'task2';
              selectedDraftId.value = '';
            }}
            className={View.classes('site-tab', 'view-writingmodule')}
          >
            {s.value.tabTask2}
          </button>
          <button
            aria-pressed={tab.value === 'full'}
            onClick={() => {
              tab.value = 'full';
              selectedDraftId.value = '';
            }}
            className={View.classes('site-tab', 'view-writingmodule')}
          >
            {s.value.tabFullSet}
          </button>
          <button
            aria-pressed={tab.value === 'drill'}
            onClick={() => {
              tab.value = 'drill';
            }}
            className={View.classes('site-tab', 'view-writingmodule')}
          >
            {'Opinion Drill'}
          </button>
          <button
            aria-pressed={tab.value === 'chat'}
            onClick={() => {
              tab.value = 'chat';
              selectedDraftId.value = '';
            }}
            className={View.classes('site-tab', 'view-writingmodule')}
          >
            {s.value.tabChat}
          </button>
          <button
            aria-pressed={tab.value === 'lessons'}
            onClick={() => (tab.value = 'lessons')}
            className={View.classes('site-tab', 'view-writingmodule')}
          >
            {s.value.tabLessons}
          </button>
        </div>
        {errorMsg.value ? (
          <div role="alert" className={View.classes('site-alert error', 'view-writingmodule')}>
            {errorMsg.value}
          </div>
        ) : null}
        <WorkflowPipelineBar meta={wfMeta.value} />
        {tab.value === 'drill' ? (
          <div
            className={View.classes('site-panel', 'view-writingmodule')}
            style={View.style('display:grid;gap:12px;')}
          >
            <div
              className={View.classes('site-row', 'view-writingmodule')}
              style={View.style('justify-content:space-between;')}
            >
              <strong className="view-writingmodule">
                {'Opinion Drill · '}
                {Math.min(drillIndex.value + 1, drillPrompts.length)}
                {' / '}
                {drillPrompts.length}
              </strong>
              <span className={View.classes('site-pill blue', 'view-writingmodule')}>
                {drillRecords.value.length}
                {' saved'}
              </span>
            </div>
            {drillIndex.value < drillPrompts.length ? (
              <>
                <p className="view-writingmodule" style={View.style('font-size:15px;line-height:1.7;')}>
                  {drillPrompts[drillIndex.value]}
                </p>
                <textarea
                  rows={5}
                  placeholder="Write your concise thesis and supporting idea..."
                  className={View.classes('editor', 'view-writingmodule')}
                  value={drillAnswer.value ?? ''}
                  onInput={(__event) => {
                    drillAnswer.value = View.inputValue(__event.currentTarget, drillAnswer.value);
                  }}
                />
                <div className={View.classes('site-row', 'view-writingmodule')}>
                  <button
                    disabled={!drillAnswer.value.trim()}
                    onClick={() => {
                      drillRecords.value.push({
                        prompt: drillPrompts[drillIndex.value]!,
                        answer: drillAnswer.value.trim(),
                      });
                      drillAnswer.value = '';
                      drillIndex.value += 1;
                    }}
                    className={View.classes('site-btn primary sm', 'view-writingmodule')}
                  >
                    {'Save & Next'}
                  </button>
                  <span className={View.classes('site-note', 'view-writingmodule')}>
                    {countWords(drillAnswer.value)} {s.value.wordCounter}
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className={View.classes('site-list', 'view-writingmodule')}>
                  {View.items(drillRecords.value).map((rec, ri) => (
                    <View.Fragment key={View.keyFor(ri)}>
                      {
                        <div
                          className={View.classes('site-list-row', 'view-writingmodule')}
                          style={View.style('display:grid;gap:4px;')}
                        >
                          <strong className="view-writingmodule">
                            {'#'}
                            {ri + 1}
                            {' · '}
                            {rec.prompt}
                          </strong>
                          <p
                            className={View.classes('site-note', 'view-writingmodule')}
                            style={View.style('white-space:pre-wrap;')}
                          >
                            {rec.answer}
                          </p>
                        </div>
                      }
                    </View.Fragment>
                  ))}
                </div>
                <div className="view-writingmodule">
                  <button
                    onClick={() => {
                      drillIndex.value = 0;
                      drillRecords.value = [];
                      drillAnswer.value = '';
                    }}
                    className={View.classes('site-btn sm', 'view-writingmodule')}
                  >
                    {'Restart Drill'}
                  </button>
                </div>
              </>
            )}
          </div>
        ) : (
          <>
            {tab.value === 'lessons' ? (
              <>
                <div className={View.classes('site-alert info', 'view-writingmodule')}>{s.value.lessonScopeNote}</div>
                <div
                  className={View.classes('site-row', 'view-writingmodule')}
                  style={View.style('margin-bottom: 14px;')}
                >
                  <select
                    className={View.classes('sel', 'view-writingmodule')}
                    value={essayType.value ?? ''}
                    onChange={(__event) => {
                      essayType.value = View.inputValue(__event.currentTarget, essayType.value);
                    }}
                  >
                    {View.items(t2Types).map((t, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <option value={t} className="view-writingmodule">
                            {t.replaceAll('_', ' ')}
                          </option>
                        }
                      </View.Fragment>
                    ))}
                  </select>
                  <select
                    className={View.classes('sel', 'view-writingmodule')}
                    value={topic.value ?? ''}
                    onChange={(__event) => {
                      topic.value = View.inputValue(__event.currentTarget, topic.value);
                    }}
                  >
                    {View.items(t2Topics).map((tp, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <option value={tp} className="view-writingmodule">
                            {tp}
                          </option>
                        }
                      </View.Fragment>
                    ))}
                  </select>
                  <button
                    disabled={busy.value}
                    onClick={generateLesson}
                    className={View.classes('site-btn primary sm', 'view-writingmodule')}
                  >
                    <WandSparkles size={14} />
                    {s.value.generateLesson}
                  </button>
                </div>
                <div className={View.classes('site-list', 'view-writingmodule')}>
                  {View.items(ext.value.writingLessons).map((lesson, __index) => (
                    <View.Fragment key={View.keyFor(lesson.id)}>
                      {
                        <article
                          className={View.classes('site-panel', 'view-writingmodule')}
                          style={View.style('margin-bottom:12px;display:grid;gap:10px;')}
                        >
                          <div
                            className={View.classes('site-row', 'view-writingmodule')}
                            style={View.style('justify-content:space-between;')}
                          >
                            <strong className="view-writingmodule">{lesson.title}</strong>
                            <button
                              onClick={() => (lesson.favorite = !lesson.favorite)}
                              className={View.classes('site-btn sm', 'view-writingmodule')}
                            >
                              <Star
                                size={13}
                                fill={lesson.favorite ? '#d97706' : 'none'}
                                color={lesson.favorite ? '#d97706' : 'currentColor'}
                              />
                            </button>
                          </div>
                          <div className="view-writingmodule">
                            <strong className="view-writingmodule" style={View.style('font-size:13px;')}>
                              {s.value.outline}
                            </strong>
                            <ol
                              className="view-writingmodule"
                              style={View.style(
                                'padding-left:18px;list-style:decimal;font-size:13.5px;margin-top:4px;',
                              )}
                            >
                              {View.items(lesson.outline).map((step, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {<li className="view-writingmodule">{step}</li>}
                                </View.Fragment>
                              ))}
                            </ol>
                          </div>
                          {lesson.keyVocabulary.length ? (
                            <div className={View.classes('site-row', 'view-writingmodule')}>
                              {View.items(lesson.keyVocabulary).map((kv, __index) => (
                                <View.Fragment key={View.keyFor(__index)}>
                                  {
                                    <span className={View.classes('site-pill blue', 'view-writingmodule')}>
                                      {kv.term}
                                      {' — '}
                                      {kv.note}
                                    </span>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                          ) : null}
                          {lesson.sampleParagraph ? (
                            <p className={View.classes('sample-p', 'view-writingmodule')}>{lesson.sampleParagraph}</p>
                          ) : null}
                        </article>
                      }
                    </View.Fragment>
                  ))}
                </div>
              </>
            ) : (
              <>
                <div
                  className={View.classes('site-row', 'view-writingmodule')}
                  style={View.style('margin-bottom: 14px;')}
                >
                  {tab.value === 'task1' ? (
                    <>
                      <select
                        aria-label={s.value.chartType}
                        className={View.classes('sel', 'view-writingmodule')}
                        value={chartType.value ?? ''}
                        onChange={(__event) => {
                          chartType.value = View.inputValue(__event.currentTarget, chartType.value);
                        }}
                      >
                        {View.items(t1Types).map((ct, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <option value={ct} className="view-writingmodule">
                                {ct}
                              </option>
                            }
                          </View.Fragment>
                        ))}
                      </select>
                      <button
                        onClick={() => createDraft('task1')}
                        className={View.classes('site-btn primary sm', 'view-writingmodule')}
                      >
                        <Plus size={14} />
                        {s.value.createDraft}
                      </button>
                    </>
                  ) : (
                    <>
                      {tab.value === 'task2' ? (
                        <>
                          <select
                            aria-label={s.value.essayType}
                            className={View.classes('sel', 'view-writingmodule')}
                            value={essayType.value ?? ''}
                            onChange={(__event) => {
                              essayType.value = View.inputValue(__event.currentTarget, essayType.value);
                            }}
                          >
                            {View.items(t2Types).map((et, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <option value={et} className="view-writingmodule">
                                    {et.replaceAll('_', ' ')}
                                  </option>
                                }
                              </View.Fragment>
                            ))}
                          </select>
                          <select
                            aria-label={s.value.topic}
                            className={View.classes('sel', 'view-writingmodule')}
                            value={topic.value ?? ''}
                            onChange={(__event) => {
                              topic.value = View.inputValue(__event.currentTarget, topic.value);
                            }}
                          >
                            {View.items(t2Topics).map((tp, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <option value={tp} className="view-writingmodule">
                                    {tp}
                                  </option>
                                }
                              </View.Fragment>
                            ))}
                          </select>
                          <button
                            onClick={() => createDraft('task2')}
                            className={View.classes('site-btn primary sm', 'view-writingmodule')}
                          >
                            <Plus size={14} />
                            {s.value.createDraft}
                          </button>
                        </>
                      ) : (
                        <>
                          {tab.value === 'full' ? (
                            <button
                              onClick={createFullSet}
                              className={View.classes('site-btn primary sm', 'view-writingmodule')}
                            >
                              <Plus size={14} />
                              {s.value.tabFullSet}
                            </button>
                          ) : (
                            <button
                              onClick={() => createDraft('chat')}
                              className={View.classes('site-btn primary sm', 'view-writingmodule')}
                            >
                              <Plus size={14} />
                              {s.value.createDraft}
                            </button>
                          )}
                        </>
                      )}
                    </>
                  )}
                </div>
                <div className={View.classes('layout-2', 'view-writingmodule')}>
                  <div className={View.classes('site-list', 'view-writingmodule')}>
                    {View.items(filteredDrafts.value).length ? (
                      View.items(filteredDrafts.value).map((d, __index) => (
                        <View.Fragment key={View.keyFor(d.id)}>
                          {
                            <button
                              onClick={() => (selectedDraftId.value = d.id)}
                              className={View.classes(
                                'draft-item',
                                visibleActiveDraft?.id === d.id && 'selected',
                                'view-writingmodule',
                              )}
                            >
                              <strong className="view-writingmodule">{d.topic || d.subType}</strong>
                              <small className="view-writingmodule">
                                {d.subType}
                                {' · '}
                                {countWords(d.response)} {s.value.wordCounter}
                              </small>
                            </button>
                          }
                        </View.Fragment>
                      ))
                    ) : (
                      <div className={View.classes('site-empty', 'view-writingmodule')}>{s.value.noData}</div>
                    )}
                  </div>
                  {visibleActiveDraft ? (
                    <div
                      className={View.classes('site-panel', 'view-writingmodule')}
                      style={View.style('display:grid;gap:12px;')}
                    >
                      <div
                        className={View.classes('site-row', 'view-writingmodule')}
                        style={View.style('justify-content:space-between;')}
                      >
                        <span className={View.classes('site-pill blue', 'view-writingmodule')}>
                          {visibleActiveDraft.taskKind}
                          {' · '}
                          {visibleActiveDraft.subType}
                        </span>
                        <button
                          aria-label={s.value.delete}
                          onClick={() => {
                            if (!confirm(s.value.confirmDelete)) return;
                            ext.value.writingDrafts = ext.value.writingDrafts.filter(
                              (x) => x.id !== visibleActiveDraft?.id,
                            );
                            selectedDraftId.value = '';
                          }}
                          className={View.classes('site-btn danger sm', 'view-writingmodule')}
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                      <p className="view-writingmodule" style={View.style('font-size:14.5px;line-height:1.7;')}>
                        {visibleActiveDraft.prompt}
                      </p>
                      {visibleActiveDraft.subType === 'map' ? (
                        <ChartSvg type="map" labels={[]} series={[]} />
                      ) : (
                        <>
                          {visibleActiveDraft.chartLabels && visibleActiveDraft.chartSeries ? (
                            <ChartSvg
                              type={visibleActiveDraft.subType}
                              labels={visibleActiveDraft.chartLabels}
                              series={visibleActiveDraft.chartSeries}
                            />
                          ) : null}
                        </>
                      )}
                      {visibleActiveDraft.flowchartSteps ? (
                        <div className={View.classes('site-row', 'view-writingmodule')}>
                          {View.items(visibleActiveDraft.flowchartSteps).map((step, idx) => (
                            <View.Fragment key={View.keyFor(idx)}>
                              {
                                <span className={View.classes('site-pill blue', 'view-writingmodule')}>
                                  {idx + 1}
                                  {'. '}
                                  {step}
                                </span>
                              }
                            </View.Fragment>
                          ))}
                        </div>
                      ) : null}
                      {visibleActiveDraft.table ? (
                        <div className={View.classes('site-table-wrap', 'view-writingmodule')}>
                          <table className={View.classes('site-table', 'view-writingmodule')}>
                            <tbody className="view-writingmodule">
                              {View.items(visibleActiveDraft.table).map((row, ri) => (
                                <View.Fragment key={View.keyFor(ri)}>
                                  {
                                    <tr className="view-writingmodule">
                                      {View.items(row).map((cell, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {
                                            <>
                                              {ri === 0 ? (
                                                <th className="view-writingmodule">{cell}</th>
                                              ) : (
                                                <td className="view-writingmodule">{cell}</td>
                                              )}
                                            </>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </tr>
                                  }
                                </View.Fragment>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ) : null}
                      <textarea
                        rows={10}
                        onInput={(__event) => {
                          visibleActiveDraft.response = View.inputValue(
                            __event.currentTarget,
                            visibleActiveDraft.response,
                          );
                          (() => {
                            visibleActiveDraft.updatedAt = Date.now();
                          })?.();
                        }}
                        placeholder="Write your essay here..."
                        className={View.classes('editor', 'view-writingmodule')}
                        value={visibleActiveDraft.response ?? ''}
                      />
                      <div
                        className={View.classes('site-row', 'view-writingmodule')}
                        style={View.style('justify-content:space-between;')}
                      >
                        <span className={View.classes('site-note', 'view-writingmodule')}>
                          {words.value} {s.value.wordCounter}
                          {' · '}
                          {visibleActiveDraft.taskKind.includes('t1') || visibleActiveDraft.taskKind === 'task1'
                            ? s.value.minWords150
                            : s.value.minWords250}
                        </span>
                        <div className={View.classes('site-row', 'view-writingmodule')}>
                          <a href="/writing/full" className={View.classes('site-btn sm', 'view-writingmodule')}>
                            {'Full Set Hub'}
                          </a>
                          <a
                            href={`/writing/correction?id=${encodeURIComponent(visibleActiveDraft.id)}`}
                            className={View.classes('site-btn sm', 'view-writingmodule')}
                          >
                            {'Correction Page'}
                          </a>
                          <button
                            disabled={busy.value || !visibleActiveDraft.response.trim()}
                            onClick={assessActive}
                            className={View.classes('site-btn primary sm', 'view-writingmodule')}
                          >
                            {s.value.requestAssess}
                          </button>
                        </div>
                      </div>
                      {visibleActiveDraft.feedback ? (
                        <div
                          className={View.classes('site-alert info', 'view-writingmodule')}
                          style={View.style('white-space:pre-wrap;')}
                        >
                          {visibleActiveDraft.feedback}
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </>
        )}
      </section>
    );
  };
});
export default WritingModule;
