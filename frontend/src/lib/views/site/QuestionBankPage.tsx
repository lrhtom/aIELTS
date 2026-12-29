import { repeatSpeaking } from './pages/SpeakingSession';
import {localeStore} from '../../i18n'
import {catalog,claimPublication,sourceFor,type Publication} from '../../site/published'
import * as View from '../../react/view';
import './QuestionBankPage.css';
import {
  Bookmark,
  CirclePlay,
  Copy,
  Headphones,
  BookOpen,
  Mic,
  PenLine,
  Search,
  Star,
  Timer,
  Trash2,
} from 'lucide-react';
import { siteText as s } from '../../i18n/site';
import { tick } from '../../react/view';
import { authStore } from '../../auth';
import { navigate, routeStore, replaceAddress } from '../../router';
import { copyPaper, copyPractice, practiceId, resetPractice, writingPath } from '../../site/bank';
import { papers, startPaper, type PaperSkill } from '../../site/papers';
import Practice from '../teacher/Practice';
import PracticeHistory from './pages/PracticeHistory';
import { currentPart } from '../teacher/exams';
import { paperLabel } from '../../i18n/paperLabels';
import { jobText as jobs } from '../../i18n/paperJobs';
import { activeRun, canGenerate, failureMessage, runPaperJob, taskStatus, type PaperJob } from '../../site/paperJobs';
import { readySkills, type PreparedExam } from './pages/MockPaper';
import WorkflowPipelineBar from '../../components/site/WorkflowPipelineBar';
import type { ExtendedSiteState, Skill } from '../../site/types';
import { bankEntries, type Study, type Attempt } from '../teacher/study';

type BankSkill = 'all' | Skill | 'mock';

