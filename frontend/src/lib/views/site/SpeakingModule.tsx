import { recordAssessment } from '../../site/assessmentHistory';
import * as View from '../../react/view';
import './SpeakingModule.css';
import { onDestroy, onMount, tick } from '../../react/view';
import { loadTopics, selectPrompts, type Topic } from '../../site/catalog';
import { ArrowLeft, Plus, Trash2 } from 'lucide-react';
import { apiClient } from '../../api';
import { authStore } from '../../auth';
import { practiceWords } from '../../site/planPractice';
import { todayIsoDate } from '../../site/storage';
import { createOralRun, generateInterview, generationSlot } from '../../site/speakingWorkflow';
import { oralOptions as o, optionLabel } from '../../i18n/SpeakingOptions';
import { siteText as s } from '../../i18n/site';
import { navigate, routeStore } from '../../router';
import { examText as t } from '../../i18n/SpeakingMock';
import { speakingPractice as p } from '../../i18n/SpeakingPractice';
import SpeakingConversation from './pages/SpeakingConversation';
import { assessOral, assessmentInput, applyFollowUp, followUpTarget, targetList, checkScenario, scenarioValid, oralConfig, partAt, currentPrompt, answersFor, type PartSession } from './pages/SpeakingSession';
import { runGenerateExerciseWorkflow } from '../../site/workflows';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import type {
  ExtendedSiteState,
  SpeakingMode,
  SpeakingPart,
  SpeakingSessionRecord,
  WorkflowRunMeta,
} from '../../site/types';
type ViewProps = { ext: ExtendedSiteState; viewMode?: 'config' | 'chat' };
const SpeakingModule = View.component<ViewProps>(function SpeakingModule(__input) {
  const ext = View.prop(__input, 'ext');
  const viewMode = View.prop(__input, 'viewMode', () => 'config' as const);

  const modifierPool: { key: string; subs: string[] }[] = [
    { key: 'accent', subs: ['brummie', 'eastmidlands', 'scouse', 'geordie', 'cockney'] },
    { key: 'crosstalk', subs: ['fast', 'interrupt', 'overlap'] },
    { key: 'noise', subs: ['pub', 'canteen', 'office', 'street'] },
    { key: 'audioquality', subs: ['phone', 'muffled', 'radio'] },
    { key: 'smalltalk', subs: [] },
  ];

  const generated = View.state(false);
  const automatic = View.state(false);
  const customTopic = View.state('');
  const stage = View.state('');
  const completed = View.state<string[]>([]);
  let pending: ReturnType<typeof createOralRun> | undefined;

  const query = View.computed(() => routeStore.value.query);
  const mode = View.state<SpeakingMode>('exam');
  const part = View.state<SpeakingPart>('part1');
  const scenario = View.state('Airport check-in delay');
  const showSubtitles = View.state(true);
  const voiceOnly = View.state(false);
  const modifiers = View.state<Record<string, string[]>>({});
  const topics = View.rawState<Topic[]>([]);
  const topicId = View.state(0);
  const available = View.computed(() =>
    topics.value.filter((t) => (part.value === 'full' ? t.part === 2 : part.value === 'part' + t.part)),
  );

  onMount(() => {
    if (viewMode.value === 'config')
      loadTopics()
        .then((data) => {
          topics.value = data;
        })
        .catch(() => {
          errorMsg.value = s.value.loadFailed;
        });
  });
  const vocabulary = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');
  let request: AbortController | undefined;
  const selectedId = View.computed(() => query.value.bankId ?? query.value.id);
  const active = View.computed(() =>
    selectedId.value === undefined
      ? ext.value.speakingSessions[0]
      : ext.value.speakingSessions.find((item) => item.id === selectedId.value),
  );
  const backTarget = View.computed(() => {
    if (query.value.mockId)
      return { href: `/mock/${encodeURIComponent(query.value.mockId)}`, label: s.value.backToMock };
    if (query.value.bankId) return { href: '/practice/ai/bank?skill=speaking', label: s.value.backToBank };
    return { href: '/speaking', label: s.value.backToConfig };
  });

  function toggleModifierSub(key: string, sub: string) {
    const current = modifiers.value[key] ?? [];
    const next = current.includes(sub) ? current.filter((x) => x !== sub) : [...current, sub];
    modifiers.value = { ...modifiers.value, [key]: next };
  }

  function toggleModifier(key: string) {
    if (key in modifiers.value) {
      const next = { ...modifiers.value };
      delete next[key];
      modifiers.value = next;
    } else {
      modifiers.value = { ...modifiers.value, [key]: [] };
    }
  }

  async function createSession() {
    if (busy.value) return;
    errorMsg.value = '';
    let opening = '';
    let generatedSet: Awaited<ReturnType<typeof generateInterview>> | undefined;
    const owner = authStore.value.user?.id;
    const targetWords = targetList(vocabulary.value);
    if (mode.value === 'exam' && generated.value) {
      if (!owner) { errorMsg.value = o.value.login; return; }
      busy.value = true;
      request = new AbortController();
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(300000)]);
      const input = { part: part.value, topic: customTopic.value.trim(), targetWords };
      const job = pending = createOralRun(owner, input, pending);
      try {
        generatedSet = await generateInterview(input, job, signal, (meta) => wfMeta.value = meta, (step) => {
          stage.value = step;
          completed.value = Object.keys(job.parts);
        });
        signal.throwIfAborted();
        if (authStore.value.user?.id !== owner) return;
        generationSlot(owner, true);
        pending = undefined;
      } catch {
        if (!request.signal.aborted) errorMsg.value = t.value.failure;
        return;
      } finally {
        completed.value = pending ? Object.keys(job.parts) : [];
        busy.value = false;
        stage.value = '';
      }
    }
    if (mode.value === 'scenario') {
      const description = scenario.value.trim();
      if (!scenarioValid(description)) { errorMsg.value=p.value.invalid; return; }
      busy.value = true;
      request = new AbortController();
      const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
      try {
        const result = await checkScenario(description,View.snapshot(modifiers.value),apiClient.getCsrfToken(),signal,meta=>wfMeta.value=meta);
        signal.throwIfAborted();
        if (mode.value !== 'scenario' || scenario.value.trim() !== description) return;
        if (!result.data?.allowed) { errorMsg.value=result.data?.message || p.value.checkFailed; return; }
        opening=result.data.message;
      } catch {
        if (!request.signal.aborted) errorMsg.value=p.value.checkFailed;
        return;
      } finally { busy.value=false; }
    }
    const prompts =
      mode.value === 'scenario'
        ? [opening]
        : mode.value === 'exam'
          ? generatedSet?.prompts ?? selectPrompts(topics.value, part.value, topicId.value, ext.value.speakingSessions)
          : ['Welcome to IELTS speaking practice. Tell me when you are ready.'];
    if (!prompts.length) { errorMsg.value = s.value.loadFailed; return; }
    const rec: PartSession = {
      id: crypto.randomUUID(),
      mode: mode.value,
      part: mode.value === 'exam' ? part.value : 'part1',
      scenario: mode.value === 'scenario' ? scenario.value.trim() : '',
      modifiers: mode.value === 'scenario' ? View.snapshot(modifiers.value) : {},
      targetWords,
      automatic: automatic.value,
      cueTopic: generatedSet?.cueTopic,
      showSubtitles: showSubtitles.value,
      voiceOnly: voiceOnly.value,
      prompts,
      transcriptNotes: '',
      turns: [{ role: 'examiner', text: prompts[0]!, at: Date.now(), promptIndex: 0 }],
      feedback: '',
      createdAt: Date.now(),
      source: opening || generatedSet ? 'workflow' : 'local',
    };
    ext.value.speakingSessions.unshift(rec);
    await tick();
    navigate(`/speaking/chat?id=${encodeURIComponent(rec.id)}`);
  }

  function finish(session: SpeakingSessionRecord) {
    const missing = session.mode === 'exam' && session.prompts.some((_, index) =>
      !session.turns.some((turn) => turn.role === 'candidate' && turn.promptIndex === index));
    if (missing && !window.confirm(p.value.confirm)) return;
    session.submittedAt = Date.now();
    navigate('/speaking/summary?' + (query.value.bankId ? 'bankId=' : 'id=') + encodeURIComponent(session.id));
  }

  async function run(action: 'scenario' | 'followUp' | 'review', answeredIndex?: number) {
    if (busy.value) return;
    const session = active.value;
    if (action !== 'scenario' && !session) return;
    busy.value = true;
    errorMsg.value = '';
    request = new AbortController();
    const signal = AbortSignal.any([request.signal, AbortSignal.timeout(60000)]);
    const token = apiClient.getCsrfToken();
    const update = (meta: WorkflowRunMeta) => {
      wfMeta.value = meta;
    };
    try {
      if (action === 'review' && session) {
        const input = assessmentInput(session);
        const result = await assessOral(input.prompt, input.answer, token, signal, update, ext.value.aiRetryLimit, oralConfig(session));
        signal.throwIfAborted();
        if (!result.data || active.value !== session) {
          errorMsg.value = t.value.failure;
          return;
        }
        recordAssessment(session, input.answer, result.data);
        await tick();
        navigate('/speaking/analysis?' + (query.value.bankId ? 'bankId=' : 'id=') + encodeURIComponent(session.id));
      } else {
        const random = action === 'scenario';
        const index = answeredIndex ?? (session ? followUpTarget(session) : undefined) ?? 0;
        const part = session ? partAt(session,index) : undefined;
        const topic = random ? 'Everyday English role-play scenario' : (session?.prompts[index] ?? '');
        const config = random
          ? { mode: 'scenario', targetWords: targetList(vocabulary.value), modifiers: View.snapshot(modifiers.value) }
          : {
              mode: 'chat', part, topic,
              nextQuestion: session && part && partAt(session, index + 1) === part ? session.prompts[index + 1] : undefined,
              answer: session && answersFor(session,index).at(-1)?.text,
              modifiers: session?.modifiers,
              scenario: session?.scenario,
              targetWords: session?.targetWords,
              history: session?.turns.slice(0, session.turns.at(-1)?.role === 'examiner' ? -1 : undefined)
                .slice(-6).map(({ role, text }) => ({ role, text })),
            };
        const result = await runGenerateExerciseWorkflow(
          'speaking',
          topic.slice(0, 200),
          config,
          token,
          signal,
          update,
          ext.value.aiRetryLimit,
        );
        signal.throwIfAborted();
        if (!result.data) {
          errorMsg.value = t.value.failure;
          return;
        }
        if (random) scenario.value = result.data.prompt;
        else if (session && session === active.value) {
          applyFollowUp(session, index, result.data.prompt);
        }
      }
    } catch {
      if (!request.signal.aborted) errorMsg.value = t.value.failure;
    } finally {
      busy.value = false;
    }
  }

  onDestroy(() => request?.abort());
  return () => {
    const visibleActive = active.value;
    const anchor = visibleActive && followUpTarget(visibleActive);
    return (
      <section className={View.classes('site-page', 'view-speakingmodule')}>
        <div className={View.classes('site-head', 'view-speakingmodule')}>
          <div className="view-speakingmodule">
            {viewMode.value === 'chat' ? (
              <button
                onClick={() => navigate(backTarget.value.href)}
                className={View.classes('site-btn sm', 'view-speakingmodule')}
                style={View.style('margin-bottom:8px;')}
              >
                <ArrowLeft size={14} />
                {backTarget.value.label}
              </button>
            ) : (
              <a href="/practice/ai" className={View.classes('site-btn sm', 'view-speakingmodule')}>
                <ArrowLeft size={14} />
                {s.value.hub}
              </a>
            )}
            <h1 className="view-speakingmodule">
              {viewMode.value === 'chat' ? s.value.speakingChatTitle : s.value.speakingConfigTitle}
            </h1>
            <p className="view-speakingmodule">{s.value.speakingSubtitle}</p>
          </div>
          <div className={View.classes('site-row', 'view-speakingmodule')}>
            {viewMode.value === 'config' && visibleActive ? (
              <a
                href={`/speaking/chat?id=${encodeURIComponent(visibleActive.id)}`}
                className={View.classes('site-btn sm', 'view-speakingmodule')}
              >
                {s.value.openChat}
              </a>
            ) : null}
            <span className={View.classes('site-pill blue', 'view-speakingmodule')}>{s.value.workflowTag}</span>
          </div>
        </div>
        {errorMsg.value ? (
          <div role="alert" className={View.classes('site-alert error', 'view-speakingmodule')}>
            {errorMsg.value}
          </div>
        ) : null}
        <WorkflowPipelineBar meta={wfMeta.value} />
        {busy.value && <div className="site-row">
          {stage.value && <span role="status">{o.value.stage} · {stage.value.toUpperCase()}</span>}
          <button className="site-btn sm" onClick={() => request?.abort()}>{s.value.cancel}</button>
        </div>}
        {viewMode.value === 'config' ? (
          <>
            <div
              className={View.classes('site-panel', 'view-speakingmodule')}
              style={View.style('display:grid;gap:12px;margin-bottom:16px;')}
            >
              <div className={View.classes('site-row', 'view-speakingmodule')}>
                <button
                  disabled={busy.value} onClick={() => (mode.value = 'chat')}
                  className={View.classes('site-btn sm', mode.value === 'chat' && 'primary', 'view-speakingmodule')}
                >
                  {s.value.spChat}
                </button>
                <button
                  disabled={busy.value} onClick={() => (mode.value = 'scenario')}
                  className={View.classes('site-btn sm', mode.value === 'scenario' && 'primary', 'view-speakingmodule')}
                >
                  {s.value.spScenario}
                </button>
                <button
                  disabled={busy.value} onClick={() => (mode.value = 'exam')}
                  className={View.classes('site-btn sm', mode.value === 'exam' && 'primary', 'view-speakingmodule')}
                >
                  {s.value.spExam}
                </button>
                <label
                  className={View.classes('site-row', 'view-speakingmodule')}
                  style={View.style('font-size:13px;margin-left:auto;')}
                >
                  <input
                    type="checkbox"
                    className="view-speakingmodule"
                    checked={showSubtitles.value}
                    disabled={busy.value}
                    onChange={(__event) => {
                      showSubtitles.value = __event.currentTarget.checked;
                    }}
                  />
                  {s.value.showSubtitles}
                </label>
                <label
                  className={View.classes('site-row', 'view-speakingmodule')}
                  style={View.style('font-size:13px;')}
                >
                  <input
                    type="checkbox"
                    className="view-speakingmodule"
                    checked={voiceOnly.value}
                    disabled={busy.value}
                    onChange={(__event) => {
                      voiceOnly.value = __event.currentTarget.checked;
                    }}
                  />
                  {s.value.voiceOnly}
                </label>
              </div>
              {mode.value === 'exam' ? (
                <>
                  <div className={View.classes('site-row', 'view-speakingmodule')}>
                    {View.items(['part1', 'part2', 'part3', 'full'] as SpeakingPart[]).map((p, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <button
                            disabled={busy.value} onClick={() => {
                              part.value = p;
                              topicId.value = 0;
                            }}
                            className={View.classes(
                              'site-btn sm',
                              part.value === p && 'primary',
                              'view-speakingmodule',
                            )}
                          >
                            {p.toUpperCase()}
                          </button>
                        }
                      </View.Fragment>
                    ))}
                  </div>
                  <div className="site-row">
                    {[false, true].map((value) => <button key={String(value)} aria-pressed={generated.value === value}
                      className={'site-btn sm' + (generated.value === value ? ' primary' : '')}
                      disabled={busy.value} onClick={() => generated.value = value}>{value ? o.value.model : o.value.bank}</button>)}
                  </div>
                  <p className="site-note">{generated.value ? o.value.generated : part.value === 'full' ? o.value.bankFull
                    : part.value === 'part1' ? o.value.bankPart1 : part.value === 'part2' ? o.value.cue : o.value.bankPart3}</p>
                  {generated.value ? <label className="site-field view-speakingmodule">{o.value.custom}
                    <input maxLength={200} disabled={busy.value} value={customTopic.value}
                      onChange={(event) => customTopic.value = event.currentTarget.value} />
                    {completed.value.length > 0 && <span className="site-note">{o.value.completed} · {completed.value.join(', ')}. {o.value.saved}</span>}
                  </label> : <label className={View.classes('site-field', 'view-speakingmodule')}>
                    <span className="view-speakingmodule">
                      {s.value.topicBank}
                      {' · '}
                      {available.value.length}
                    </span>
                    <select
                      className="view-speakingmodule"
                      value={topicId.value ?? ''}
                      onChange={(__event) => {
                        topicId.value = View.inputValue(__event.currentTarget, topicId.value);
                      }}
                    >
                      <option value={0} className="view-speakingmodule">
                        {s.value.randomTopic}
                      </option>
                      {View.items(available.value).map((topic, __index) => (
                        <View.Fragment key={View.keyFor(topic.id)}>
                          {
                            <option value={topic.id} className="view-speakingmodule">
                              {topic.category}
                              {' · '}
                              {topic.title}
                            </option>
                          }
                        </View.Fragment>
                      ))}
                    </select>
                  </label>}
                </>
              ) : (
                <>
                  {mode.value === 'scenario' ? (
                    <>
                      <label className={View.classes('site-field', 'view-speakingmodule')}>
                        <span className="view-speakingmodule">{s.value.spScenario}</span>
                        <textarea
                          rows={3}
                          maxLength={1500}
                          disabled={busy.value}
                          className="view-speakingmodule"
                          value={scenario.value ?? ''}
                          onInput={(__event) => {
                            scenario.value = View.inputValue(__event.currentTarget, scenario.value);
                          }}
                        />
                      </label>
                      <div className="view-speakingmodule">
                        <button
                          disabled={busy.value}
                          onClick={() => run('scenario')}
                          className={View.classes('site-btn sm', 'view-speakingmodule')}
                        >
                          {t.value.scenario}
                          {' · Workflow'}
                        </button>
                      </div>
                      <div className="view-speakingmodule">
                        <div
                          className={View.classes('site-note', 'view-speakingmodule')}
                          style={View.style('margin-bottom:6px;')}
                        >
                          {s.value.modifiersLabel}<p>{p.value.effects}</p>
                        </div>
                        <div
                          className={View.classes('site-row', 'view-speakingmodule')}
                          style={View.style('margin-bottom:6px;')}
                        >
                          {View.items(modifierPool).map((mod, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <button
                                  disabled={busy.value} onClick={() => toggleModifier(mod.key)}
                                  className={View.classes(
                                    'site-btn sm',
                                    mod.key in modifiers.value && 'primary',
                                    'view-speakingmodule',
                                  )}
                                >
                                  {optionLabel(mod.key)}
                                </button>
                              }
                            </View.Fragment>
                          ))}
                        </div>
                        {View.items(modifierPool.filter((m) => m.key in modifiers.value && m.subs.length)).map(
                          (mod, __index) => (
                            <View.Fragment key={View.keyFor(__index)}>
                              {
                                <div
                                  className={View.classes('site-row', 'view-speakingmodule')}
                                  style={View.style('margin-top:6px;')}
                                >
                                  <span className={View.classes('site-note', 'view-speakingmodule')}>
                                    {optionLabel(mod.key)}
                                    {':'}
                                  </span>
                                  {View.items(mod.subs).map((sub, __index) => (
                                    <View.Fragment key={View.keyFor(__index)}>
                                      {
                                        <button
                                          disabled={busy.value} onClick={() => toggleModifierSub(mod.key, sub)}
                                          className={View.classes(
                                            'site-pill',
                                            (modifiers.value[mod.key] ?? []).includes(sub) && 'blue',
                                            'view-speakingmodule',
                                          )}
                                        >
                                          {optionLabel(sub)}
                                        </button>
                                      }
                                    </View.Fragment>
                                  ))}
                                </div>
                              }
                            </View.Fragment>
                          ),
                        )}
                      </div>
                    </>
                  ) : null}
                </>
              )}
              {(mode.value !== 'exam' || part.value === 'full' || part.value === 'part1') &&
                <label className="site-row"><input type="checkbox" checked={automatic.value} disabled={busy.value}
                  onChange={(event) => automatic.value = event.currentTarget.checked} />{o.value.automatic}
                  <span className="site-note">{o.value.autoHint}</span></label>}
              <label className={View.classes('site-field', 'view-speakingmodule')}>
                <span className="view-speakingmodule">{t.value.target}</span>
                <textarea
                  disabled={busy.value}
                  rows={2}
                  maxLength={1200}
                  placeholder={t.value.targetHint}
                  className="view-speakingmodule"
                  value={vocabulary.value ?? ''}
                  onInput={(__event) => {
                    vocabulary.value = View.inputValue(__event.currentTarget, vocabulary.value);
                  }}
                />
              </label>
              {!!ext.value.plans.length && <div className="site-row">
                <span className="site-note">{o.value.today}</span>
                {ext.value.plans.map((plan) => <button key={plan.id} className="site-btn sm" disabled={busy.value}
                  onClick={() => {
                    const words = practiceWords(plan, todayIsoDate()).map((row) => row.word);
                    errorMsg.value = words.length ? '' : o.value.empty;
                    vocabulary.value = targetList([...targetList(vocabulary.value), ...words].join(',')).join(', ');
                  }}><Plus size={14} />{plan.name}</button>)}
              </div>}
              {View.items(ext.value.notebooks.filter((book) => book.entries.length)).map((book, __index) => (
                <View.Fragment key={View.keyFor(book.id)}>
                  {
                    <div className="view-speakingmodule">
                      <button
                        disabled={busy.value} onClick={() =>
                          (vocabulary.value = targetList(
                            [...targetList(vocabulary.value), ...book.entries.map((entry) => entry.word)].join(','),
                          ).join(', '))
                        }
                        className={View.classes('site-btn sm', 'view-speakingmodule')}
                      >
                        <Plus size={14} />
                        {book.title}
                      </button>
                    </div>
                  }
                </View.Fragment>
              ))}
              <div className="view-speakingmodule">
                <button
                  disabled={
                    busy.value ||
                    (mode.value === 'exam' && !generated.value && !available.value.length)
                  }
                  onClick={createSession}
                  className={View.classes('site-btn primary sm', 'view-speakingmodule')}
                >
                  <Plus size={14} />
                  {mode.value==='scenario'?p.value.check:s.value.startSession}
                </button>
              </div>
            </div>
            <div className={View.classes('site-panel', 'view-speakingmodule')}>
              <h2
                className="view-speakingmodule"
                style={View.style('font-size:14.5px;font-weight:650;margin-bottom:10px;')}
              >
                {s.value.sessionHistory}
                {' ('}
                {ext.value.speakingSessions.length}
                {')'}
              </h2>
              <div className={View.classes('site-list', 'view-speakingmodule')}>
                {View.items(ext.value.speakingSessions).length ? (
                  View.items(ext.value.speakingSessions).map((rec, __index) => (
                    <View.Fragment key={View.keyFor(rec.id)}>
                      {
                        <div className={View.classes('site-list-row', 'view-speakingmodule')}>
                          <a
                            href={`/speaking/chat?id=${encodeURIComponent(rec.id)}`}
                            className="view-speakingmodule"
                            style={View.style('text-align:left;flex:1;')}
                          >
                            <strong className="view-speakingmodule">
                              {rec.mode}
                              {' · '}
                              {rec.part.toUpperCase()}
                            </strong>
                            <div className={View.classes('site-note', 'view-speakingmodule')}>{rec.prompts[0]}</div>
                          </a>
                          <div className={View.classes('site-row', 'view-speakingmodule')}>
                            <a
                              href={`/speaking/summary?id=${encodeURIComponent(rec.id)}`}
                              className={View.classes('site-btn sm', 'view-speakingmodule')}
                            >
                              {s.value.summaryReport}
                            </a>
                            <button
                              aria-label={s.value.delete}
                              onClick={() => {
                                if (!confirm(t.value.remove)) return;
                                ext.value.speakingSessions = ext.value.speakingSessions.filter((x) => x.id !== rec.id);
                                delete ext.value.bankFavorites['sp:' + rec.id];
                                if (ext.value.bankTemplates.speaking === 'sp:' + rec.id)
                                  delete ext.value.bankTemplates.speaking;
                              }}
                              className={View.classes('site-btn sm', 'view-speakingmodule')}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </div>
                      }
                    </View.Fragment>
                  ))
                ) : (
                  <div className={View.classes('site-empty', 'view-speakingmodule')}>{s.value.noData}</div>
                )}
              </div>
            </div>
          </>
        ) : (
          <>
            {visibleActive ? (
              <View.Fragment key={View.keyFor(visibleActive.id)}>
                {
                  <SpeakingConversation
                    session={visibleActive}
                    follow={(index) => void run('followUp', index)}
                    busy={busy.value}
                    children={(locked) =>
                      (() => {
                        const answered = visibleActive.turns.some((item) => item.role === 'candidate');
                        return (
                          <>
                            {anchor !== undefined && partAt(visibleActive, anchor) !== 'part2' ? (
                              <button
                                disabled={locked || !answered}
                                onClick={() => run('followUp')}
                                className={View.classes('site-btn sm', 'view-speakingmodule')}
                              >
                                {anchor !== currentPrompt(visibleActive)
                                  ? partAt(visibleActive, anchor) === 'part1' ? o.value.customizeNext : o.value.follow
                                  : t.value.followUp}
                              </button>
                            ) : null}
                            <button
                              disabled={locked || !answered}
                              onClick={() => run('review')}
                              className={View.classes('site-btn sm', 'view-speakingmodule')}
                            >
                              {s.value.requestAssess}
                            </button>
                            <button
                              disabled={locked || !answered}
                              onClick={() => finish(visibleActive)}
                              className={View.classes('site-btn sm primary', 'view-speakingmodule')}
                            >
                              {visibleActive.mode === 'exam' ? p.value.submit : p.value.finish}
                            </button>
                          </>
                        );
                      })()
                    }
                  />
                }
              </View.Fragment>
            ) : (
              <div
                className={View.classes('site-panel', 'view-speakingmodule')}
                style={View.style('display:grid;gap:12px;')}
              >
                <p className={View.classes('site-note', 'view-speakingmodule')}>{s.value.noActiveSession}</p>
                <a
                  href="/speaking"
                  className={View.classes('site-btn primary sm', 'view-speakingmodule')}
                  style={View.style('width:fit-content;')}
                >
                  {s.value.backToConfig}
                </a>
              </div>
            )}
          </>
        )}
      </section>
    );
  };
});
export default SpeakingModule;
