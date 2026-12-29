import { writingFlow as f, writingLabel } from '../../../i18n/writingFlow';
import { submissionPath, targetCount } from '../../../site/writingFlow';
import WritingModel from './WritingModel';
import { authStore } from '../../../auth';
import * as View from '../../../react/view';
import './WritingPortalFlow.css';
import { onDestroy, tick } from '../../../react/view';
import {
  ArrowLeft,
  ArrowRight,
  BarChart3,
  BookOpen,
  Bot,
  Check,
  FileCheck2,
  Lightbulb,
  MessageSquare,
  PenLine,
  WandSparkles,
} from 'lucide-react';
import { apiClient } from '../../../api';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { countWords } from '../../../site/storage';
import { runAssessWorkflow } from '../../../site/workflows';
import { writingText as w } from '../../../i18n/writing';
import { writingPath } from '../../../site/bank';
import {
  createWritingDraft,
  generateDrill,
  reviewChat,
  setLink,
  topics,
} from '../../../site/writingWorkflow';
import WritingVisual from './WritingVisual';
import WritingImage from './WritingImage';
import WritingOptions from './WritingOptions';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, WorkflowRunMeta, WritingTask1Type, WritingTask2Type } from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingPortalFlow = View.component<ViewProps>(function WritingPortalFlow(__input) {
  const ext = View.prop(__input, 'ext');
  const path = View.computed(() => routeStore.value.path);
  const query = View.computed(() => routeStore.value.query);

  const node = View.computed(() => {
    if (path.value === '/writing/task1') return 'task1_select';
    if (path.value === '/writing/task2') return 'task2_select';
    if (path.value === '/writing/task2/opinion') return 'task2_opinion';
    if (path.value === '/writing/chart/doing') return 'chart_doing';
    if (path.value === '/writing/task2/doing') return 'task2_doing';
    if (path.value === '/writing/task2/opinion-drill') return 'drill_config';
    if (path.value === '/writing/task2/opinion-drill/generating') return 'drill_generating';
    if (path.value === '/writing/task2/opinion-drill/doing') return 'drill_doing';
    if (path.value === '/writing/chat-config') return 'chat_config';
    if (path.value === '/writing/chat') return 'chat_doing';
    return 'hub';
  });

  const selectedT1 = View.state<WritingTask1Type>('line');
  const selectedT2 = View.state<WritingTask2Type>('opinion');
  const selectedTopic = View.editable(() => query.value.topic ?? 'environment');
  const categories = View.state<string[]>([]);
  const questionCount = View.state(3);
  const chatTopic = View.state('Should cities restrict private cars?');
  const instructions = View.state('');
  const customName = View.state('');
  const customDescription = View.state('');
  const sample = View.state(false);
  const processing = View.state(false);
  const vocabulary = View.state('');
  const chatImage = View.state('');
  const wordSearch = View.state('');

  const chatInput = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busy = View.state(false);
  const errorMsg = View.state('');
  let controller = new AbortController();

  onDestroy(() => controller.abort());

  function settings() {
    return {
      csrfToken: apiClient.getCsrfToken(),
      signal: controller.signal,
      maxRetries: ext.value.aiRetryLimit,
      onUpdate: (m: WorkflowRunMeta) => (wfMeta.value = m),
    };
  }

  const t1Cards = View.computed(() => (['line', 'bar', 'pie', 'horizontal', 'table', 'mixed', 'map', 'flowchart', 'random'] as const)
    .map((id) => ({ id, label: writingLabel(id), desc: id === 'mixed' ? w.value.mixedHint : id === 'random' ? s.value.tabTask1 : id.toUpperCase() })));
  const t2Main = View.computed(() => (['opinion', 'report', 'mixed', 'innovation', 'random'] as const)
    .map((id) => ({ id, label: writingLabel(id === 'mixed' ? 'mixedEssay' : id), desc: id === 'random' ? s.value.tabTask2 : id.toUpperCase() })));
  const opinionSubs = View.computed(() => [
    { id: 'opinion_agree', label: f.value.opinion_agree, desc: f.value.agree, hint: 'Agree or disagree' },
    { id: 'opinion_discuss', label: f.value.opinion_discuss, desc: f.value.discuss, hint: 'Discuss both views' },
    { id: 'opinion_advantages', label: f.value.opinion_advantages, desc: f.value.advantages, hint: 'Advantages and disadvantages' },
    { id: 'opinion', label: f.value.random, desc: f.value.draw, hint: 'Random opinion question' },
  ] as const);

  const activeDraft = View.computed(() => {
    const id = query.value.bankId ?? query.value.id;
    const kinds =
      node.value === 'chat_doing'
        ? ['chat']
        : node.value === 'drill_doing'
          ? ['opinion_drill']
          : node.value === 'chart_doing'
            ? ['task1', 'full_t1']
            : ['task2', 'full_t2'];
    return ext.value.writingDrafts.find((d) => (id === undefined || d.id === id) && kinds.includes(d.taskKind)) ?? null;
  });

  const chat = View.computed(() =>
    node.value === 'chat_doing' && activeDraft.value?.taskKind === 'chat' ? activeDraft.value : null,
  );

  async function startChat() {
    if (!chatTopic.value.trim()) return;
    const id = crypto.randomUUID();
    const topic = chatTopic.value.trim();
    ext.value.writingDrafts.unshift({
      id,
      taskKind: 'chat',
      subType: 'opinion',
      topic,
      prompt: topic,
      chatVocabulary: [
        ...new Set(
          vocabulary.value
            .split(/[,，\n]/)
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      ],
      response: '',
      chatTurns: [],
      updatedAt: Date.now(),
      submittedAt: null,
      feedback: '',
      source: 'local',
    });
    await tick();
    navigate('/writing/chat?id=' + id);
  }

  const wordUsage = View.computed(() => (chat.value?.chatVocabulary ?? []).map((word) => ({
    word, count: targetCount(chat.value?.response ?? '', word),
  })));
  const words = View.computed(() => wordUsage.value.filter(({ word }) =>
    word.toLowerCase().includes(wordSearch.value.trim().toLowerCase()),
  ));

  async function reviewPoint(summarize = false) {
    const current = chat.value;
    if (!current || busy.value || processing.value) return;
    const turns = (current.chatTurns ??= []);
    if (!summarize && (chatInput.value.trim() || chatImage.value)) {
      turns.push({ role: 'user', text: chatInput.value.trim(), imageBase64: chatImage.value || undefined });
      chatInput.value = '';
      chatImage.value = '';
      current.chatSummary = '';
      current.submittedAt = null;
      current.response = turns
        .filter((t) => t.role === 'user')
        .map((t) => t.text)
        .join('\n\n');
      current.updatedAt = Date.now();
    }
    const last = turns.at(-1);
    if (!summarize && last?.role !== 'user') return;
    busy.value = true;
    errorMsg.value = '';
    try {
      const result = await reviewChat(current, summarize, settings());
      if (controller.signal.aborted || current !== chat.value) return;
      if (result.ok && result.data) {
        if (summarize) {
          current.chatSummary = result.data;
          current.submittedAt = Date.now();
        }
        else turns.push({ role: 'tutor', text: result.data });
        current.updatedAt = Date.now();
      } else {
        errorMsg.value = w.value.error;
      }
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }

  async function startTask(task: Parameters<typeof createWritingDraft>[0]) {
    if (busy.value) return;
    const origin = path.value;
    controller = new AbortController();
    busy.value = true;
    wfMeta.value = null;
    errorMsg.value = '';
    try {
      const topic = task.kind === 'task1' ? 'Task 1' : selectedTopic.value;
      const draft = await createWritingDraft(task, topic, instructions.value.trim(), sample.value ? null : settings());
      if (!draft) throw new Error('Incomplete exercise');
      if (controller.signal.aborted || origin !== path.value) return;
      if (customName.value.trim()) draft.topic = customName.value.trim();
      if (customDescription.value.trim()) draft.customDescription = customDescription.value.trim();
      ext.value.writingDrafts.unshift(draft);
      await tick();
      if (!controller.signal.aborted) navigate(writingPath(draft, true, false));
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }

  const correctionLink = View.computed(
    () =>
      '/writing/correction?' +
      (query.value.bankId ? 'bankId=' : 'id=') +
      encodeURIComponent(activeDraft.value?.id ?? ''),
  );
  const drill = View.computed(() => (activeDraft.value?.taskKind === 'opinion_drill' ? activeDraft.value : null));
  const drillAnswers = View.computed(() => drill.value?.drillAnswers ?? []);
  const drillStep = View.computed(() => drillAnswers.value.length);
  const drillKey = 'aielts:writing:drill:' + (authStore.value.user?.id ?? 'guest');
  const recoverable = View.state(false);
  function recoverDrill(apply: boolean) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(drillKey) ?? 'null');
      if (!saved || !Number.isInteger(saved.count) || saved.count < 1 || saved.count > 10
        || typeof saved.instructions !== 'string' || !Array.isArray(saved.topics)
        || !saved.topics.every((entry: unknown) => typeof entry === 'string' && topics.includes(entry))) return;
      recoverable.value = true;
      if (!apply) return;
      questionCount.value = saved.count;
      categories.value = saved.topics;
      sample.value = !!saved.sample;
      instructions.value = saved.instructions;
    } catch {
      recoverable.value = false;
    }
  }
  View.onMount(() => recoverDrill(node.value === 'drill_generating'));

  async function startDrill() {
    if (busy.value || !Number.isInteger(questionCount.value) || questionCount.value < 1 || questionCount.value > 10)
      return;
    const id = crypto.randomUUID();
    const origin = path.value;
    controller = new AbortController();
    const topic = categories.value.join(', ') || 'all';
    try {
      sessionStorage.setItem(drillKey, JSON.stringify({
        count: questionCount.value, topics: categories.value, instructions: instructions.value, sample: sample.value,
      }));
      recoverable.value = true;
    } catch {
      // The workflow can still run when tab storage is disabled.
    }
    busy.value = true;
    errorMsg.value = '';
    wfMeta.value = null;
    try {
      const questions = await generateDrill(
        questionCount.value,
        categories.value,
        instructions.value.trim(),
        sample.value ? null : settings(),
      );
      if (controller.signal.aborted || path.value !== origin) return;
      if (!questions) throw new Error('Incomplete questions');
      ext.value.writingDrafts.unshift({
        id,
        taskKind: 'opinion_drill',
        subType: 'opinion_drill',
        topic,
        prompt: f.value.drill + ' · ' + (categories.value.map(writingLabel).join(', ') || f.value.all),
        drillQuestions: questions,
        drillAnswers: [],
        response: '',
        updatedAt: Date.now(),
        submittedAt: null,
        feedback: '',
        source: sample.value ? 'local' : 'workflow',
      });
      await tick();
      if (!controller.signal.aborted) {
        try { sessionStorage.removeItem(drillKey); } catch { /* Storage may be unavailable. */ }
        recoverable.value = false;
        navigate('/writing/task2/opinion-drill/doing?id=' + id);
      }
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }

  async function saveDrill(prompt: string, total: number, assess: boolean) {
    const current = drill.value;
    const answer = current?.drillInput?.trim();
    if (!current || !answer || busy.value) return;
    busy.value = true;
    errorMsg.value = '';
    try {
      let feedback: string | undefined;
      if (assess) {
        const result = await runAssessWorkflow(
          'writing',
          { prompt },
          answer,
          apiClient.getCsrfToken(),
          controller.signal,
          (meta) => (wfMeta.value = meta),
          ext.value.aiRetryLimit,
        );
        if (controller.signal.aborted || drill.value !== current) return;
        if (!result.ok || !result.data) throw new Error('Assessment unavailable');
        feedback = result.data;
      }
      current.drillAnswers = [...drillAnswers.value, { prompt, answer, feedback }];
      current.response = current.drillAnswers.map((item) => item.answer).join('\n\n');
      current.updatedAt = Date.now();
      if (current.drillAnswers.length === total) current.submittedAt = current.updatedAt;
      current.drillInput = '';
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }

  function backToFromDoing() {
    if (query.value.mockId) return navigate(`/mock/${encodeURIComponent(query.value.mockId)}`);
    if (query.value.bankId) return navigate('/practice/ai/bank?skill=writing');
    const set = setLink(activeDraft.value);
    if (set) return navigate(set);
    return navigate(node.value === 'chart_doing' ? '/writing/task1' : '/writing/task2');
  }

  async function submitEssay() {
    const draft = activeDraft.value;
    if (!draft || !draft.response.trim() || busy.value || processing.value) return;
    draft.submittedAt = Date.now();
    draft.updatedAt = draft.submittedAt;
    const next = submissionPath(draft, !!query.value.bankId, query.value.mockId);
    await tick();
    if (draft === activeDraft.value) navigate(next);
  }

  async function reviewDrill() {
    const item = drill.value;
    if (!item || busy.value) return;
    busy.value = true;
    errorMsg.value = '';
    try {
      const result = await runAssessWorkflow(
        'writing',
        {
          prompt: item.prompt,
          passage: drillAnswers.value.map((entry) => entry.prompt).join('\n'),
        },
        item.response,
        apiClient.getCsrfToken(),
        controller.signal,
        (meta) => (wfMeta.value = meta),
        ext.value.aiRetryLimit,
      );
      if (controller.signal.aborted || item !== drill.value) return;
      if (!result.ok || !result.data) throw new Error('Assessment unavailable');
      item.drillFeedback = result.data;
      item.updatedAt = Date.now();
    } catch {
      if (!controller.signal.aborted) errorMsg.value = w.value.error;
    } finally {
      busy.value = false;
    }
  }
  return () => {
    const visibleActiveDraft = activeDraft.value;
    const visibleDrill = drill.value;
    const visibleChat = chat.value;
    return (() => {
      const generation = () => (
        <>
          {node.value !== 'drill_config' && node.value !== 'drill_generating' ? (
            <div className={View.classes('site-grid-2', 'view-writingportalflow')}>
              <label className={View.classes('site-field', 'view-writingportalflow')}>
                <span className="view-writingportalflow">{w.value.questionName}</span>
                <input
                  maxLength={80}
                  disabled={busy.value}
                  className="view-writingportalflow"
                  value={customName.value ?? ''}
                  onInput={(__event) => {
                    customName.value = View.inputValue(__event.currentTarget, customName.value);
                  }}
                />
              </label>
              <label className={View.classes('site-field', 'view-writingportalflow')}>
                <span className="view-writingportalflow">{w.value.questionNotes}</span>
                <textarea
                  rows={2}
                  maxLength={300}
                  disabled={busy.value}
                  className="view-writingportalflow"
                  value={customDescription.value ?? ''}
                  onInput={(__event) => {
                    customDescription.value = View.inputValue(__event.currentTarget, customDescription.value);
                  }}
                />
              </label>
            </div>
          ) : null}
          <WritingOptions
            disabled={busy.value}
            sample={sample.value}
            bind_sample={(__next) => {
              sample.value = __next;
            }}
            instructions={instructions.value}
            bind_instructions={(__next) => {
              instructions.value = __next;
            }}
          />
          {!sample.value && <WritingModel ext={ext.value} />}
          <WorkflowPipelineBar meta={wfMeta.value} />
          {busy.value && <button className="site-btn sm" onClick={() => controller.abort()}>{f.value.cancel}</button>}
          {errorMsg.value ? (
            <p role="alert" className={View.classes('site-alert error', 'view-writingportalflow')}>
              {errorMsg.value}
            </p>
          ) : null}
        </>
      );
      return (
        <section className={View.classes('site-page', 'view-writingportalflow')}>
          {node.value === 'hub' ? (
            <>
              <div className={View.classes('site-head', 'view-writingportalflow')}>
                <div className="view-writingportalflow">
                  <a
                    href="/practice/ai"
                    className={View.classes('site-btn sm', 'view-writingportalflow')}
                    style={View.style('margin-bottom:8px;')}
                  >
                    <ArrowLeft size={14} />
                    {s.value.hub}
                  </a>
                  <h1 className="view-writingportalflow">{s.value.writing}</h1>
                  <p className="view-writingportalflow">{s.value.writingSubtitle}</p>
                </div>
                <a
                  href="/practice/ai/bank?skill=writing"
                  className={View.classes('site-btn sm', 'view-writingportalflow')}
                >
                  {s.value.collection}
                </a>
              </div>
              <div className={View.classes('site-grid-3', 'view-writingportalflow')}>
                <a href="/writing/task1" className={View.classes('entry-card', 'view-writingportalflow')}>
                  <BarChart3 size={20} className="blue-ic" />
                  <strong className="view-writingportalflow">{s.value.tabTask1}</strong>
                  <small className="view-writingportalflow">{f.value.task1}</small>
                </a>
                <a href="/writing/task2" className={View.classes('entry-card', 'view-writingportalflow')}>
                  <PenLine size={20} className="blue-ic" />
                  <strong className="view-writingportalflow">{s.value.tabTask2}</strong>
                  <small className="view-writingportalflow">{f.value.task2}</small>
                </a>
                <a href="/writing/full" className={View.classes('entry-card', 'view-writingportalflow')}>
                  <BookOpen size={20} className="blue-ic" />
                  <strong className="view-writingportalflow">{s.value.tabFullSet}</strong>
                  <small className="view-writingportalflow">{f.value.fullDesc}</small>
                </a>
                <a href="/writing/task2/opinion-drill" className={View.classes('entry-card', 'view-writingportalflow')}>
                  <Lightbulb size={20} className="blue-ic" />
                  <strong className="view-writingportalflow">{f.value.drill}</strong>
                  <small className="view-writingportalflow">{f.value.drillDesc}</small>
                </a>
                <a href="/writing/chat-config" className={View.classes('entry-card', 'view-writingportalflow')}>
                  <MessageSquare size={20} className="blue-ic" />
                  <strong className="view-writingportalflow">{s.value.tabChat}</strong>
                  <small className="view-writingportalflow">{f.value.chatDesc}</small>
                </a>
                <a href="/writing/ai-teachers" className={View.classes('entry-card', 'view-writingportalflow')}>
                  <Bot size={20} className="blue-ic" />
                  <strong className="view-writingportalflow">{s.value.tabLessons}</strong>
                  <small className="view-writingportalflow">{f.value.teacherDesc}</small>
                </a>
              </div>
            </>
          ) : (
            <>
              {node.value === 'task1_select' ? (
                <>
                  <div className={View.classes('site-head', 'view-writingportalflow')}>
                    <div className="view-writingportalflow">
                      <a
                        href="/writing"
                        className={View.classes('site-btn sm', 'view-writingportalflow')}
                        style={View.style('margin-bottom:8px;')}
                      >
                        <ArrowLeft size={14} />
                        {s.value.writing}
                      </a>
                      <h1 className="view-writingportalflow">{s.value.tabTask1}</h1>
                    </div>
                  </div>
                  <div
                    className={View.classes('site-grid-4', 'view-writingportalflow')}
                    style={View.style('margin-bottom:16px;')}
                  >
                    {View.items(t1Cards.value).map((c, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <button
                            disabled={busy.value}
                            onClick={() => (selectedT1.value = c.id)}
                            className={View.classes(
                              'entry-card',
                              selectedT1.value === c.id && 'chosen',
                              'view-writingportalflow',
                            )}
                          >
                            <strong className="view-writingportalflow">{c.label}</strong>
                            <small className="view-writingportalflow">{c.desc}</small>
                          </button>
                        }
                      </View.Fragment>
                    ))}
                  </div>
                  {generation()}
                  <button
                    disabled={busy.value}
                    onClick={() => startTask({ kind: 'task1', subType: selectedT1.value })}
                    className={View.classes('site-btn primary', 'view-writingportalflow')}
                  >
                    {s.value.startTask1Btn}
                    <ArrowRight size={15} />
                  </button>
                </>
              ) : (
                <>
                  {node.value === 'task2_select' ? (
                    <>
                      <div className={View.classes('site-head', 'view-writingportalflow')}>
                        <div className="view-writingportalflow">
                          <a
                            href="/writing"
                            className={View.classes('site-btn sm', 'view-writingportalflow')}
                            style={View.style('margin-bottom:8px;')}
                          >
                            <ArrowLeft size={14} />
                            {s.value.writing}
                          </a>
                          <h1 className="view-writingportalflow">{s.value.tabTask2}</h1>
                        </div>
                      </div>
                      <div
                        className={View.classes('site-grid-3', 'view-writingportalflow')}
                        style={View.style('margin-bottom:14px;')}
                      >
                        {View.items(t2Main.value).map((c, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <button
                                disabled={busy.value}
                                onClick={() => (selectedT2.value = c.id)}
                                className={View.classes(
                                  'entry-card',
                                  selectedT2.value === c.id && 'chosen',
                                  'view-writingportalflow',
                                )}
                              >
                                <strong className="view-writingportalflow">{c.label}</strong>
                                <small className="view-writingportalflow">{c.desc}</small>
                              </button>
                            }
                          </View.Fragment>
                        ))}
                      </div>
                      <div
                        className={View.classes('site-row', 'view-writingportalflow')}
                        style={View.style('margin-bottom:16px;')}
                      >
                        {View.items(topics).map((tp, __index) => (
                          <View.Fragment key={View.keyFor(__index)}>
                            {
                              <button
                                disabled={busy.value}
                                onClick={() => (selectedTopic.value = tp)}
                                className={View.classes(
                                  'site-btn sm',
                                  selectedTopic.value === tp && 'primary',
                                  'view-writingportalflow',
                                )}
                              >
                                {writingLabel(tp)}
                              </button>
                            }
                          </View.Fragment>
                        ))}
                      </div>
                      {selectedT2.value !== 'opinion' ? <>{generation()}</> : null}
                      <button
                        disabled={busy.value}
                        onClick={() => {
                          if (selectedT2.value === 'opinion')
                            navigate(`/writing/task2/opinion?topic=${encodeURIComponent(selectedTopic.value)}`);
                          else void startTask({ kind: 'task2', subType: selectedT2.value });
                        }}
                        className={View.classes('site-btn primary', 'view-writingportalflow')}
                      >
                        {s.value.startTask2Next}
                        <ArrowRight size={15} />
                      </button>
                    </>
                  ) : (
                    <>
                      {node.value === 'task2_opinion' ? (
                        <>
                          <div className={View.classes('site-head', 'view-writingportalflow')}>
                            <div className="view-writingportalflow">
                              <a
                                href={`/writing/task2?topic=${encodeURIComponent(query.value.topic ?? selectedTopic.value)}`}
                                className={View.classes('site-btn sm', 'view-writingportalflow')}
                                style={View.style('margin-bottom:8px;')}
                              >
                                <ArrowLeft size={14} />
                                {'Task 2'}
                              </a>
                              <h1 className="view-writingportalflow">{s.value.essayType}</h1>
                            </div>
                          </div>
                          {generation()}
                          <div className={View.classes('site-grid-3', 'view-writingportalflow')}>
                            {View.items(opinionSubs.value).map((sub, __index) => (
                              <View.Fragment key={View.keyFor(__index)}>
                                {
                                  <button
                                    disabled={busy.value}
                                    onClick={() => startTask({ kind: 'task2', subType: sub.id })}
                                    className={View.classes('entry-card', 'view-writingportalflow')}
                                  >
                                    <strong className="view-writingportalflow">{sub.label}</strong>
                                    <small className="view-writingportalflow">
                                      {sub.hint} · {writingLabel(query.value.topic ?? selectedTopic.value)}<br />{sub.desc}
                                    </small>
                                  </button>
                                }
                              </View.Fragment>
                            ))}
                          </div>
                        </>
                      ) : (
                        <>
                          {node.value === 'chart_doing' || node.value === 'task2_doing' ? (
                            <>
                              <div className={View.classes('site-head', 'view-writingportalflow')}>
                                <div className="view-writingportalflow">
                                  <button
                                    onClick={backToFromDoing}
                                    className={View.classes('site-btn sm', 'view-writingportalflow')}
                                    style={View.style('margin-bottom:8px;')}
                                  >
                                    <ArrowLeft size={14} />
                                    {s.value.back}
                                  </button>
                                  <h1 className="view-writingportalflow">
                                    {node.value === 'chart_doing' ? 'Task 1' : 'Task 2'}
                                  </h1>
                                </div>
                                {visibleActiveDraft?.feedback ? (
                                  <a
                                    href={correctionLink.value}
                                    className={View.classes('site-btn sm', 'view-writingportalflow')}
                                  >
                                    <FileCheck2 size={14} />
                                    {s.value.openCorrectionPage}
                                  </a>
                                ) : null}
                              </div>
                              {errorMsg.value ? (
                                <div
                                  role="alert"
                                  className={View.classes('site-alert error', 'view-writingportalflow')}
                                >
                                  {errorMsg.value}
                                </div>
                              ) : null}
                              <WorkflowPipelineBar meta={wfMeta.value} />
                              {visibleActiveDraft ? (
                                <div className={View.classes('essay-split', 'view-writingportalflow')}>
                                  <article className={View.classes('site-panel', 'view-writingportalflow')}>
                                    <strong className="view-writingportalflow">{s.value.essayPrompt}</strong>
                                    <div className={View.classes('site-row', 'view-writingportalflow')}>
                                      <span className={View.classes('site-pill blue', 'view-writingportalflow')}>
                                        {visibleActiveDraft.subType}
                                      </span>
                                      <span className={View.classes('site-note', 'view-writingportalflow')}>
                                        {visibleActiveDraft.topic}
                                      </span>
                                    </div>
                                    {visibleActiveDraft.customDescription ? (
                                      <p className={View.classes('site-note', 'view-writingportalflow')}>
                                        {visibleActiveDraft.customDescription}
                                      </p>
                                    ) : null}
                                    <p
                                      className="view-writingportalflow"
                                      style={View.style('font-size:15px;line-height:1.75;')}
                                    >
                                      {visibleActiveDraft.prompt}
                                    </p>
                                    <WritingVisual draft={visibleActiveDraft} />
                                    {node.value === 'chart_doing' ? (
                                      <WritingImage
                                        value={visibleActiveDraft.imageBase64}
                                        disabled={busy.value}
                                        update={(image) => {
                                          visibleActiveDraft.imageBase64 = image || undefined;
                                          visibleActiveDraft.feedback = '';
                                          visibleActiveDraft.submittedAt = null;
                                          visibleActiveDraft.updatedAt = Date.now();
                                        }}
                                        processing={processing.value}
                                        bind_processing={(__next) => {
                                          processing.value = __next;
                                        }}
                                      />
                                    ) : null}
                                  </article>
                                  <div className={View.classes('site-panel', 'view-writingportalflow')}>
                                    <strong className="view-writingportalflow">{s.value.essayBody}</strong>
                                    <textarea
                                      rows={12}
                                      disabled={busy.value}
                                      onInput={(__event) => {
                                        visibleActiveDraft.response = View.inputValue(
                                          __event.currentTarget,
                                          visibleActiveDraft.response,
                                        );
                                        (() => {
                                          visibleActiveDraft.updatedAt = Date.now();
                                          visibleActiveDraft.submittedAt = null;
                                          visibleActiveDraft.feedback = '';
                                        })?.();
                                      }}
                                      placeholder={s.value.essayBody}
                                      className={View.classes('editor', 'view-writingportalflow')}
                                      value={visibleActiveDraft.response ?? ''}
                                    />
                                    <div
                                      className={View.classes('site-row', 'view-writingportalflow')}
                                      style={View.style('gap:12px;')}
                                    >
                                      <progress
                                        max={node.value === 'chart_doing' ? 150 : 250}
                                        value={Math.min(
                                          countWords(visibleActiveDraft.response),
                                          node.value === 'chart_doing' ? 150 : 250,
                                        )}
                                        className="view-writingportalflow"
                                        style={View.style('flex:1;height:7px;accent-color:#2563d9;')}
                                      />
                                      <span className={View.classes('site-note', 'view-writingportalflow')}>
                                        {countWords(visibleActiveDraft.response)}
                                        {' / '}
                                        {node.value === 'chart_doing' ? 150 : 250} {s.value.wordCounter}
                                      </span>
                                    </div>
                                    <div
                                      className={View.classes('site-row', 'view-writingportalflow')}
                                      style={View.style('justify-content:space-between;')}
                                    >
                                      <span className={View.classes('site-note', 'view-writingportalflow')}>
                                        {node.value === 'chart_doing' ? s.value.minWords150 : s.value.minWords250}
                                      </span>
                                      <button
                                        disabled={busy.value || processing.value || !visibleActiveDraft.response.trim()}
                                        onClick={submitEssay}
                                        className={View.classes('site-btn primary', 'view-writingportalflow')}
                                      >
                                        <WandSparkles size={15} />
                                        {f.value.submit}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              ) : (
                                <div className={View.classes('site-empty', 'view-writingportalflow')}>
                                  {s.value.noData}
                                </div>
                              )}
                            </>
                          ) : (
                            <>
                              {node.value === 'drill_config' || node.value === 'drill_generating' ? (
                                <>
                                  <div className={View.classes('site-head', 'view-writingportalflow')}>
                                    <div className="view-writingportalflow">
                                      <a
                                        href="/writing"
                                        className={View.classes('site-btn sm', 'view-writingportalflow')}
                                        style={View.style('margin-bottom:8px;')}
                                      >
                                        <ArrowLeft size={14} />
                                        {s.value.writing}
                                      </a>
                                      <h1 className="view-writingportalflow">
                                        {f.value.drill} ·
                                        {s.value.configPanel}
                                      </h1>
                                    </div>
                                  </div>
                                  <div
                                    className={View.classes('site-panel', 'view-writingportalflow')}
                                    style={View.style('display:grid;gap:14px;max-width:720px;')}
                                  >
                                    <label className={View.classes('site-field', 'view-writingportalflow')}>
                                      <span className="view-writingportalflow">{w.value.drillCount}</span>
                                      <input
                                        type="number"
                                        min="1"
                                        max="10"
                                        step="1"
                                        disabled={busy.value}
                                        className="view-writingportalflow"
                                        value={questionCount.value ?? ''}
                                        onInput={(__event) => {
                                          questionCount.value = View.inputValue(
                                            __event.currentTarget,
                                            questionCount.value,
                                          );
                                        }}
                                      />
                                    </label>
                                    <fieldset className="view-writingportalflow">
                                      <legend className={View.classes('site-note', 'view-writingportalflow')}>
                                        {w.value.drillCategories}
                                      </legend>
                                      <div className={View.classes('site-row', 'view-writingportalflow')}>
                                        {View.items(topics.slice(1)).map((topic, __index) => (
                                          <View.Fragment key={View.keyFor(__index)}>
                                            {
                                              <button
                                                aria-pressed={categories.value.includes(topic)}
                                                disabled={busy.value}
                                                onClick={() =>
                                                  (categories.value = categories.value.includes(topic)
                                                    ? categories.value.filter((v) => v !== topic)
                                                    : [...categories.value, topic])
                                                }
                                                className={View.classes(
                                                  'site-btn sm',
                                                  categories.value.includes(topic) && 'primary',
                                                  'view-writingportalflow',
                                                )}
                                              >
                                                {writingLabel(topic)}
                                              </button>
                                            }
                                          </View.Fragment>
                                        ))}
                                      </div>
                                    </fieldset>
                                    {generation()}
                                    <button
                                      disabled={
                                        busy.value ||
                                        !Number.isInteger(questionCount.value) ||
                                        questionCount.value < 1 ||
                                        questionCount.value > 10
                                      }
                                      onClick={startDrill}
                                      className={View.classes('site-btn primary', 'view-writingportalflow')}
                                    >
                                      {s.value.startOpinionDrill}
                                      <ArrowRight size={15} />
                                    </button>
                                    {busy.value && <p role="status">{f.value.waiting} · {questionCount.value}</p>}
                                    {recoverable.value && !busy.value && (
                                      <button className="site-btn" onClick={() => recoverDrill(true)}>{f.value.retryDrill}</button>
                                    )}
                                  </div>
                                </>
                              ) : (
                                <>
                                  {node.value === 'drill_doing' && visibleDrill ? (
                                    (() => {
                                      const qs = visibleDrill.drillQuestions ?? [
                                        `State a clear thesis on ${visibleDrill.topic} in 1–2 sentences.`,
                                        `Write one developed supporting argument with a concrete example about ${visibleDrill.topic}.`,
                                        `Write one counter-argument and a short rebuttal for ${visibleDrill.topic}.`,
                                      ];
                                      return (
                                        <>
                                          <div className={View.classes('site-head', 'view-writingportalflow')}>
                                            <div className="view-writingportalflow">
                                              <a
                                                href={query.value.from === 'records' ? '/writing/ai-teachers/records' :
                                                  query.value.bankId ? '/practice/ai/bank?skill=writing' : '/writing/task2/opinion-drill'}
                                                className={View.classes('site-btn sm', 'view-writingportalflow')}
                                                style={View.style('margin-bottom:8px;')}
                                              >
                                                <ArrowLeft size={14} />
                                                {query.value.from === 'records' ? s.value.writingRecordsTitle : query.value.bankId ? s.value.backToBank : s.value.backToSetup}
                                              </a>
                                              <h1 className="view-writingportalflow">
                                                {f.value.drill} ·
                                                {Math.min(drillStep.value + 1, qs.length)}
                                                {' / '}
                                                {qs.length}
                                              </h1>
                                            </div>
                                          </div>
                                          <div
                                            className={View.classes('site-panel', 'view-writingportalflow')}
                                            style={View.style('display:grid;gap:12px;')}
                                          >
                                            <progress max={qs.length} value={drillStep.value} aria-label={f.value.drill} style={{ width: '100%' }} />
                                            {drillStep.value < qs.length ? (
                                              <>
                                                <p
                                                  className="view-writingportalflow"
                                                  style={View.style('font-size:15px;')}
                                                >
                                                  {qs[drillStep.value]}
                                                </p>
                                                <textarea
                                                  rows={5}
                                                  disabled={busy.value}
                                                  className={View.classes('editor', 'view-writingportalflow')}
                                                  value={visibleDrill.drillInput ?? ''}
                                                  onInput={(__event) => {
                                                    visibleDrill.drillInput = View.inputValue(
                                                      __event.currentTarget,
                                                      visibleDrill.drillInput,
                                                    );
                                                  }}
                                                />
                                                <div className={View.classes('site-row', 'view-writingportalflow')}>
                                                  <span className={View.classes('site-note', 'view-writingportalflow')}>
                                                    {countWords(visibleDrill.drillInput ?? '')} {s.value.wordCounter}
                                                  </span>
                                                  <button
                                                    disabled={busy.value || !visibleDrill.drillInput?.trim()}
                                                    onClick={() => saveDrill(qs[drillStep.value]!, qs.length, true)}
                                                    className={View.classes(
                                                      'site-btn primary sm',
                                                      'view-writingportalflow',
                                                    )}
                                                  >
                                                    {w.value.reviewDrill}
                                                  </button>
                                                  <button
                                                    disabled={busy.value || !visibleDrill.drillInput?.trim()}
                                                    onClick={() => saveDrill(qs[drillStep.value]!, qs.length, false)}
                                                    className={View.classes('site-btn sm', 'view-writingportalflow')}
                                                  >
                                                    <Check size={14} />
                                                    {s.value.saveAndNext}
                                                  </button>
                                                </div>
                                              </>
                                            ) : null}
                                            <WorkflowPipelineBar meta={wfMeta.value} />
                                            {errorMsg.value ? (
                                              <p
                                                role="alert"
                                                className={View.classes('site-alert error', 'view-writingportalflow')}
                                              >
                                                {errorMsg.value}
                                              </p>
                                            ) : null}
                                            {View.items(drillAnswers.value).map((item, idx) => (
                                              <View.Fragment key={View.keyFor(idx)}>
                                                {
                                                  <div
                                                    className={View.classes('site-list-row', 'view-writingportalflow')}
                                                    style={View.style('display:grid;gap:6px;')}
                                                  >
                                                    <strong className="view-writingportalflow">
                                                      {'#'}
                                                      {idx + 1}
                                                      {' · '}
                                                      {item.prompt}
                                                    </strong>
                                                    <p className={View.classes('site-note', 'view-writingportalflow')}>
                                                      {item.answer}
                                                    </p>
                                                    {item.feedback ? (
                                                      <p
                                                        className="view-writingportalflow"
                                                        style={View.style('white-space:pre-wrap;')}
                                                      >
                                                        {item.feedback}
                                                      </p>
                                                    ) : null}
                                                  </div>
                                                }
                                              </View.Fragment>
                                            ))}
                                            {drillStep.value === qs.length ? (
                                              <>
                                                {visibleDrill.drillFeedback ? (
                                                  <div
                                                    className={View.classes(
                                                      'site-alert info',
                                                      'view-writingportalflow',
                                                    )}
                                                    style={View.style('white-space:pre-wrap;')}
                                                  >
                                                    {visibleDrill.drillFeedback}
                                                  </div>
                                                ) : null}
                                                <button
                                                  disabled={busy.value}
                                                  onClick={reviewDrill}
                                                  className={View.classes(
                                                    'site-btn primary sm',
                                                    'view-writingportalflow',
                                                  )}
                                                >
                                                  {w.value.reviewDrill}
                                                </button>
                                                <button
                                                  disabled={busy.value}
                                                  onClick={() => {
                                                    visibleDrill.drillFeedback = '';
                                                    visibleDrill.drillAnswers = [];
                                                    visibleDrill.response = '';
                                                    visibleDrill.submittedAt = null;
                                                  }}
                                                  className={View.classes('site-btn sm', 'view-writingportalflow')}
                                                  style={View.style('width:fit-content;')}
                                                >
                                                  {s.value.resetAttempt}
                                                </button>
                                              </>
                                            ) : null}
                                          </div>
                                        </>
                                      );
                                    })()
                                  ) : (
                                    <>
                                      {node.value === 'drill_doing' ? (
                                        <>
                                          <a
                                            href="/practice/ai/bank?skill=writing"
                                            className={View.classes('site-btn sm', 'view-writingportalflow')}
                                          >
                                            {s.value.backToBank}
                                          </a>
                                          <div className={View.classes('site-empty', 'view-writingportalflow')}>
                                            {s.value.noData}
                                          </div>
                                        </>
                                      ) : (
                                        <>
                                          {node.value === 'chat_config' ? (
                                            <>
                                              <div className={View.classes('site-head', 'view-writingportalflow')}>
                                                <div className="view-writingportalflow">
                                                  <a
                                                    href="/writing"
                                                    className={View.classes('site-btn sm', 'view-writingportalflow')}
                                                    style={View.style('margin-bottom:8px;')}
                                                  >
                                                    <ArrowLeft size={14} />
                                                    {s.value.writing}
                                                  </a>
                                                  <h1 className="view-writingportalflow">
                                                    {s.value.tabChat}
                                                    {' · '}
                                                    {s.value.configPanel}
                                                  </h1>
                                                </div>
                                              </div>
                                              <div
                                                className={View.classes('site-panel', 'view-writingportalflow')}
                                                style={View.style('display:grid;gap:12px;max-width:560px;')}
                                              >
                                                <label className={View.classes('site-field', 'view-writingportalflow')}>
                                                  <span className="view-writingportalflow">{s.value.topic}</span>
                                                  <input
                                                    className="view-writingportalflow"
                                                    value={chatTopic.value ?? ''}
                                                    onInput={(__event) => {
                                                      chatTopic.value = View.inputValue(
                                                        __event.currentTarget,
                                                        chatTopic.value,
                                                      );
                                                    }}
                                                  />
                                                </label>
                                                <label className={View.classes('site-field', 'view-writingportalflow')}>
                                                  <span className="view-writingportalflow">
                                                    {s.value.importPlanVocab}
                                                  </span>
                                                  <select
                                                    onChange={(event) => {
                                                      const plan = ext.value.plans.find(
                                                        (item) => item.id === event.currentTarget.value,
                                                      );
                                                      if (plan)
                                                        vocabulary.value = [
                                                          vocabulary.value,
                                                          ...plan.words.map((entry) => entry.word),
                                                        ]
                                                          .filter(Boolean)
                                                          .join('\n');
                                                      event.currentTarget.value = '';
                                                    }}
                                                    className="view-writingportalflow"
                                                  >
                                                    <option value="" className="view-writingportalflow">
                                                      {'—'}
                                                    </option>
                                                    {View.items(ext.value.plans).map((plan, __index) => (
                                                      <View.Fragment key={View.keyFor(__index)}>
                                                        {
                                                          <option value={plan.id} className="view-writingportalflow">
                                                            {plan.name}
                                                          </option>
                                                        }
                                                      </View.Fragment>
                                                    ))}
                                                  </select>
                                                </label>
                                                <label className={View.classes('site-field', 'view-writingportalflow')}>
                                                  <span className="view-writingportalflow">{s.value.customVocab}</span>
                                                  <textarea
                                                    rows={4}
                                                    placeholder={w.value.chatHelp}
                                                    className="view-writingportalflow"
                                                    value={vocabulary.value ?? ''}
                                                    onInput={(__event) => {
                                                      vocabulary.value = View.inputValue(
                                                        __event.currentTarget,
                                                        vocabulary.value,
                                                      );
                                                    }}
                                                  />
                                                </label>
                                                <WritingModel ext={ext.value} />
                                                <button
                                                  disabled={!chatTopic.value.trim()}
                                                  onClick={startChat}
                                                  className={View.classes('site-btn primary', 'view-writingportalflow')}
                                                >
                                                  {s.value.openChatBtn}
                                                  <ArrowRight size={15} />
                                                </button>
                                              </div>
                                            </>
                                          ) : (
                                            <>
                                              {node.value === 'chat_doing' ? (
                                                <>
                                                  <div className={View.classes('site-head', 'view-writingportalflow')}>
                                                    <div className="view-writingportalflow">
                                                      <a
                                                        href={query.value.from === 'records' ? '/writing/ai-teachers/records' : query.value.bankId ? '/practice/ai/bank?skill=writing' : '/writing/chat-config'}
                                                        className={View.classes(
                                                          'site-btn sm',
                                                          'view-writingportalflow',
                                                        )}
                                                        style={View.style('margin-bottom:8px;')}
                                                      >
                                                        <ArrowLeft size={14} />
                                                        {query.value.from === 'records' ? s.value.writingRecordsTitle : query.value.bankId ? s.value.backToBank : s.value.backToSetup}
                                                      </a>
                                                      <h1 className="view-writingportalflow">{s.value.tabChat}</h1>
                                                    </div>
                                                  </div>
                                                  {visibleChat ? (
                                                    <div
                                                      className={View.classes('site-panel', 'view-writingportalflow')}
                                                      style={View.style(
                                                        'display:grid;gap:12px;overflow-wrap:anywhere;',
                                                      )}
                                                    >
                                                      <strong className="view-writingportalflow">
                                                        {visibleChat.prompt}
                                                      </strong>
                                                      {visibleChat.chatVocabulary?.length ? (
                                                        <>
                                                          <strong>{f.value.used} · {wordUsage.value.filter((entry) => entry.count > 0).length} / {wordUsage.value.length}</strong>
                                                          <label
                                                            className={View.classes(
                                                              'site-field',
                                                              'view-writingportalflow',
                                                            )}
                                                          >
                                                            <span className="view-writingportalflow">
                                                              {s.value.customVocab}
                                                            </span>
                                                            <input
                                                              type="search"
                                                              placeholder={w.value.chatSearch}
                                                              className="view-writingportalflow"
                                                              value={wordSearch.value ?? ''}
                                                              onInput={(__event) => {
                                                                wordSearch.value = View.inputValue(
                                                                  __event.currentTarget,
                                                                  wordSearch.value,
                                                                );
                                                              }}
                                                            />
                                                          </label>
                                                          <div
                                                            className={View.classes(
                                                              'site-row',
                                                              'view-writingportalflow',
                                                            )}
                                                          >
                                                            {View.items(words.value).map((entry, __index) => (
                                                              <View.Fragment key={View.keyFor(__index)}>
                                                                {
                                                                  <span
                                                                    className={View.classes(
                                                                      'site-pill',
                                                                      entry.count > 0 && 'green',
                                                                      'view-writingportalflow',
                                                                    )}
                                                                  >
                                                                    {entry.word}
                                                                    {' · '}
                                                                    {entry.count}
                                                                  </span>
                                                                }
                                                              </View.Fragment>
                                                            ))}
                                                          </div>
                                                        </>
                                                      ) : null}
                                                      <p
                                                        className={View.classes('site-note', 'view-writingportalflow')}
                                                      >
                                                        {s.value.chatInstruction}
                                                      </p>
                                                      {View.items(visibleChat.chatTurns ?? []).map((turn, __index) => (
                                                        <View.Fragment key={View.keyFor(__index)}>
                                                          {
                                                            <div
                                                              className={View.classes(
                                                                'site-list-row',
                                                                'view-writingportalflow',
                                                              )}
                                                              style={View.style('display:grid;gap:4px;')}
                                                            >
                                                              <span
                                                                className={View.classes(
                                                                  'site-pill',
                                                                  turn.role === 'tutor' && 'blue',
                                                                  'view-writingportalflow',
                                                                )}
                                                              >
                                                                {turn.role}
                                                              </span>
                                                              <p
                                                                className="view-writingportalflow"
                                                                style={View.style('white-space:pre-wrap;')}
                                                              >
                                                                {turn.text}
                                                              </p>
                                                              {turn.imageBase64?.startsWith(
                                                                'data:image/jpeg;base64,',
                                                              ) ? (
                                                                <img
                                                                  src={turn.imageBase64}
                                                                  alt={f.value.image}
                                                                  className="view-writingportalflow"
                                                                  style={View.style('max-width:100%;max-height:320px;')}
                                                                />
                                                              ) : null}
                                                            </div>
                                                          }
                                                        </View.Fragment>
                                                      ))}
                                                      <WorkflowPipelineBar meta={wfMeta.value} />
                                                      {errorMsg.value ? (
                                                        <div
                                                          role="alert"
                                                          className={View.classes(
                                                            'site-alert error',
                                                            'view-writingportalflow',
                                                          )}
                                                        >
                                                          {errorMsg.value}
                                                        </div>
                                                      ) : null}
                                                      {visibleChat.chatSummary ? (
                                                        <p
                                                          className={View.classes(
                                                            'site-alert info',
                                                            'view-writingportalflow',
                                                          )}
                                                          style={View.style('white-space:pre-wrap;')}
                                                        >
                                                          {visibleChat.chatSummary}
                                                        </p>
                                                      ) : null}
                                                      <label
                                                        className={View.classes('site-field', 'view-writingportalflow')}
                                                      >
                                                        <span className="view-writingportalflow">
                                                          {s.value.chatPoint}
                                                        </span>
                                                        <textarea
                                                          rows={4}
                                                          disabled={busy.value}
                                                          onKeyDown={(event) => {
                                                            if (event.ctrlKey && event.key === 'Enter')
                                                              void reviewPoint();
                                                          }}
                                                          className="view-writingportalflow"
                                                          value={chatInput.value ?? ''}
                                                          onInput={(__event) => {
                                                            chatInput.value = View.inputValue(
                                                              __event.currentTarget,
                                                              chatInput.value,
                                                            );
                                                          }}
                                                        />
                                                      </label>
                                                      <WritingImage
                                                        value={chatImage.value}
                                                        update={(value) => (chatImage.value = value)}
                                                        disabled={busy.value}
                                                        processing={processing.value}
                                                        bind_processing={(__next) => {
                                                          processing.value = __next;
                                                        }}
                                                      />
                                                      <div
                                                        className={View.classes('site-row', 'view-writingportalflow')}
                                                      >
                                                        <button
                                                          disabled={
                                                            busy.value ||
                                                            processing.value ||
                                                            (!chatImage.value &&
                                                              !chatInput.value.trim() &&
                                                              visibleChat.chatTurns?.at(-1)?.role !== 'user')
                                                          }
                                                          onClick={() => reviewPoint()}
                                                          className={View.classes(
                                                            'site-btn primary sm',
                                                            'view-writingportalflow',
                                                          )}
                                                        >
                                                          <WandSparkles size={14} />
                                                          {s.value.chatReview}
                                                        </button>
                                                        <button
                                                          disabled={
                                                            busy.value ||
                                                            processing.value ||
                                                            !visibleChat.chatTurns?.length
                                                          }
                                                          onClick={() => reviewPoint(true)}
                                                          className={View.classes(
                                                            'site-btn sm',
                                                            'view-writingportalflow',
                                                          )}
                                                        >
                                                          {w.value.chatSummary}
                                                        </button>
                                                        <button
                                                          disabled={busy.value || !visibleChat.chatTurns?.length}
                                                          onClick={() => {
                                                            if (!confirm(s.value.confirmDelete)) return;
                                                            visibleChat.chatTurns = [];
                                                            visibleChat.chatSummary = '';
                                                            visibleChat.submittedAt = null;
                                                            visibleChat.response = '';
                                                            visibleChat.updatedAt = Date.now();
                                                            wfMeta.value = null;
                                                            errorMsg.value = '';
                                                          }}
                                                          className={View.classes(
                                                            'site-btn sm',
                                                            'view-writingportalflow',
                                                          )}
                                                        >
                                                          {w.value.chatClear}
                                                        </button>
                                                      </div>
                                                    </div>
                                                  ) : (
                                                    <div
                                                      className={View.classes('site-empty', 'view-writingportalflow')}
                                                    >
                                                      {s.value.noData}
                                                    </div>
                                                  )}
                                                </>
                                              ) : null}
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
    })();
  };
});
export default WritingPortalFlow;
