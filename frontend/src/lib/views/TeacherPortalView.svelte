<script lang="ts">
  import { untrack, onMount } from 'svelte';
  import ClassroomUpdates from '../components/site/ClassroomUpdates.svelte';
  import {
    Archive, BarChart3, BookCopy, ChevronRight, ClipboardCheck, FileText,
    Languages, PanelLeft, Plus, RefreshCw, ShieldAlert,
    UserMinus, Users, WandSparkles,
  } from '@lucide/svelte';
  import { classrooms, SiteError } from '../site/backend';
  import { apiClient } from '../api';
  import { authStore } from '../auth';
  import { ensureCatalog, localeStore, setLocale } from '../i18n';
  import { setLanguageInURL } from '../i18n/url';
  import { siteText as s } from '../i18n/site';
  import { navigate, routeStore } from '../router';
  import { extendedStorageKey, loadExtendedState, saveExtendedState } from '../site/storage';
  import { runTeacherAssistWorkflow } from '../site/workflows';
  import PortalSwitcher from '../components/shell/PortalSwitcher.svelte';
  import SidebarAccountBar from '../components/shell/SidebarAccountBar.svelte';
  import WorkflowPipelineBar from '../components/site/WorkflowPipelineBar.svelte';
  import Mark from './teacher/Mark.svelte';
  import type { AssignmentSubmission, Classroom, ClassroomAssignment, WorkflowRunMeta } from '../site/types';
  import type { Skill } from './teacher/study';
  import '../components/site/site.css';
  import './teacher/teacher.css';

  type TeacherSection = 'classes' | 'resources' | 'assignments' | 'grading' | 'analytics';
  const sections: { id: TeacherSection; zh: string; en: string; href: string; icon: typeof Users }[] = [
    { id: 'classes', zh: '我的班级', en: 'My Classes', href: '/teacher-portal/classes', icon: Users },
    { id: 'resources', zh: '教学资源', en: 'Resources', href: '/teacher-portal/resources', icon: BookCopy },
    { id: 'assignments', zh: '布置作业', en: 'Assignments', href: '/teacher-portal/assignments', icon: FileText },
    { id: 'grading', zh: '批改与发布', en: 'Grading & Release', href: '/teacher-portal/grading', icon: ClipboardCheck },
    { id: 'analytics', zh: '班级学情', en: 'Class Analytics', href: '/teacher-portal/analytics', icon: BarChart3 },
  ];

  const account = untrack(() => $authStore.user);
  const teacherId = account?.id ?? 'u-demo-2';
  const extKey = untrack(() => extendedStorageKey($authStore.user?.id));
  let ext = $state(loadExtendedState(extKey));
  let collapsed = $state(false);
  let drawer = $state(false);
  let feedEl = $state<HTMLDivElement | null>(null);

  $effect(() => {
    void $routeStore.path;
    feedEl?.scrollTo({ top: 0 });
  });
  let statusMsg = $state('');
  let errorMsg = $state('');
  let wfMeta = $state<WorkflowRunMeta | null>(null);
  let busySubId = $state('');
  let gradeFilter = $state<'all' | 'pending' | 'late' | 'graded' | 'returned'>('all');
  let changeReasons = $state<Record<string, string>>({});

  let newClassName = $state('');
  let newClassDesc = $state('');
  let newResTitle = $state('');
  let newResSkill = $state<Skill | 'vocab' | 'mock'>('writing');
  let newResSummary = $state('');
  let newResRubric = $state('');
  let newAsgTitle = $state('');
  let newAsgResId = $state('');
  let newAsgDue = $state('');
  let newAsgAllowLate = $state(true);
  let newAsgMaxAttempts = $state(2);

  if (account) ext.classrooms = [];
  $effect(() => { if (!account) saveExtendedState(extKey, ext); });
  let allowed = $state(!account);
  let saving = false;
  onMount(() => { if (account) void send(); });

  async function send(command?: object) {
    if (saving) return false;
    saving = true;
    errorMsg = statusMsg = '';
    try {
      const previous = new Set(ext.classrooms.map((room) => room.id));
      ext.classrooms = await classrooms(true, command);
      allowed = true;
      if (command) {
        const created = ext.classrooms.find((room) => !previous.has(room.id));
        if (created) ext.activeClassroomId = created.id;
        statusMsg = $s.saved;
      }
      return true;
    } catch (error) {
      errorMsg = error instanceof SiteError && error.status === 403 ? $s.classDenied : $s.classRequestFailed;
      return false;
    } finally {
      saving = false;
    }
  }

  const isZh = $derived($localeStore.startsWith('zh'));
  const activeSection = $derived.by<TeacherSection>(() => {
    const p = $routeStore.path;
    if (p.includes('/resources')) return 'resources';
    if (p.includes('/assignments')) return 'assignments';
    if (p.includes('/grading')) return 'grading';
    if (p.includes('/analytics')) return 'analytics';
    return 'classes';
  });

  // Strict class boundary: teachers only see their own authorized classes.
  const myClasses = $derived(ext.classrooms.filter((c) => c.teacherId === teacherId));
  const activeClass = $derived(myClasses.find((c) => c.id === ext.activeClassroomId) ?? myClasses[0] ?? null);

  function randomCode() {
    return Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  async function createClass() {
    if (!newClassName.trim()) return;
    if (account) {
      if (await send({ action: 'create', name: newClassName, description: newClassDesc })) newClassName = newClassDesc = '';
      return;
    }
    const cls: Classroom = {
      id: crypto.randomUUID(),
      name: newClassName.trim(),
      description: newClassDesc.trim() || (isZh ? '新建教学班级' : 'New teaching cohort'),
      inviteCode: randomCode(),
      inviteExpiresAt: Date.now() + 7 * 86_400_000,
      archived: false,
      teacherId: teacherId,
      teacherName: 'Teacher A (Demo)',
      members: [{ userId: teacherId, name: 'Teacher A (Demo)', role: 'teacher', joinedAt: Date.now() }],
      resources: [],
      assignments: [],
    };
    ext.classrooms.unshift(cls);
    ext.activeClassroomId = cls.id;
    newClassName = newClassDesc = '';
    statusMsg = $s.saved;
  }

  function removeMember(userId: string) {
    if (!activeClass || activeClass.archived) return;
    if (account) return void send({ action: 'remove', classId: activeClass.id, memberId: userId });
    activeClass.members = activeClass.members.filter((m) => m.userId !== userId || m.role === 'teacher');
  }

  async function publishResource() {
    if (!activeClass || activeClass.archived || !newResTitle.trim()) return;
    if (account) {
      if (await send({ action: 'resource', classId: activeClass.id, name: newResTitle, skill: newResSkill,
        description: newResSummary || newResTitle, rubric: newResRubric })) newResTitle = newResSummary = newResRubric = '';
      return;
    }
    activeClass.resources.unshift({
      id: crypto.randomUUID(),
      version: activeClass.resources.length + 1,
      title: newResTitle.trim(),
      skill: newResSkill,
      summary: newResSummary.trim() || newResTitle.trim(),
      answerKeyPrivate: newResRubric.trim() || 'Private rubric',
      createdAt: Date.now(),
    });
    newResTitle = newResSummary = newResRubric = '';
    statusMsg = $s.saved;
  }

  async function createAssignment() {
    if (!activeClass || activeClass.archived || !newAsgTitle.trim()) return;
    const res = activeClass.resources.find((r) => r.id === newAsgResId) ?? activeClass.resources[0];
    const dueMs = newAsgDue ? new Date(`${newAsgDue}T23:59:59`).getTime() : Date.now() + 3 * 86_400_000;
    if (account) {
      if (await send({ action: 'assign', classId: activeClass.id, name: newAsgTitle,
        resourceId: res?.id ?? '', dueAt: dueMs, allowLate: newAsgAllowLate, maxAttempts: newAsgMaxAttempts })) newAsgTitle = '';
      return;
    }
    const asg: ClassroomAssignment = {
      id: crypto.randomUUID(),
      classroomId: activeClass.id,
      resourceId: res?.id ?? 'custom',
      resourceVersion: res?.version ?? 1,
      title: newAsgTitle.trim(),
      skill: res?.skill ?? 'writing',
      instructions: res?.summary ?? newAsgTitle.trim(),
      openAt: Date.now() - 60_000,
      dueAt: dueMs,
      allowLate: newAsgAllowLate,
      maxAttempts: Math.max(1, Math.min(5, newAsgMaxAttempts)),
      recipientIds: activeClass.members.filter((m) => m.role === 'student').map((m) => m.userId),
      submissions: [],
    };
    activeClass.assignments.unshift(asg);
    newAsgTitle = '';
    statusMsg = $s.saved;
  }

  async function runAiAssist(asg: ClassroomAssignment, sub: AssignmentSubmission) {
    if (busySubId) return;
    busySubId = sub.id;
    errorMsg = '';
    const controller = new AbortController();
    const res = await runTeacherAssistWorkflow(asg.skill, asg.instructions, sub.content, apiClient.getCsrfToken(), controller.signal, (m) => (wfMeta = m));
    busySubId = '';
    if (res.ok && res.data) {
      sub.aiDraftFeedback = res.data;
      sub.commentDraft = res.data;
      if (account) await saveGrade('draft', sub);
    } else {
      errorMsg = $s.wfUnavailable;
    }
  }

  function saveGrade(action: string, sub: AssignmentSubmission) {
    return send({ action, classId: activeClass?.id, assignmentId: sub.assignmentId, submissionId: sub.id,
      score: sub.scoreDraft, comment: sub.commentDraft, reason: changeReasons[sub.id], expectedPublishedAt: sub.publishedAt });
  }

  function publishGrade(sub: AssignmentSubmission) {
    if (sub.scoreDraft === null || Number.isNaN(sub.scoreDraft)) return;
    const prev = sub.publishedScore;
    const reason = (changeReasons[sub.id] ?? '').trim();
    if (prev !== null && !reason) {
      errorMsg = isZh ? '修改已发布成绩时必须填写改分原因。' : 'A reason is required when modifying a published grade.';
      return;
    }
    if (account) return void saveGrade('grade', sub);
    sub.publishedScore = Math.min(9, Math.max(0, sub.scoreDraft));
    sub.publishedComment = sub.commentDraft;
    sub.publishedAt = Date.now();
    sub.status = 'graded';
    sub.auditLog.push({
      at: Date.now(), actor: 'Teacher A (Demo)', action: 'publish_grade',
      detail: `${prev === null ? 'new' : prev} -> ${sub.publishedScore}${reason ? ` (${reason})` : ''}`,
    });
    changeReasons[sub.id] = '';
    errorMsg = '';
    statusMsg = $s.gradedTag;
  }

  function returnWork(sub: AssignmentSubmission) {
    if (account) return void saveGrade('return', sub);
    sub.status = 'returned';
    sub.auditLog.push({ at: Date.now(), actor: 'Teacher A (Demo)', action: 'return', detail: sub.commentDraft || 'revision' });
    statusMsg = $s.returnedTag;
  }

  async function changeLanguage() {
    const lang = $localeStore.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!$authStore.authenticated) setLanguageInURL(lang);
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer = !drawer;
    else collapsed = !collapsed;
  }

  const allPending = $derived(
    activeClass
      ? activeClass.assignments
        .flatMap((a) => a.submissions.map((sub) => ({ asg: a, sub })))
        .filter(({ sub }) => {
          if (gradeFilter === 'pending') return sub.status === 'submitted';
          if (gradeFilter === 'late') return sub.isLate;
          if (gradeFilter === 'graded') return sub.status === 'graded';
          if (gradeFilter === 'returned') return sub.status === 'returned';
          return true;
        })
      : [],
  );
  const sectionLabel = $derived(sections.find((x) => x.id === activeSection)!);