interface BankCard {
  id: string;
  skill: Skill | 'mock';
  title: string;
  subtitle: string;
  source: 'local' | 'workflow' | 'legacy';
  status: 'ready' | 'draft' | 'done' | 'running' | 'failed';
  job?: PaperJob;
  favorite: number;
  isCopy?: boolean;
  paper?: PaperSkill;
  template: boolean;
  createdAt: number;
  href: string;
  canClone: boolean;
  canDelete: boolean;
}
type ViewProps = {
  study: Study;
  ext: ExtendedSiteState;
};
const QuestionBankPage = View.component<ViewProps>(function QuestionBankPage(__input) {
  const study = View.prop(__input, 'study');
  const ext = View.prop(__input, 'ext');

  const query = View.computed(() => routeStore.value.query);
  const isAdmin = View.computed(() => authStore.value.user?.role === 'admin');
  const tabs: BankSkill[] = ['all', 'listening', 'reading', 'writing', 'speaking', 'mock'];
  const skillTab = View.editable(() => tabs.find((tab) => tab === query.value.skill) ?? 'all');
  const legacy = View.computed(() => bankEntries(study.value));
  const selected = View.computed(() => legacy.value.find((entry) => entry.attempt.id === query.value.legacy));

  function selectTab(tab: BankSkill) {
    skillTab.value = tab;
    replaceAddress('/practice/ai/bank' + (tab === 'all' ? '' : '?skill=' + tab));
  }

  async function addLegacy(skill: Skill, attempt: Attempt) {
    study.value.archive.unshift({ skill, attempt });
    await tick();
    navigate('/practice/ai/bank?skill=' + skill + '&legacy=' + encodeURIComponent(attempt.id));
  }
  const filterMode = View.state<'all' | 'favorites' | 'templates' | 'history'>('all');
  const searchQuery = View.state('');
  const statusMsg = View.state('');
 const zhBank=View.computed(()=>localeStore.value.startsWith('zh'))
 const publications=View.state<Publication[]>([])
 const publishing=View.state(false)
 const activePublications=View.computed(()=>publications.value.filter(item=>item.data&&(skillTab.value==='all'||skillTab.value===item.skill)))
 async function refreshCatalog(body?:object){
 try{publications.value=(await catalog(body)).items;return true}
 catch{statusMsg.value=s.value.loadFailed;return false}
 }
 View.onMount(()=>{if(authStore.value.user)void refreshCatalog()})
 function published(card:BankCard){return publications.value.some(item=>item.source===card.id &&item.skill===card.skill)}
 async function publish(card:BankCard){
 if(!isAdmin.value||card.skill==='mock'||publishing.value)return
 const withdraw=published(card)
 if(!confirm(withdraw?(zhBank.value?'下架此公开模板？':'Withdraw publication?'):(zhBank.value?'将题目、材料及标准答案公开给所有登录用户，替换此科的旧模板？':'Publish materials and answer keys to all accounts and replace the current version?')))return
 const version=publications.value.find(item=>item.skill===card.skill)
 publishing.value=true
 const ok=await refreshCatalog({skill:card.skill,revision:version?.revision??0,source:withdraw?'':card.id,data:withdraw?undefined:sourceFor(ext.value,card.skill,card.id,!!card.paper)})
 publishing.value=false
 if(ok)statusMsg.value=s.value.templateSaved
 }
 async function claim(item:Publication){
 if(publishing.value)return
 publishing.value=true
 const ok=await refreshCatalog()
 publishing.value=false
 const current=publications.value.find(row=>row.skill===item.skill&&row.revision===item.revision)
 if(!ok || !current?.data){statusMsg.value=s.value.loadFailed;return}
 const target=claimPublication(ext.value,current)
 if(target)navigate(target)
 }
 

  const cards = View.computed<BankCard[]>(() => {
    const out: BankCard[] = [];

    for (const skill of ['reading', 'listening'] as const) {
      const template = papers[skill];
      const count = template.parts.reduce((total, part) => total + part.questions.length, 0);
      const base = {
        skill,
        paper: skill,
        title: template.title,
        subtitle: s.value[skill] + ' · ' + count + ' ' + s.value.questionCount,
        source: 'local' as const,
        canClone: true,
      };
      const id = 'tp:' + skill;
      out.push({
        ...base,
        id,
        status: 'ready',
        template: true,
        favorite: ext.value.bankFavorites[id] ?? 0,
        createdAt: 0,
        canDelete: false,
        href: '',
      });
      const parts = skill === 'reading' ? ext.value.readingPassages : ext.value.listeningSections;
      const answers = skill === 'reading' ? ext.value.readingAnswers : ext.value.listeningAnswers;
      const paperIds = new Set(parts.map((part) => part.paperId));
      for (const paperId of paperIds) {
        if (!paperId) continue;
        const group = parts.filter((part) => part.paperId === paperId);
        const first = group[0];
        if (!first) continue;
        const total = group.reduce((sum, part) => sum + part.questions.length, 0);
        const answered = group.some((part) => part.submitted || part.questions.some((q) => answers[q.id]?.trim()));
        const key = 'pp:' + paperId;
        out.push({
          ...base,
          id: key,
          template: false,
          isCopy: Boolean(first.copyOf),
          source: first.source ?? 'local',
          title: first.customName || (first.source === 'workflow' || group.length === 1 ? first.title : template.title),
          subtitle: [s.value[skill] + ' · ' + total + ' ' + s.value.questionCount, first.customDescription].filter(Boolean).join(' · '),
          status: group.every((part) => part.submitted) ? 'done' : answered ? 'draft' : 'ready',
          favorite: ext.value.bankFavorites[key] ?? 0,
          createdAt: first.createdAt ?? 0,
          href:
            '/' +
            skill +
            (group.every((part) => part.submitted) ? '/result' : '') +
            '?bankId=' +
            encodeURIComponent(paperId),
          canDelete: true,
        });
      }
    }

    for (const p of ext.value.readingPassages) {
      if (p.paperId) continue;
      const answered = p.questions.some((q) => Boolean(ext.value.readingAnswers[q.id]?.trim()));
      out.push({
        id: `rd:${p.id}`,
        skill: 'reading',
        title: p.customName || `${p.label} · ${p.title}`,
        subtitle: [`${p.questions.length} ${s.value.questionCount}`, p.customDescription].filter(Boolean).join(' · '),
        source: p.source ?? 'local',
        status: p.submitted ? 'done' : answered ? 'draft' : 'ready',
        favorite: ext.value.bankFavorites[`rd:${p.id}`] ?? 0,
        template: ext.value.bankTemplates.reading === `rd:${p.id}`,
        isCopy: Boolean(p.copyOf),
        createdAt: p.createdAt ?? 0,
        href: (p.submitted ? '/reading/result' : '/reading') + '?bankId=' + encodeURIComponent(p.id),
        canClone: true,
        canDelete: !!p.copyOf || p.source === 'workflow',
      });
    }

    for (const sec of ext.value.listeningSections) {
      if (sec.paperId) continue;
      const answered = sec.questions.some((q) => Boolean(ext.value.listeningAnswers[q.id]?.trim()));
      out.push({
        id: `ls:${practiceId(sec)}`,
        skill: 'listening',
        title: sec.customName || sec.title,
        subtitle: [`${paperLabel(sec.scenario)} · ${sec.questions.length} ${s.value.questionCount}`, sec.customDescription].filter(Boolean).join(' · '),
        source: sec.source ?? 'local',
        status: sec.submitted ? 'done' : answered ? 'draft' : 'ready',
        favorite: ext.value.bankFavorites[`ls:${practiceId(sec)}`] ?? 0,
        template: ext.value.bankTemplates.listening === `ls:${practiceId(sec)}`,
        isCopy: Boolean(sec.copyOf),
        createdAt: sec.createdAt ?? 0,
        href: (sec.submitted ? '/listening/result' : '/listening') + '?bankId=' + encodeURIComponent(practiceId(sec)),
        canClone: true,
        canDelete: !!sec.copyOf || sec.source === 'workflow',
      });
    }

    for (const d of ext.value.writingDrafts) {
      out.push({
        id: `wr:${d.id}`,
        skill: 'writing',
        title: `${d.taskKind.toUpperCase()} · ${d.topic || d.subType}`,
        subtitle: d.prompt.slice(0, 120),
        source: d.source,
        status: d.feedback || d.submittedAt ? 'done' : d.response.trim() ? 'draft' : 'ready',
        favorite: ext.value.bankFavorites[`wr:${d.id}`] ?? 0,
        template: ext.value.bankTemplates.writing === `wr:${d.id}`,
        isCopy: Boolean(d.copyOf),
        createdAt: d.updatedAt,
        href: writingPath(d),
        canClone: true,
        canDelete: true,
      });
    }

    for (const sp of ext.value.speakingSessions) {
      out.push({
        id: `sp:${sp.id}`,
        skill: 'speaking',
        title: `${sp.mode.toUpperCase()} · ${sp.part.toUpperCase()}`,
        subtitle: sp.prompts[0] ?? '',
        source: sp.source,
        status: sp.submittedAt || sp.feedback ? 'done' : sp.turns.some((t) => t.role === 'candidate') ? 'draft' : 'ready',
        favorite: ext.value.bankFavorites[`sp:${sp.id}`] ?? 0,
        template: ext.value.bankTemplates.speaking === `sp:${sp.id}`,
        isCopy: Boolean(sp.copyOf),
        createdAt: sp.createdAt,
        href: (sp.submittedAt || sp.feedback ? '/speaking/summary' : '/speaking/chat') + '?bankId=' + encodeURIComponent(sp.id),
        canClone: true,
        canDelete: true,
      });
    }

    for (const job of study.value.paperJobs) {
      if (job.status === 'ready') continue;
      const skill = 'questionType' in job.config ? 'reading' : 'listening';
      const running = Boolean(activeRun(job.id));
      out.push({
        id: 'job:' + job.id,
        job,
        skill,
        title: job.config.customName || s.value[skill] + ' · ' + job.config.difficulty,
        subtitle: running ? jobs.value.working : failureMessage(job),
        source: 'workflow',
        status: running ? 'running' : 'failed',
        favorite: 0,
        template: false,
        createdAt: job.created,
        href: '',
        canClone: false,
        canDelete: !running,
      });
    }

    for (const exam of study.value.exams as PreparedExam[]) {
      const count = readySkills(exam);
      const incomplete = count < 4;
      const running = Boolean(activeRun(exam.id));
      const failed = exam.generation && Object.values(exam.generation.tasks).find((task) => taskStatus(exam.id, task) === 'failed');
      const description = count + '/4 ' + jobs.value.completed + (failed ? ' · ' + failureMessage(failed) : '');
      const next = currentPart(exam);
      out.push({
        id: `mk:${exam.id}`,
        skill: 'mock',
        title: exam.name,
        subtitle: incomplete ? description : next ? s.value[next.skill] + ' · ' + s.value.resumeAttempt : s.value.done,
        source: exam.generation?.workflow ? 'workflow' : 'local',
        status: incomplete ? (running ? 'running' : 'failed') : next ? 'draft' : 'done',
        favorite: ext.value.bankFavorites[`mk:${exam.id}`] ?? 0,
        template: false,
        createdAt: exam.created,
        href: `/mock/${exam.id}`,
        canClone: false,
        canDelete: !running,
      });
    }

    // Hide the four untouched examples while retaining older drafts.
    for (const entry of legacy.value) {
      const a = entry.attempt;
      const active = study.value.practice[entry.skill].id === a.id;
      if (active && !a.generated && !a.response && !a.feedback && !a.favorite && !a.template && !a.topic) continue;
      out.push({
        id: `lg:${entry.attempt.id}`,
        skill: entry.skill,
        title: `${s.value[entry.skill]} · ${s.value.legacyRecord}`,
        subtitle: entry.attempt.exercise.prompt.slice(0, 120),
        source: 'legacy',
        status: entry.attempt.feedback ? 'done' : entry.attempt.response.trim() ? 'draft' : 'ready',
        favorite: entry.attempt.favorite,
        template: entry.attempt.template && !ext.value.bankTemplates[entry.skill],
        createdAt: entry.attempt.created,
        href: '/practice/ai/bank?skill=' + entry.skill + '&legacy=' + encodeURIComponent(a.id),
        canClone: false,
        canDelete: !active,
      });
    }

    const pending = (card: BankCard) => Number(card.status === 'running' || card.status === 'failed');
    const just = (card: BankCard) => Number(card.id.slice(3) === query.value.just);
    return out.sort(
      (a, b) =>
        just(b) - just(a) ||
        pending(b) - pending(a) ||
        Number(b.template) - Number(a.template) ||
        b.favorite - a.favorite ||
        b.createdAt - a.createdAt,
    );
  });

  const filtered = View.computed(() =>
    cards.value.filter((c) => {
      if (skillTab.value !== 'all' && c.skill !== skillTab.value) return false;
      if (filterMode.value === 'favorites' && !c.favorite) return false;
      if (filterMode.value === 'templates' && !c.template) return false;
      if (filterMode.value === 'history' && c.status === 'ready') return false;
      const q = searchQuery.value.trim().toLowerCase();
      if (!q) return true;
      return `${c.title} ${c.subtitle} ${c.skill}`.toLowerCase().includes(q);
    }),
  );

  function iconFor(skill: Skill | 'mock') {
    if (skill === 'reading') return BookOpen;
    if (skill === 'listening') return Headphones;
    if (skill === 'writing') return PenLine;
    if (skill === 'speaking') return Mic;
    return Timer;
  }

  function toggleFav(card: BankCard) {
    if (card.source === 'legacy') {
      const target = legacy.value.find((x) => `lg:${x.attempt.id}` === card.id);
      if (target) target.attempt.favorite = target.attempt.favorite ? 0 : Date.now();
      return;
    }
    if (card.favorite) delete ext.value.bankFavorites[card.id];
    else ext.value.bankFavorites[card.id] = Date.now();
  }

  function toggleTemplate(card: BankCard) {
    if (!isAdmin.value || card.skill === 'mock' || card.isCopy) return;
    const enable = !card.template;
    for (const item of legacy.value) {
      if (item.skill === card.skill) item.attempt.template = enable && card.id === 'lg:' + item.attempt.id;
    }
    if (enable && card.source !== 'legacy') ext.value.bankTemplates[card.skill] = card.id;
    else delete ext.value.bankTemplates[card.skill];
    statusMsg.value = s.value.templateSaved;
  }

  async function cloneCard(card: BankCard) {
    const sourceId = card.id.slice(3);
    let href: string;
    if (card.paper && card.template) {
      href = startPaper(ext.value, card.paper);
    } else if (card.paper) {
      let paperId: string | undefined;
      if (card.paper === 'reading') {
        const copies = copyPaper(View.snapshot(ext.value.readingPassages.filter((part) => part.paperId === sourceId)));
        paperId = copies[0]?.paperId;
        ext.value.readingPassages.unshift(...copies);
      } else {
        const copies = copyPaper(
          View.snapshot(ext.value.listeningSections.filter((part) => part.paperId === sourceId)),
        );
        paperId = copies[0]?.paperId;
        ext.value.listeningSections.unshift(...copies);
      }
      if (!paperId) return;
      href = '/' + card.paper + '?bankId=' + paperId;
    } else if (card.skill === 'reading') {
      const src = ext.value.readingPassages.find((p) => p.id === sourceId);
      if (!src) return;
      const copy = copyPractice(View.snapshot(src));
      ext.value.readingPassages.unshift(copy);
      href = '/reading?bankId=' + copy.id;
    } else if (card.skill === 'listening') {
      const src = ext.value.listeningSections.find((sec) => practiceId(sec) === sourceId);
      if (!src) return;
      const copy = copyPractice(View.snapshot(src));
      ext.value.listeningSections.unshift(copy);
      href = '/listening?bankId=' + practiceId(copy);
    } else if (card.skill === 'writing') {
      const src = ext.value.writingDrafts.find((d) => d.id === sourceId);
      if (!src) return;
      const copy = {
        ...View.snapshot(src),
        id: crypto.randomUUID(),
        copyOf: src.id,
        response: '',
        drillAnswers: [],
        drillInput: '',
        drillFeedback: '',
        chatSummary: '',
        chatTurns: [],
        favorite: false,
        feedback: '',
        assessmentHistory: [],
        submittedAt: null,
        updatedAt: Date.now(),
      };
      ext.value.writingDrafts.unshift(copy);
      href = writingPath(copy);
    } else if (card.skill === 'speaking') {
      const src = ext.value.speakingSessions.find((sp) => sp.id === sourceId);
      if (!src) return;
      const copy = repeatSpeaking(src);
      const id = copy.id;
      ext.value.speakingSessions.unshift(copy);
      href = '/speaking/chat?bankId=' + id;
    } else return;
    await tick();
    navigate(href);
  }

  function deleteCard(card: BankCard) {
    if(published(card))return;
 if (!card.canDelete || !confirm(s.value.confirmDelete)) return;
    if (card.job) {
      if (activeRun(card.job.id)) return;
      const index = study.value.paperJobs.findIndex((job) => job.id === card.job?.id);
      if (index >= 0) study.value.paperJobs.splice(index, 1);
      return;
    }
    delete ext.value.bankFavorites[card.id];
    if (card.skill !== 'mock' && ext.value.bankTemplates[card.skill] === card.id)
      delete ext.value.bankTemplates[card.skill];
    if (card.paper) {
      const paperId = card.id.slice(3);
      const parts = card.paper === 'reading' ? ext.value.readingPassages : ext.value.listeningSections;
      for (const part of parts.filter((p) => p.paperId === paperId)) resetPractice(part, ext.value);
      if (card.paper === 'reading')
        ext.value.readingPassages = ext.value.readingPassages.filter((part) => part.paperId !== paperId);
      else ext.value.listeningSections = ext.value.listeningSections.filter((part) => part.paperId !== paperId);
    } else if (card.id.startsWith('rd:')) {
      const part = ext.value.readingPassages.find((p) => p.id === card.id.slice(3));
      if (part) resetPractice(part, ext.value);
      ext.value.readingPassages = ext.value.readingPassages.filter((p) => `rd:${p.id}` !== card.id);
    } else if (card.id.startsWith('ls:')) {
      const part = ext.value.listeningSections.find((sec) => practiceId(sec) === card.id.slice(3));
      if (part) resetPractice(part, ext.value);
      ext.value.listeningSections = ext.value.listeningSections.filter((sec) => `ls:${practiceId(sec)}` !== card.id);
    } else if (card.id.startsWith('wr:')) {
      ext.value.writingDrafts = ext.value.writingDrafts.filter((d) => `wr:${d.id}` !== card.id);
    } else if (card.id.startsWith('sp:')) {
      ext.value.speakingSessions = ext.value.speakingSessions.filter((sp) => `sp:${sp.id}` !== card.id);
    } else if (card.id.startsWith('mk:')) {
      study.value.exams = study.value.exams.filter((ex) => `mk:${ex.id}` !== card.id);
    } else if (card.id.startsWith('lg:')) {
      study.value.archive = study.value.archive.filter((a) => `lg:${a.attempt.id}` !== card.id);
    }
  }
  return () => {
    const visibleSelected = selected.value;
    return (
      <section className={View.classes('site-page', 'view-questionbankpage')}>
        {query.value.history ? (
          <PracticeHistory id={query.value.history} skill={skillTab.value} />
        ) : (
          <>
            {query.value.legacy ? (
              <>
                <a
                  href={'/practice/ai/bank?skill=' + skillTab.value}
                  className={View.classes('site-btn sm', 'view-questionbankpage')}
                >
                  {s.value.backToBank}
                </a>
                {visibleSelected ? (
                  <Practice
                    key={visibleSelected.attempt.id}
                    skill={visibleSelected.skill}
                    replace={(attempt) => addLegacy(visibleSelected.skill, attempt)}
                    attempt={visibleSelected.attempt}
                    bind_attempt={(__next) => {
                      visibleSelected.attempt = __next;
                    }}
                  />
                ) : (
                  <div className={View.classes('site-empty', 'view-questionbankpage')}>{s.value.noData}</div>
                )}
              </>
            ) : (
              <>
                <div className={View.classes('site-head', 'view-questionbankpage')}>
                  <div className="view-questionbankpage">
                    <h1 className="view-questionbankpage">{s.value.collection}</h1>
                    <p className="view-questionbankpage">{s.value.bankSubtitle}</p>
                  </div>
                  <span className={View.classes('site-pill blue', 'view-questionbankpage')}>
                    {filtered.value.length}
                    {' / '}
                    {cards.value.length}
                  </span>
                </div>
                 {activePublications.value.length>0 && <div className="site-row"><strong>{zhBank.value?'公开模板':'Published templates'}</strong>{activePublications.value.map(item=><button key={item.skill} className="site-btn sm" disabled={publishing.value} onClick={()=>claim(item)}>{s.value[item.skill]} · {s.value.useTemplate}</button>)}</div>}
 {statusMsg.value ? (
                  <div role="status" className={View.classes('site-alert info', 'view-questionbankpage')}>
                    {statusMsg.value}
                  </div>
                ) : null}
                <div role="tablist" className={View.classes('site-tabs', 'view-questionbankpage')}>
                  {View.items(tabs).map((tab, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {(() => {
                        const count =
                          tab === 'all' ? cards.value.length : cards.value.filter((c) => c.skill === tab).length;
                        return (
                          <button
                            aria-pressed={skillTab.value === tab}
                            onClick={() => selectTab(tab)}
                            className={View.classes('site-tab', 'view-questionbankpage')}
                          >
                            {tab === 'all' ? s.value.tabAll : s.value[tab]}
                            {' ('}
                            {count}
                            {') '}
                          </button>
                        );
                      })()}
                    </View.Fragment>
                  ))}
                </div>
                {authStore.value.user ? <PracticeHistory skill={skillTab.value} /> : null}
                <div
                  className={View.classes('site-row', 'view-questionbankpage')}
                  style={View.style('margin-bottom:14px;')}
                >
                  <div
                    className="view-questionbankpage"
                    style={View.style('position:relative;flex:1;min-width:200px;')}
                  >
                    <Search size={15} style={View.style('position:absolute;left:11px;top:11px;color:#667085;')} />
                    <input
                      type="search"
                      placeholder={s.value.search}
                      className={View.classes('inp', 'view-questionbankpage')}
                      style={View.style('padding-left:34px;')}
                      value={searchQuery.value ?? ''}
                      onInput={(__event) => {
                        searchQuery.value = View.inputValue(__event.currentTarget, searchQuery.value);
                      }}
                    />
                  </div>
                  <div className={View.classes('site-row', 'view-questionbankpage')}>
                    {View.items(['all', 'favorites', 'templates', 'history'] as const).map((f, __index) => (
                      <View.Fragment key={View.keyFor(__index)}>
                        {
                          <button
                            onClick={() => (filterMode.value = f)}
                            className={View.classes(
                              'site-btn sm',
                              filterMode.value === f && 'primary',
                              'view-questionbankpage',
                            )}
                          >
                            {f === 'all'
                              ? s.value.tabAll
                              : f === 'favorites'
                                ? s.value.tabFavorites
                                : f === 'templates'
                                  ? s.value.tabTemplates
                                  : s.value.tabHistory}
                          </button>
                        }
                      </View.Fragment>
                    ))}
                  </div>
                </div>
                <div className="view-questionbankpage" style={View.style('display:grid;gap:12px;')}>
                  {View.items(filtered.value).length ? (
                    View.items(filtered.value).map((card, __index) => (
                      <View.Fragment key={View.keyFor(card.id)}>
                        {(() => {
                          const Icon = iconFor(card.skill);
                          return (
                            <article
                              className={View.classes('site-panel', 'view-questionbankpage')}
                              style={View.style('display:grid;gap:10px;')}
                            >
                              <div
                                className={View.classes('site-row', 'view-questionbankpage')}
                                style={View.style('justify-content:space-between;')}
                              >
                                <span className={View.classes('site-row', 'view-questionbankpage')}>
                                  <Icon size={16} color="#2563d9" />
                                  <strong className="view-questionbankpage">{card.title}</strong>
                                  {card.isCopy ? (
                                    <span className={View.classes('site-pill', 'view-questionbankpage')}>
                                      {s.value.copyLabel}
                                    </span>
                                  ) : null}
                                  {card.template ? (
                                    <span className={View.classes('site-pill', 'view-questionbankpage')}>
                                      {s.value.tabTemplates}
                                    </span>
                                  ) : null}
                                  {card.source === 'workflow' ? (
                                    <span className={View.classes('site-pill blue', 'view-questionbankpage')}>
                                      {'Workflow'}
                                    </span>
                                  ) : null}
                                  {card.createdAt ? (
                                    <small className={View.classes('site-note', 'view-questionbankpage')}>
                                      {new Date(card.createdAt).toLocaleString()}
                                    </small>
                                  ) : null}
                                  <span
                                    className={View.classes(
                                      'site-pill',
                                      card.status === 'done' && 'green',
                                      (card.status === 'draft' || card.status === 'running') && 'amber',
                                      card.status === 'failed' && 'red',
                                      'view-questionbankpage',
                                    )}
                                  >
                                    {card.status === 'running' || card.status === 'failed' ? jobs.value[card.status] : card.status === 'done'
                                      ? s.value.done
                                      : card.status === 'draft'
                                        ? s.value.resumeAttempt
                                        : s.value.pending}
                                  </span>
                                </span>
                                <div
                                  className={View.classes('site-row', 'view-questionbankpage')}
                                  style={View.style('gap:5px;')}
                                >
                                  {!card.job && <button
                                    aria-pressed={Boolean(card.favorite)}
                                    aria-label={card.favorite ? s.value.unfavorite : s.value.favorite}
                                    onClick={() => toggleFav(card)}
                                    className={View.classes('site-btn sm', 'view-questionbankpage')}
                                  >
                                    <Star
                                      size={13}
                                      fill={card.favorite ? '#d97706' : 'none'}
                                      color={card.favorite ? '#d97706' : 'currentColor'}
                                    />
                                  </button>}
                                  {!card.job && isAdmin.value && card.skill !== 'mock' && !card.isCopy && !card.paper ? (
                                    <button
                                      aria-pressed={card.template}
                                      aria-label={s.value.localTemplate}
                                      onClick={() => toggleTemplate(card)}
                                      className={View.classes('site-btn sm', 'view-questionbankpage')}
                                    >
                                      <Bookmark
                                        size={13}
                                        fill={card.template ? '#2563d9' : 'none'}
                                        color={card.template ? '#2563d9' : 'currentColor'}
                                      />
                                    </button>
                                  ) : null}
                                   {isAdmin.value && !card.job && card.source!=='legacy' && card.skill!=='mock'&&!card.isCopy&&<button className="site-btn sm" disabled={publishing.value} onClick={()=>publish(card)}>{published(card)?(zhBank.value?'下架':'Withdraw'):(zhBank.value?'发布模板':'Publish')}</button>}
 {card.canDelete && !published(card) ? (
                                    <button
                                      aria-label={s.value.delete}
                                      onClick={() => deleteCard(card)}
                                      className={View.classes('site-btn sm', 'view-questionbankpage')}
                                    >
                                      <Trash2 size={13} />
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                              <p className={View.classes('site-note', 'view-questionbankpage')}>{card.subtitle}</p>
                              <div className={View.classes('site-row', 'view-questionbankpage')}>
                                {card.canClone && card.href ? (
                                  <button
                                    onClick={() => cloneCard(card)}
                                    className={View.classes('site-btn sm', 'view-questionbankpage')}
                                  >
                                    <Copy size={13} />
                                    {card.template ? s.value.useTemplate : s.value.copyPractice}
                                  </button>
                                ) : null}
                                {card.job ? (
                                  card.status === 'running' ? (
                                    <>
                                      <WorkflowPipelineBar meta={activeRun(card.job.id)?.meta ?? null} />
                                      <button className="site-btn sm" onClick={() => activeRun(card.job!.id)?.controller.abort()}>
                                        {jobs.value.cancel}
                                      </button>
                                    </>
                                  ) : (
                                    <>
                                      <span className="site-note">{jobs.value.cost}</span>
                                      <button className="site-btn primary sm" onClick={() => {
                                        if (card.job && canGenerate()) void runPaperJob(study.value.paperJobs, card.job, ext.value);
                                      }}>
                                        {jobs.value.retry}
                                      </button>
                                    </>
                                  )
                                ) : <button
                                  onClick={() => (card.href ? navigate(card.href) : cloneCard(card))}
                                  className={View.classes('site-btn primary sm', 'view-questionbankpage')}
                                >
                                  <CirclePlay size={13} />
                                  {card.status === 'running' || card.status === 'failed' ? jobs.value.details : !card.href
                                    ? s.value.useTemplate
                                    : card.status === 'done'
                                      ? s.value.viewAttempt
                                      : card.status === 'draft'
                                        ? s.value.resumeAttempt
                                        : s.value.open}
                                </button>}
                              </div>
                            </article>
                          );
                        })()}
                      </View.Fragment>
                    ))
                  ) : (
                    <div className={View.classes('site-empty', 'view-questionbankpage')}>
                      <p className="view-questionbankpage">{s.value.noData}</p>
                      <button
                        onClick={() => {
                          selectTab('all');
                          filterMode.value = 'all';
                          searchQuery.value = '';
                        }}
                        className={View.classes('site-btn sm', 'view-questionbankpage')}
                        style={View.style('margin-top:10px;')}
                      >
                        {s.value.clearFilters}
                      </button>
                    </div>
                  )}
                </div>
              </>
            )}
          </>
        )}
      </section>
    );
  };
});
export default QuestionBankPage;
