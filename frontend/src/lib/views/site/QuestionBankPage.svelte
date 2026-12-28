<script lang="ts">
  import { Bookmark, CirclePlay, Copy, Headphones, BookOpen, Mic, PenLine, Search, Star, Timer, Trash2 } from '@lucide/svelte';
  import { siteText as s } from '../../i18n/site';
  import { tick } from 'svelte';
  import { authStore } from '../../auth';
  import { navigate, routeStore, replaceAddress } from '../../router';
  import { copyPaper, copyPractice, practiceId, resetPractice, writingPath } from '../../site/bank';
  import { papers, startPaper, type PaperSkill } from '../../site/papers';
  import Practice from '../teacher/Practice.svelte';
  import PracticeHistory from './pages/PracticeHistory.svelte';
  import { currentPart } from '../teacher/exams';
  import type { ExtendedSiteState, Skill } from '../../site/types';
  import { bankEntries, type Study, type Attempt } from '../teacher/study';

  let {
    study = $bindable(),
    ext = $bindable(),
  }: {
    study: Study;
    ext: ExtendedSiteState;
  } = $props();

  type BankSkill = 'all' | Skill | 'mock';
  interface BankCard {
    id: string;
    skill: Skill | 'mock';
    title: string;
    subtitle: string;
    source: 'local' | 'workflow' | 'legacy';
    status: 'ready' | 'draft' | 'done';
    favorite: number;
    isCopy?: boolean;
    paper?: PaperSkill;
    template: boolean;
    createdAt: number;
    href: string;
    canClone: boolean;
    canDelete: boolean;
  }

  const query = $derived($routeStore.query);
  const isAdmin = $derived($authStore.user?.role === 'admin');
  const tabs: BankSkill[] = ['all', 'listening', 'reading', 'writing', 'speaking', 'mock'];
  let skillTab = $derived(tabs.find((tab) => tab === query.skill) ?? 'all');
  const legacy = $derived(bankEntries(study));
  const selected = $derived(legacy.find((entry) => entry.attempt.id === query.legacy));

  function selectTab(tab: BankSkill) {
    skillTab = tab;
    replaceAddress('/practice/ai/bank' + (tab === 'all' ? '' : '?skill=' + tab));
  }

  async function addLegacy(skill: Skill, attempt: Attempt) {
    study.archive.unshift({ skill, attempt });
    await tick();
    navigate('/practice/ai/bank?skill=' + skill + '&legacy=' + encodeURIComponent(attempt.id));
  }
  let filterMode = $state<'all' | 'favorites' | 'templates' | 'history'>('all');
  let searchQuery = $state('');
  let statusMsg = $state('');



  const cards = $derived.by<BankCard[]>(() => {
    const out: BankCard[] = [];

    for (const skill of ['reading', 'listening'] as const) {
      const template = papers[skill];
      const count = template.parts.reduce((total, part) => total + part.questions.length, 0);
      const base = {
        skill, paper: skill, title: template.title, subtitle: $s[skill] + ' · ' + count + ' ' + $s.questionCount,
        source: 'local' as const, canClone: true,
      };
      const id = 'tp:' + skill;
      out.push({
        ...base, id, status: 'ready', template: true, favorite: ext.bankFavorites[id] ?? 0,
        createdAt: 0, canDelete: false, href: '',
      });
      const parts = skill === 'reading' ? ext.readingPassages : ext.listeningSections;
      const answers = skill === 'reading' ? ext.readingAnswers : ext.listeningAnswers;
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
          ...base, id: key, template: false, isCopy: Boolean(first.copyOf),
          source: first.source ?? 'local',
          title: first.customName || (first.source === 'workflow' || group.length === 1 ? first.title : template.title),
          subtitle: $s[skill] + ' · ' + total + ' ' + $s.questionCount,
          status: group.every((part) => part.submitted) ? 'done' : answered ? 'draft' : 'ready',
          favorite: ext.bankFavorites[key] ?? 0, createdAt: first.createdAt ?? 0,
          href: '/' + skill + (group.every((part) => part.submitted) ? '/result' : '') + '?bankId=' + encodeURIComponent(paperId), canDelete: true,
        });
      }
    }

    for (const p of ext.readingPassages) {
      if (p.paperId) continue;
      const answered = p.questions.some((q) => Boolean(ext.readingAnswers[q.id]?.trim()));
      out.push({
        id: `rd:${p.id}`,
        skill: 'reading',
        title: p.customName || `${p.label} · ${p.title}`,
        subtitle: `${p.questions.length} ${$s.questionCount}`,
        source: p.source ?? 'local',
        status: p.submitted ? 'done' : answered ? 'draft' : 'ready',
        favorite: ext.bankFavorites[`rd:${p.id}`] ?? 0,
        template: ext.bankTemplates.reading === `rd:${p.id}`,
        isCopy: Boolean(p.copyOf),
        createdAt: p.createdAt ?? 0,
        href: (p.submitted ? '/reading/result' : '/reading') + '?bankId=' + encodeURIComponent(p.id),
        canClone: true,
        canDelete: !!p.copyOf || p.source === 'workflow',
      });
    }

    for (const sec of ext.listeningSections) {
      if (sec.paperId) continue;
      const answered = sec.questions.some((q) => Boolean(ext.listeningAnswers[q.id]?.trim()));
      out.push({
        id: `ls:${practiceId(sec)}`,
        skill: 'listening',
        title: sec.customName || sec.title,
        subtitle: `${sec.scenario} · ${sec.questions.length} ${$s.questionCount}`,
        source: sec.source ?? 'local',
        status: sec.submitted ? 'done' : answered ? 'draft' : 'ready',
        favorite: ext.bankFavorites[`ls:${practiceId(sec)}`] ?? 0,
        template: ext.bankTemplates.listening === `ls:${practiceId(sec)}`,
        isCopy: Boolean(sec.copyOf),
        createdAt: sec.createdAt ?? 0,
        href: (sec.submitted ? '/listening/result' : '/listening') + '?bankId=' + encodeURIComponent(practiceId(sec)),
        canClone: true,
        canDelete: !!sec.copyOf || sec.source === 'workflow',
      });
    }

    for (const d of ext.writingDrafts) {
      out.push({
        id: `wr:${d.id}`,
        skill: 'writing',
        title: `${d.taskKind.toUpperCase()} · ${d.topic || d.subType}`,
        subtitle: d.prompt.slice(0, 120),
        source: d.source,
        status: d.feedback || d.submittedAt ? 'done' : d.response.trim() ? 'draft' : 'ready',
        favorite: ext.bankFavorites[`wr:${d.id}`] ?? 0,
        template: ext.bankTemplates.writing === `wr:${d.id}`,
        isCopy: Boolean(d.copyOf),
        createdAt: d.updatedAt,
        href: writingPath(d),
        canClone: true,
        canDelete: true,
      });
    }

    for (const sp of ext.speakingSessions) {
      out.push({
        id: `sp:${sp.id}`,
        skill: 'speaking',
        title: `${sp.mode.toUpperCase()} · ${sp.part.toUpperCase()}`,
        subtitle: sp.prompts[0] ?? '',
        source: sp.source,
        status: sp.feedback ? 'done' : sp.turns.some((t) => t.role === 'candidate') ? 'draft' : 'ready',
        favorite: ext.bankFavorites[`sp:${sp.id}`] ?? 0,
        template: ext.bankTemplates.speaking === `sp:${sp.id}`,
        isCopy: Boolean(sp.copyOf),
        createdAt: sp.createdAt,
        href: (sp.feedback ? '/speaking/summary' : '/speaking/chat') + '?bankId=' + encodeURIComponent(sp.id),
        canClone: true,
        canDelete: true,
      });
    }

    for (const exam of study.exams) {
      const next = currentPart(exam);
      out.push({
        id: `mk:${exam.id}`,
        skill: 'mock',
        title: exam.name,
        subtitle: next ? `${$s[next.skill]} · ${next.state}` : $s.done,
        source: 'local',
        status: next ? 'draft' : 'done',
        favorite: ext.bankFavorites[`mk:${exam.id}`] ?? 0,
        template: false,
        createdAt: exam.created,
        href: `/mock/${exam.id}`,
        canClone: false,
        canDelete: true,
      });
    }

    // Hide the four untouched examples while retaining older drafts.
    for (const entry of legacy) {
      const a = entry.attempt;
      const active = study.practice[entry.skill].id === a.id;
      if (active && !a.generated && !a.response && !a.feedback && !a.favorite && !a.template && !a.topic) continue;
      out.push({
        id: `lg:${entry.attempt.id}`,
        skill: entry.skill,
        title: `${$s[entry.skill]} · ${$s.legacyRecord}`,
        subtitle: entry.attempt.exercise.prompt.slice(0, 120),
        source: 'legacy',
        status: entry.attempt.feedback ? 'done' : entry.attempt.response.trim() ? 'draft' : 'ready',
        favorite: entry.attempt.favorite,
        template: entry.attempt.template && !ext.bankTemplates[entry.skill],
        createdAt: entry.attempt.created,
        href: '/practice/ai/bank?skill=' + entry.skill + '&legacy=' + encodeURIComponent(a.id),
        canClone: false,
        canDelete: !active,
      });
    }

    const just = (card: BankCard) => Number(card.id.slice(3) === query.just);
    return out.sort((a, b) =>
      just(b) - just(a)
      || Number(b.template) - Number(a.template)
      || b.favorite - a.favorite
      || b.createdAt - a.createdAt,
    );
  });

  const filtered = $derived(
    cards.filter((c) => {
      if (skillTab !== 'all' && c.skill !== skillTab) return false;
      if (filterMode === 'favorites' && !c.favorite) return false;
      if (filterMode === 'templates' && !c.template) return false;
      if (filterMode === 'history' && c.status === 'ready') return false;
      const q = searchQuery.trim().toLowerCase();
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
      const target = legacy.find((x) => `lg:${x.attempt.id}` === card.id);
      if (target) target.attempt.favorite = target.attempt.favorite ? 0 : Date.now();
      return;
    }
    if (card.favorite) delete ext.bankFavorites[card.id];
    else ext.bankFavorites[card.id] = Date.now();
  }

  function toggleTemplate(card: BankCard) {
    if (!isAdmin || card.skill === 'mock' || card.isCopy) return;
    const enable = !card.template;
    for (const item of legacy) {
      if (item.skill === card.skill) item.attempt.template = enable && card.id === 'lg:' + item.attempt.id;
    }
    if (enable && card.source !== 'legacy') ext.bankTemplates[card.skill] = card.id;
    else delete ext.bankTemplates[card.skill];
    statusMsg = $s.templateSaved;
  }

  async function cloneCard(card: BankCard) {
    const sourceId = card.id.slice(3);
    let href: string;
    if (card.paper && card.template) {
      href = startPaper(ext, card.paper);
    } else if (card.paper) {
      let paperId: string | undefined;
      if (card.paper === 'reading') {
        const copies = copyPaper($state.snapshot(ext.readingPassages.filter((part) => part.paperId === sourceId)));
        paperId = copies[0]?.paperId;
        ext.readingPassages.unshift(...copies);
      } else {
        const copies = copyPaper($state.snapshot(ext.listeningSections.filter((part) => part.paperId === sourceId)));
        paperId = copies[0]?.paperId;
        ext.listeningSections.unshift(...copies);
      }
      if (!paperId) return;
      href = '/' + card.paper + '?bankId=' + paperId;
    } else if (card.skill === 'reading') {
      const src = ext.readingPassages.find((p) => p.id === sourceId);
      if (!src) return;
      const copy = copyPractice($state.snapshot(src));
      ext.readingPassages.unshift(copy);
      href = '/reading?bankId=' + copy.id;
    } else if (card.skill === 'listening') {
      const src = ext.listeningSections.find((sec) => practiceId(sec) === sourceId);
      if (!src) return;
      const copy = copyPractice($state.snapshot(src));
      ext.listeningSections.unshift(copy);
      href = '/listening?bankId=' + practiceId(copy);
    } else if (card.skill === 'writing') {
      const src = ext.writingDrafts.find((d) => d.id === sourceId);
      if (!src) return;
      const copy = {
        ...$state.snapshot(src), id: crypto.randomUUID(), copyOf: src.id,
        response: '', drillAnswers: [], drillInput: '', drillFeedback: '', chatSummary: '', chatTurns: [], favorite: false, feedback: '', submittedAt: null, updatedAt: Date.now(),
      };
      ext.writingDrafts.unshift(copy);
      href = writingPath(copy);
    } else if (card.skill === 'speaking') {
      const src = ext.speakingSessions.find((sp) => sp.id === sourceId);
      if (!src) return;
      const id = crypto.randomUUID();
      ext.speakingSessions.unshift({
        ...$state.snapshot(src), id, copyOf: src.id,
        turns: src.prompts.map((text) => ({ role: 'examiner', text, at: Date.now() })),
        transcriptNotes: '', feedback: '', createdAt: Date.now(),
      });
      href = '/speaking/chat?bankId=' + id;
    } else return;
    await tick();
    navigate(href);
  }

  function deleteCard(card: BankCard) {
    if (!card.canDelete || !confirm($s.confirmDelete)) return;
    delete ext.bankFavorites[card.id];
    if (card.skill !== 'mock' && ext.bankTemplates[card.skill] === card.id) delete ext.bankTemplates[card.skill];
    if (card.paper) {
      const paperId = card.id.slice(3);
      const parts = card.paper === 'reading' ? ext.readingPassages : ext.listeningSections;
      for (const part of parts.filter((p) => p.paperId === paperId)) resetPractice(part, ext);
      if (card.paper === 'reading') ext.readingPassages = ext.readingPassages.filter((part) => part.paperId !== paperId);
      else ext.listeningSections = ext.listeningSections.filter((part) => part.paperId !== paperId);
    } else if (card.id.startsWith('rd:')) {
      const part = ext.readingPassages.find((p) => p.id === card.id.slice(3));
      if (part) resetPractice(part, ext);
      ext.readingPassages = ext.readingPassages.filter((p) => `rd:${p.id}` !== card.id);
    } else if (card.id.startsWith('ls:')) {
      const part = ext.listeningSections.find((sec) => practiceId(sec) === card.id.slice(3));
      if (part) resetPractice(part, ext);
      ext.listeningSections = ext.listeningSections.filter((sec) => `ls:${practiceId(sec)}` !== card.id);
    } else if (card.id.startsWith('wr:')) {
      ext.writingDrafts = ext.writingDrafts.filter((d) => `wr:${d.id}` !== card.id);
    } else if (card.id.startsWith('sp:')) {
      ext.speakingSessions = ext.speakingSessions.filter((sp) => `sp:${sp.id}` !== card.id);
    } else if (card.id.startsWith('mk:')) {
      study.exams = study.exams.filter((ex) => `mk:${ex.id}` !== card.id);
    } else if (card.id.startsWith('lg:')) {
      study.archive = study.archive.filter((a) => `lg:${a.attempt.id}` !== card.id);
    }
  }
</script>

<section class="site-page">
  {#if query.history}
    <PracticeHistory id={query.history} skill={skillTab} />
  {:else if query.legacy}
    <a class="site-btn sm" href={'/practice/ai/bank?skill=' + skillTab}>{$s.backToBank}</a>
    {#if selected}
      <Practice skill={selected.skill} bind:attempt={selected.attempt} replace={(attempt) => addLegacy(selected.skill, attempt)} />
    {:else}
      <div class="site-empty">{$s.noData}</div>
    {/if}
  {:else}
  <div class="site-head">
    <div>
      <h1>{$s.collection}</h1>
      <p>{$s.bankSubtitle}</p>
    </div>
    <span class="site-pill blue">{filtered.length} / {cards.length}</span>
  </div>

  {#if statusMsg}<div class="site-alert info" role="status">{statusMsg}</div>{/if}

  <div class="site-tabs" role="tablist">
    {#each tabs as tab}
      {@const count = tab === 'all' ? cards.length : cards.filter((c) => c.skill === tab).length}
      <button class="site-tab" aria-pressed={skillTab === tab} onclick={() => selectTab(tab)}>
        {tab === 'all' ? $s.tabAll : $s[tab]} ({count})
      </button>
    {/each}
  </div>

  {#if $authStore.user}<PracticeHistory skill={skillTab} />{/if}
  <div class="site-row" style="margin-bottom:14px;">
    <div style="position:relative;flex:1;min-width:200px;">
      <Search size={15} style="position:absolute;left:11px;top:11px;color:#667085;" />
      <input
        class="inp"
        style="padding-left:34px;"
        type="search"
        placeholder={$s.search}
        bind:value={searchQuery}
      />
    </div>
    <div class="site-row">
      {#each (['all', 'favorites', 'templates', 'history'] as const) as f}
        <button class="site-btn sm" class:primary={filterMode === f} onclick={() => (filterMode = f)}>
          {f === 'all' ? $s.tabAll : f === 'favorites' ? $s.tabFavorites : f === 'templates' ? $s.tabTemplates : $s.tabHistory}
        </button>
      {/each}
    </div>
  </div>

  <div style="display:grid;gap:12px;">
    {#each filtered as card (card.id)}
      {@const Icon = iconFor(card.skill)}
      <article class="site-panel" style="display:grid;gap:10px;">
        <div class="site-row" style="justify-content:space-between;">
          <span class="site-row">
            <Icon size={16} color="#2563d9" />
            <strong>{card.title}</strong>
            {#if card.isCopy}<span class="site-pill">{$s.copyLabel}</span>{/if}
            {#if card.template}<span class="site-pill">{$s.tabTemplates}</span>{/if}
            {#if card.source === 'workflow'}<span class="site-pill blue">Workflow</span>{/if}
            {#if card.createdAt}<small class="site-note">{new Date(card.createdAt).toLocaleString()}</small>{/if}
            <span class="site-pill" class:green={card.status === 'done'} class:amber={card.status === 'draft'}>
              {card.status === 'done' ? $s.done : card.status === 'draft' ? $s.resumeAttempt : $s.pending}
            </span>
          </span>
          <div class="site-row" style="gap:5px;">
            <button class="site-btn sm" aria-pressed={Boolean(card.favorite)} aria-label={card.favorite ? $s.unfavorite : $s.favorite} onclick={() => toggleFav(card)}>
              <Star size={13} fill={card.favorite ? '#d97706' : 'none'} color={card.favorite ? '#d97706' : 'currentColor'} />
            </button>
            {#if isAdmin && card.skill !== 'mock' && !card.isCopy && !card.paper}
              <button class="site-btn sm" aria-pressed={card.template} aria-label={$s.localTemplate} onclick={() => toggleTemplate(card)}>
                <Bookmark size={13} fill={card.template ? '#2563d9' : 'none'} color={card.template ? '#2563d9' : 'currentColor'} />
              </button>
            {/if}
            {#if card.canDelete}
              <button class="site-btn sm" aria-label={$s.delete} onclick={() => deleteCard(card)}><Trash2 size={13} /></button>
            {/if}
          </div>
        </div>
        <p class="site-note">{card.subtitle}</p>
        <div class="site-row">
          {#if card.canClone && card.href}
            <button class="site-btn sm" onclick={() => cloneCard(card)}><Copy size={13} />{card.template ? $s.useTemplate : $s.copyPractice}</button>
          {/if}
          <button class="site-btn primary sm" onclick={() => card.href ? navigate(card.href) : cloneCard(card)}>
            <CirclePlay size={13} />{!card.href ? $s.useTemplate : card.status === 'done' ? $s.viewAttempt : card.status === 'draft' ? $s.resumeAttempt : $s.open}
          </button>
        </div>
      </article>
    {:else}
      <div class="site-empty">
        <p>{$s.noData}</p>
        <button class="site-btn sm" style="margin-top:10px;" onclick={() => { selectTab('all'); filterMode = 'all'; searchQuery = ''; }}>{$s.clearFilters}</button>
      </div>
    {/each}
  </div>
  {/if}
</section>

<style>
  .inp { border: 1px solid #d9dce2; border-radius: 9px; padding: 8px 11px; font-size: 13.5px; background: #fff; width: 100%; }
</style>