</script>

<svelte:head><title>{isZh ? '教师工作台' : 'Teacher Portal'} · aIELTS</title></svelte:head>

<div class="teacher-app" class:collapsed class:drawer>
  {#if drawer}<button class="shade" aria-label="Close" onclick={() => (drawer = false)}></button>{/if}
  <aside class="rail">
    <div class="rail-top">
      <a href="/teacher-portal"><Mark /><b>{isZh ? '教师端' : 'Teacher'}</b></a>
      <button class="icon" aria-label="Menu" onclick={toggleMenu}><PanelLeft /></button>
    </div>
    <nav class="rail-scroll" aria-label={isZh ? '教师端导航' : 'Teacher portal navigation'}>
      <h3>{isZh ? '教学管理' : 'Teaching'}</h3>
      {#each sections as sec}
        {@const Icon = sec.icon}
        <a
          class="rail-item"
          class:active={activeSection === sec.id}
          href={sec.href}
          aria-current={activeSection === sec.id ? 'page' : undefined}
          onclick={(e) => { e.preventDefault(); drawer = false; navigate(sec.href); }}
        >
          <Icon /><span>{isZh ? sec.zh : sec.en}</span>
        </a>
      {/each}
    </nav>
    <SidebarAccountBar
      role="teacher"
      displayName={account?.username ?? (isZh ? '教师 A' : 'Teacher A')}
      balance={ext.atBalance}
      showBalance={false}
      profileHref="/teacher-portal/classes"
    />
    <div style="padding:4px 6px 12px;font-size:11.5px;color:#667085;">
      {isZh ? '仅可访问授权班级，无法读取学生私人笔记或平台后台。' : 'Scoped to authorized classes only. Private student notes and admin tools stay isolated.'}
    </div>
  </aside>

  <main class="desk">
    <header class="desk-top">
      <button class="icon open-menu" aria-label="Menu" onclick={toggleMenu}><PanelLeft /></button>
      <span class="teacher-name">{isZh ? '教师端' : 'Teacher Portal'}</span>
      <ChevronRight class="divider" />
      <span class="topic">{isZh ? sectionLabel.zh : sectionLabel.en}</span>
      <div class="top-actions">
        <PortalSwitcher current="teacher" />
        <button class="icon" aria-label="Language" onclick={changeLanguage}><Languages /></button>
      </div>
    </header>

    <div class="feed" bind:this={feedEl}>
      <section class="site-page">
        <div class="site-alert info"><ShieldAlert size={14} style="display:inline;margin-right:6px;" />{account ? $s.teacherOnly : isZh ? '独立教师端（本地演示）：不展示学生自学记录、个人对话、账单或平台管理后台。' : 'Isolated Teacher Portal (demo): student self-study, private chats, billing, and admin tools are excluded.'}</div>
        {#if account && allowed}<ClassroomUpdates rooms={ext.classrooms} refresh={() => send()} />{/if}
        {#if statusMsg}<div class="site-alert info" role="status">{statusMsg}</div>{/if}
        {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}
        {#if allowed}
        <WorkflowPipelineBar meta={wfMeta} />

        <div class="site-row" style="margin:12px 0 18px;">
          {#each myClasses as cls (cls.id)}
            <button class="site-btn sm" class:primary={activeClass?.id === cls.id} onclick={() => (ext.activeClassroomId = cls.id)}>
              {cls.name}{#if cls.archived} ({$s.archivedBadge}){/if}
            </button>
          {/each}
        </div>

        {#if activeSection === 'classes'}
          <form class="site-panel site-row" style="margin-bottom:16px;" onsubmit={(e) => { e.preventDefault(); createClass(); }}>
            <input class="inp" style="width:220px;" placeholder={$s.className} bind:value={newClassName} />
            <input class="inp" style="flex:1;" placeholder={isZh ? '班级说明' : 'Description'} bind:value={newClassDesc} />
            <button class="site-btn primary sm" type="submit" disabled={!newClassName.trim()}><Plus size={14} />{$s.createClass}</button>
          </form>

          {#if activeClass}
            <div class="site-panel" style="display:grid;gap:14px;">
              <div class="site-row" style="justify-content:space-between;">
                <div>
                  <h2 style="font-size:17px;font-weight:650;">{activeClass.name}</h2>
                  <p class="site-note">{activeClass.description}</p>
                </div>
                {#if !activeClass.archived}
                  <div class="site-row">
                    <span class="site-pill blue">{$s.inviteCode}: {activeClass.inviteCode}</span>
                    <button class="site-btn sm" onclick={() => { if (account) return void send({ action: 'rotate', classId: activeClass.id }); activeClass.inviteCode = randomCode(); activeClass.inviteExpiresAt = Date.now() + 7 * 86_400_000; }}><RefreshCw size={13} />{$s.resetCode}</button>
                    <button class="site-btn danger sm" onclick={() => account ? void send({ action: 'archive', classId: activeClass.id }) : (activeClass.archived = true)}><Archive size={13} />{$s.archiveClass}</button>
                  </div>
                {/if}
              </div>
              <div class="site-list">
                {#each activeClass.members as m (m.userId)}
                  <div class="site-list-row">
                    <span><strong>{m.name}</strong> <span class="site-pill">{m.role}</span></span>
                    {#if m.role === 'student' && !activeClass.archived}
                      <button class="site-btn sm" onclick={() => removeMember(m.userId)}><UserMinus size={13} />{isZh ? '移除' : 'Remove'}</button>
                    {/if}
                  </div>
                {/each}
              </div>
            </div>
          {/if}

        {:else if activeSection === 'resources' && activeClass}
          <form class="site-panel" style="display:grid;gap:10px;margin-bottom:16px;" onsubmit={(e) => { e.preventDefault(); publishResource(); }}>
            <div class="site-row">
              <input class="inp" style="flex:1;" placeholder={isZh ? '资源标题' : 'Resource title'} bind:value={newResTitle} />
              <select class="inp" style="width:140px;" bind:value={newResSkill}>
                <option value="writing">writing</option>
                <option value="reading">reading</option>
                <option value="listening">listening</option>
                <option value="speaking">speaking</option>
                <option value="vocab">vocab</option>
                <option value="mock">mock</option>
              </select>
            </div>
            <input class="inp" placeholder={isZh ? '学生可见题目说明' : 'Student-visible prompt'} bind:value={newResSummary} />
            <input class="inp" placeholder={isZh ? '仅教师可见答案/评分量表' : 'Teacher-only answer key / rubric'} bind:value={newResRubric} />
            <div><button class="site-btn primary sm" type="submit" disabled={activeClass.archived || !newResTitle.trim()}><Plus size={14} />{$s.publishResource}</button></div>
          </form>
          <div class="site-list">
            {#each activeClass.resources as r (r.id)}
              <article class="site-panel" style="margin-bottom:12px;display:grid;gap:6px;">
                <div class="site-row" style="justify-content:space-between;">
                  <strong>{r.title}</strong><span class="site-pill blue">v{r.version} · {r.skill}</span>
                </div>
                <p class="site-note">{r.summary}</p>
                <p class="site-note" style="color:#1e429f;">Rubric (private): {r.answerKeyPrivate}</p>
              </article>
            {/each}
          </div>

        {:else if activeSection === 'assignments' && activeClass}
          <form class="site-panel" style="display:grid;gap:10px;margin-bottom:16px;" onsubmit={(e) => { e.preventDefault(); createAssignment(); }}>
            <div class="site-grid-3">
              <input class="inp" placeholder={isZh ? '作业标题' : 'Assignment title'} bind:value={newAsgTitle} />
              <select class="inp" bind:value={newAsgResId}>
                {#each activeClass.resources as r}<option value={r.id}>{r.title} (v{r.version})</option>{/each}
              </select>
              <input class="inp" type="date" bind:value={newAsgDue} />
            </div>
            <div class="site-row">
              <label class="site-row" style="font-size:13px;"><input type="checkbox" bind:checked={newAsgAllowLate} />{isZh ? '允许迟交（标记）' : 'Allow late'}</label>
              <label class="site-row" style="font-size:13px;">{isZh ? '最大次数' : 'Max attempts'}<input class="inp" style="width:72px;" type="number" min="1" max="5" bind:value={newAsgMaxAttempts} /></label>
              <button class="site-btn primary sm" type="submit" disabled={activeClass.archived || !newAsgTitle.trim()}><Plus size={14} />{$s.createAssignment}</button>
            </div>
          </form>
          <div class="site-list">
            {#each activeClass.assignments as asg (asg.id)}
              <div class="site-list-row">
                <div>
                  <strong>{asg.title}</strong> <span class="site-pill">v{asg.resourceVersion}</span>
                  <div class="site-note">{isZh ? '应交' : 'Recipients'}: {asg.recipientIds.length} · {isZh ? '已交' : 'Submissions'}: {asg.submissions.length} · Due {new Date(asg.dueAt).toLocaleDateString($localeStore)}</div>
                </div>
              </div>
            {:else}
              <div class="site-empty">{$s.noData}</div>
            {/each}
          </div>

        {:else if activeSection === 'grading' && activeClass}
          <div class="site-row" style="margin-bottom:12px;">
            {#each (['all', 'pending', 'late', 'graded', 'returned'] as const) as f}
              <button class="site-btn sm" class:primary={gradeFilter === f} onclick={() => (gradeFilter = f)}>{f}</button>
            {/each}
          </div>
          <div style="display:grid;gap:12px;">
            {#each allPending as { asg, sub } (sub.id)}
              <article class="site-panel" style="display:grid;gap:10px;">
                <div class="site-row" style="justify-content:space-between;">
                  <span><strong>{sub.studentName}</strong> · {asg.title} (#{sub.attemptNo})</span>
                  <div class="site-row">
                    <span class="site-pill" class:amber={sub.isLate} class:green={!sub.isLate}>{sub.isLate ? $s.lateTag : $s.onTimeTag}</span>
                    <span class="site-pill blue">{sub.status === 'graded' ? $s.gradedTag : sub.status === 'returned' ? $s.returnedTag : $s.draftTag}</span>
                  </div>
                </div>
                <p style="font-size:14px;white-space:pre-wrap;">{sub.content}</p>
                <div class="site-row">
                  <input class="inp" style="width:120px;" type="number" step="0.5" min="0" max="9" placeholder={$s.scoreDraft} bind:value={sub.scoreDraft} />
                  <input class="inp" style="flex:1;" placeholder={$s.commentDraft} bind:value={sub.commentDraft} />
                </div>
                {#if sub.publishedScore !== null}
                  <input class="inp" placeholder={isZh ? '改分原因（修改已发布成绩必填）' : 'Reason for grade change (required)'} bind:value={changeReasons[sub.id]} />
                {/if}
                <div class="site-row">
                  <button class="site-btn sm" disabled={Boolean(busySubId)} onclick={() => runAiAssist(asg, sub)}><WandSparkles size={13} />{$s.aiAssistDraft}</button>
                  <button class="site-btn sm" onclick={() => returnWork(sub)}>{$s.returnForRevision}</button>
                  <button class="site-btn primary sm" onclick={() => publishGrade(sub)}>{$s.publishGrade}</button>
                </div>
                {#if sub.auditLog.length}
                  <div class="site-note">Audit: {sub.auditLog.map((a) => `${a.action}(${a.detail})`).join(' · ')}</div>
                {/if}
              </article>
            {:else}
              <div class="site-empty">{isZh ? '暂无学生提交作业。' : 'No student submissions yet.'}</div>
            {/each}
          </div>

        {:else if activeClass}
          {@const expected = activeClass.assignments.reduce((sum, a) => sum + a.recipientIds.length, 0)}
          {@const submitted = activeClass.assignments.reduce((sum, a) => sum + new Set(a.submissions.map((sub) => sub.studentId)).size, 0)}
          {@const graded = activeClass.assignments.reduce((sum, a) => sum + a.submissions.filter((sub) => sub.status === 'graded').length, 0)}
          <div class="site-stat-bar">
            <div class="site-stat"><span>{isZh ? '班级学生' : 'Students'}</span><strong>{activeClass.members.filter((m) => m.role === 'student').length}</strong></div>
            <div class="site-stat"><span>{isZh ? '作业总数' : 'Assignments'}</span><strong>{activeClass.assignments.length}</strong></div>
            <div class="site-stat"><span>{isZh ? '提交完成率' : 'Completion'}</span><strong>{expected ? Math.round((submitted / expected) * 100) + '%' : '—'}</strong></div>
            <div class="site-stat"><span>{isZh ? '已发布批改' : 'Published'}</span><strong>{graded}</strong></div>
          </div>
          <p class="site-note">{isZh ? '未交作业与零分严格分开统计；分母采用每次作业发布时的应交名单快照。' : 'Missing submissions are tracked separately from zero scores using recipient snapshots.'}</p>
        {/if}
        {/if}
      </section>
    </div>
  </main>
</div>

<style>
  .inp { border: 1px solid #d9dce2; border-radius: 8px; padding: 7px 10px; font-size: 13.5px; background: #fff; min-width: 0; }
</style>
