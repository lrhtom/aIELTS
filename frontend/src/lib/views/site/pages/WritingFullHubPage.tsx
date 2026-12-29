import {studentData} from '../../../site/student';
import { writingFlow as f, writingLabel } from '../../../i18n/writingFlow';
import { fullDraft, submissionPath, type FullConfig, type FullPart } from '../../../site/writingFlow';
import { writingPath } from '../../../site/bank';
import WritingModel from './WritingModel';
import * as View from '../../../react/view';
import { onDestroy, tick } from '../../../react/view';
import { ArrowLeft, CirclePlay, FileCheck2, Plus } from 'lucide-react';
import { siteText as s } from '../../../i18n/site';
import { navigate, routeStore } from '../../../router';
import { links } from '../../../site/navigation';
import { countWords } from '../../../site/storage';
import { apiClient } from '../../../api';
import { writingText as w } from '../../../i18n/writing';
import { createWritingDraft, visuals, essays, topics } from '../../../site/writingWorkflow';
import WritingOptions from './WritingOptions';
import WorkflowPipelineBar from '../../../components/site/WorkflowPipelineBar';
import type {
  ExtendedSiteState,
  WritingTaskDraft,
  WritingTask1Type,
  WritingTask2Type,
  WorkflowRunMeta,
} from '../../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const WritingFullHubPage = View.component<ViewProps>(function WritingFullHubPage(__input) {
  const ext = View.prop(__input, 'ext');
  const setId = View.computed(() => routeStore.value.params.id ?? '');

  const name = View.state('');
  const type1 = View.state<WritingTask1Type>('random');
  const type2 = View.state<WritingTask2Type>('opinion');
  const topic = View.state('all');
  const instructions = View.state('');
  const sample = View.state(false);
  const generating = View.state<FullPart | null>(null);
  const failed = View.state<FullPart[]>([]);
  const meta = View.state<WorkflowRunMeta | null>(null);
  const localId = View.state('');
  const currentId = View.computed(() => setId.value || localId.value);
  const workspace=studentData()
 const sets=View.computed(()=>ext.value.writingSets??[])
 const saved=View.computed(()=>sets.value.find(entry=>entry.id===currentId.value))
 const drafts = View.computed(() => ext.value.writingDrafts);
  const first = View.computed(() => drafts.value.find((d) => d.id === 'ft1-' + currentId.value));
  const second = View.computed(() => drafts.value.find((d) => d.id === 'ft2-' + currentId.value));
  const recent = View.computed(() => [...new Map(drafts.value
    .filter((draft) => /^ft[12]-/.test(draft.id) && ['full_t1', 'full_t2'].includes(draft.taskKind))
    .map((draft) => [draft.id.slice(4), draft] as const))]);
  const current = View.computed(() => first.value ?? second.value ?? saved.value);
  const config = View.state<FullConfig>();
  const busy = View.computed(() => generating.value !== null);
  let controller = new AbortController();
  onDestroy(() => controller.abort());

  async function generate(parts: FullPart[]) {
    const options = saved.value?.setConfig ?? current.value?.setConfig ?? config.value;
    const sid = currentId.value;
    if (!options || !sid || busy.value) return;
    const title = current.value?.setName || name.value.trim() || s.value.fullSetTitle + ' · ' + sid.slice(0, 8);
    controller = new AbortController();
    const { signal } = controller;
    const settings = options.sample ? null : {
      csrfToken: apiClient.getCsrfToken(),
      signal,
      maxRetries: ext.value.aiRetryLimit,
      onUpdate: (value: WorkflowRunMeta) => (meta.value = value),
    };
    try {
      for (const part of parts) {
        if (signal.aborted || sid !== currentId.value) return;
        if (part === 'task1' ? first.value : second.value) continue;
        generating.value = part;
        meta.value = null;
        failed.value = failed.value.filter((entry) => entry !== part);
        const task = part === 'task1'
          ? { kind: part, subType: options.type1 } as const
          : { kind: part, subType: options.type2 } as const;
        try {
          if(settings)Object.assign(settings,{jobId:sid+'-'+part})
const draft = await createWritingDraft(task, part === 'task1' ? 'Task 1' : options.topic, options.instructions, settings);
          if (signal.aborted || sid !== currentId.value) return;
          if (!draft) throw new Error('Missing writing task');
          // Commit each part immediately so leaving during the next call keeps its sibling.
          const row = fullDraft(draft, sid, title, options);
          if (row.setConfig) row.setConfig.failed = failed.value[0];
          drafts.value.unshift(row);
if(saved.value){saved.value.errors=saved.value.errors.filter(it=>it!==part)}
workspace.save();void workspace.flush()
          const other = part === 'task1' ? second.value : first.value;
          if (other?.setConfig) delete other.setConfig.failed;
          await tick();
        } catch {
          if (signal.aborted || sid !== currentId.value) return;
          failed.value = [...failed.value, part];
 if(saved.value && !saved.value.errors.includes(part))saved.value.errors.push(part);
          if (current.value?.setConfig) current.value.setConfig.failed = part;
        }
      }
      if (!setId.value && current.value && sid === currentId.value && !signal.aborted) {
        navigate('/writing/full/' + encodeURIComponent(sid));
      }
    } finally {
      generating.value = null;
    }
  }

  function createFullSet() {
    if (busy.value) return;
    localId.value = crypto.randomUUID();
    failed.value = [];
    config.value = { type1: type1.value, type2: type2.value, sample: sample.value, topic: topic.value, instructions: instructions.value.trim() };
    const options=config.value!
 const choose=<T,>(items:readonly T[])=>items[Math.floor(Math.random()*items.length)]!
 if(options.type1==='random')options.type1=choose(visuals)
 if(options.type2==='random')options.type2=choose(essays)
 if(options.type2==='opinion')options.type2=choose(essays.slice(0,3))
 if(options.topic==='all')options.topic=choose(topics.slice(1))
 ;(ext.value.writingSets??=[]).unshift({id:localId.value,setName:name.value.trim()||s.value.fullSetTitle+' · '+localId.value.slice(0,8),setConfig:{...options},errors:[]})
 workspace.save();void workspace.flush()
 void generate(['task1', 'task2']);
  }

  function slot(part: FullPart, item?: WritingTaskDraft) {
    const isFirst = part === 'task1';
    const error = saved.value?.errors.includes(part) || failed.value.includes(part) || current.value?.setConfig?.failed === part;
    const label = isFirst ? 'Task 1 · 20 min · 150' : 'Task 2 · 40 min · 250';
    const status = item?.feedback ? s.value.done : item?.submittedAt ? s.value.pendingGrade
      : item?.response.trim() ? s.value.resumeAttempt : item ? f.value.ready : generating.value === part ? f.value.waiting
      : error ? f.value.failed : f.value.paused;
    return (
      <article className="site-panel" style={{ display: 'grid', alignContent: 'start', gap: 12 }}>
        <div className="site-row" style={{ justifyContent: 'space-between' }}>
          <strong>{label} {s.value.wordCounter}</strong>
          <span role="status" className={View.classes('site-pill', !!item && 'green')}>{status}</span>
        </div>
        {item ? (
          <>
            <p className="site-note">{item.prompt}</p>
            <span className="site-note">{countWords(item.response)} {s.value.wordCounter}</span>
            <div className="site-row">
              <a href={writingPath(item, true, false)} className="site-btn primary sm">
                <CirclePlay size={13} />{s.value.openEditor}
              </a>
              {item.submittedAt && <a className="site-btn sm" href={submissionPath(item)}>
                <FileCheck2 size={13} />{f.value.more}
              </a>}
              {item.feedback && <a href={writingPath(item, false, false)} className="site-btn sm">{w.value.report}</a>}
            </div>
          </>
        ) : (
          <>
            {error && generating.value !== part && <p className="site-alert error" role="alert">{w.value.error}</p>}
            {(config.value || current.value?.setConfig) && !busy.value && (
              <button className="site-btn" onClick={() => generate([part])}>{error ? f.value.retry : f.value.resume}</button>
            )}
          </>
        )}
      </article>
    );
  }
  return () => (
    <section className="site-page">
      <div className="site-head">
        <div>
          <button
            onClick={() => navigate(links.writing)}
            className="site-btn sm"
            style={View.style('margin-bottom:8px;')}
          >
            <ArrowLeft size={14} />
            {s.value.writing}
          </button>
          <h1>{current.value?.setName || s.value.fullSetTitle}</h1>
          <p>{w.value.fullHint}</p>
        </div>
        {setId.value ? (
          <a href="/writing/full" className="site-btn sm">
            <Plus size={14} />
            {s.value.createFullSet}
          </a>
        ) : null}
      </div>
      {!setId.value ? (
        <>
          <div className="site-panel">
            <div className="site-grid-2">
              <label className="site-field">
                <span>{'Task 1'}</span>
                <select
                  disabled={busy.value}
                  value={type1.value ?? ''}
                  onChange={(__event) => {
                    type1.value = View.inputValue(__event.currentTarget, type1.value);
                  }}
                >
                  {View.items(['random', ...visuals]).map((item, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>{<option value={item}>{writingLabel(item)}</option>}</View.Fragment>
                  ))}
                </select>
              </label>
              <label className="site-field">
                <span>{'Task 2'}</span>
                <select
                  disabled={busy.value}
                  value={type2.value ?? ''}
                  onChange={(__event) => {
                    type2.value = View.inputValue(__event.currentTarget, type2.value);
                  }}
                >
                  {View.items(['random', 'opinion', ...essays]).map((item, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {<option value={item}>{writingLabel(item === 'mixed' ? 'mixedEssay' : item)}</option>}
                    </View.Fragment>
                  ))}
                </select>
              </label>
              <label className="site-field">
                <span>{w.value.name}</span>
                <input
                  maxLength={120}
                  disabled={busy.value}
                  value={name.value ?? ''}
                  onInput={(__event) => {
                    name.value = View.inputValue(__event.currentTarget, name.value);
                  }}
                />
              </label>
              <label className="site-field">
                <span>
                  {'Task 2 · '}
                  {s.value.topic}
                </span>
                <select
                  disabled={busy.value}
                  value={topic.value ?? ''}
                  onChange={(__event) => {
                    topic.value = View.inputValue(__event.currentTarget, topic.value);
                  }}
                >
                  {View.items(topics).map((item, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>{<option value={item}>{writingLabel(item)}</option>}</View.Fragment>
                  ))}
                </select>
              </label>
            </div>
            {!sample.value && <WritingModel ext={ext.value} />}
            <p className="site-note">{f.value.recover}</p>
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
            <button disabled={busy.value} onClick={createFullSet} className="site-btn primary">
              <Plus size={14} />
              {s.value.createFullSet}
            </button>
          </div>
        </>
      ) : null}
      <WorkflowPipelineBar meta={meta.value} />
      {busy.value && <button className="site-btn sm" onClick={() => controller.abort()}>{f.value.cancel}</button>}
      {currentId.value && (current.value || config.value) ? (
        <div className="site-grid-2">
          {slot('task1', first.value)}
          {slot('task2', second.value)}
        </div>
      ) : setId.value ? <div className="site-empty">{s.value.noData}</div> : null}
      {!setId.value && <div className="site-list">
        {sets.value.filter(entry=>!recent.value.some(([id])=>id===entry.id)).map(entry=><a key={entry.id} href={'/writing/full/'+encodeURIComponent(entry.id)} className="site-list-row">{entry.setName} · {entry.errors.length?f.value.failed:f.value.paused}</a>)}
 {recent.value.map(([sid, draft]) => (
          <a key={sid} href={'/writing/full/' + encodeURIComponent(sid)} className="site-list-row">
            {draft.setName || draft.topic}
            {draft.setConfig?.failed && <span className="site-pill">{f.value.failed} · {draft.setConfig.failed}</span>}
          </a>
        ))}
      </div>}
    </section>
  );
});
export default WritingFullHubPage;
