import * as View from '../react/view';
import './TeacherPortalView.css';
import { untrack, onMount } from '../react/view';
import ClassroomUpdates from '../components/site/ClassroomUpdates';
import {
  Archive,
  BarChart3,
  BookCopy,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Languages,
  PanelLeft,
  Plus,
  RefreshCw,
  ShieldAlert,
  UserMinus,
  Users,
  WandSparkles,
} from 'lucide-react';
import { classrooms, SiteError } from '../site/backend';
import { apiClient } from '../api';
import { authStore } from '../auth';
import { ensureCatalog, localeStore, setLocale } from '../i18n';
import { setLanguageInURL } from '../i18n/url';
import { siteText as s } from '../i18n/site';
import { navigate, routeStore } from '../router';
import { extendedStorageKey, loadExtendedState, saveExtendedState } from '../site/storage';
import { runTeacherAssistWorkflow } from '../site/workflows';
import PortalSwitcher from '../components/shell/PortalSwitcher';
import SidebarAccountBar from '../components/shell/SidebarAccountBar';
import WorkflowPipelineBar from '../components/site/WorkflowPipelineBar';
import Mark from './teacher/Mark';
import type { AssignmentSubmission, Classroom, ClassroomAssignment, WorkflowRunMeta } from '../site/types';
import type { Skill } from './teacher/study';
import '../components/site/site.css';
import './teacher/teacher.css';

type TeacherSection = 'classes' | 'resources' | 'assignments' | 'grading' | 'analytics';
type ViewProps = {};
const TeacherPortalView = View.component<ViewProps>(function TeacherPortalView(__input) {
  const sections: { id: TeacherSection; zh: string; en: string; href: string; icon: typeof Users }[] = [
    { id: 'classes', zh: '我的班级', en: 'My Classes', href: '/teacher-portal/classes', icon: Users },
    { id: 'resources', zh: '教学资源', en: 'Resources', href: '/teacher-portal/resources', icon: BookCopy },
    { id: 'assignments', zh: '布置作业', en: 'Assignments', href: '/teacher-portal/assignments', icon: FileText },
    { id: 'grading', zh: '批改与发布', en: 'Grading & Release', href: '/teacher-portal/grading', icon: ClipboardCheck },
    { id: 'analytics', zh: '班级学情', en: 'Class Analytics', href: '/teacher-portal/analytics', icon: BarChart3 },
  ];

  const account = untrack(() => authStore.value.user);
  const teacherId = account?.id ?? 'u-demo-2';
  const extKey = untrack(() => extendedStorageKey(authStore.value.user?.id));
  const ext = View.state(loadExtendedState(extKey));
  const collapsed = View.state(false);
  const drawer = View.state(false);
  const feedEl = View.state<HTMLDivElement | null>(null);

  View.watch(() => {
    void routeStore.value.path;
    feedEl.value?.scrollTo({ top: 0 });
  });
  const statusMsg = View.state('');
  const errorMsg = View.state('');
  const wfMeta = View.state<WorkflowRunMeta | null>(null);
  const busySubId = View.state('');
  const gradeFilter = View.state<'all' | 'pending' | 'late' | 'graded' | 'returned'>('all');
  const changeReasons = View.state<Record<string, string>>({});

  const newClassName = View.state('');
  const newClassDesc = View.state('');
  const newResTitle = View.state('');
  const newResSkill = View.state<Skill | 'vocab' | 'mock'>('writing');
  const newResSummary = View.state('');
  const newResRubric = View.state('');
  const newAsgTitle = View.state('');
  const newAsgResId = View.state('');
  const newAsgDue = View.state('');
  const newAsgAllowLate = View.state(true);
  const newAsgMaxAttempts = View.state(2);

  if (account) ext.value.classrooms = [];

  View.watch(() => {
    if (!account) saveExtendedState(extKey, ext.value);
  });
  const allowed = View.state(!account);
  let saving = false;
  let assistRequest: AbortController | undefined;

  onMount(() => {
    if (account) void send();
    return () => assistRequest?.abort();
  });

  async function send(command?: object) {
    if (saving || (command && !allowed.value)) return false;
    saving = true;
    errorMsg.value = statusMsg.value = '';
    try {
      const previous = new Set(ext.value.classrooms.map((room) => room.id));
      ext.value.classrooms = await classrooms(true, command);
      allowed.value = true;
      if (command) {
        const created = ext.value.classrooms.find((room) => !previous.has(room.id));
        if (created) ext.value.activeClassroomId = created.id;
        statusMsg.value = s.value.saved;
      }
      return true;
    } catch (error) {
      const denied = error instanceof SiteError && (error.status === 401 || error.status === 403);
      if (denied) {
        allowed.value = false;
        assistRequest?.abort();
        ext.value.classrooms = [];
        ext.value.activeClassroomId = '';
        changeReasons.value = {};
        wfMeta.value = null;
      }
      errorMsg.value = denied ? s.value.classDenied : s.value.classRequestFailed;
      return false;
    } finally {
      saving = false;
    }
  }

  const isZh = View.computed(() => localeStore.value.startsWith('zh'));
  const activeSection = View.computed<TeacherSection>(() => {
    const p = routeStore.value.path;
    if (p.includes('/resources')) return 'resources';
    if (p.includes('/assignments')) return 'assignments';
    if (p.includes('/grading')) return 'grading';
    if (p.includes('/analytics')) return 'analytics';
    return 'classes';
  });

  // Strict class boundary: teachers only see their own authorized classes.
  const myClasses = View.computed(() => ext.value.classrooms.filter((c) => c.teacherId === teacherId));
  const activeClass = View.computed(
    () => myClasses.value.find((c) => c.id === ext.value.activeClassroomId) ?? myClasses.value[0] ?? null,
  );

  function randomCode() {
    return Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  async function createClass() {
    if (!newClassName.value.trim()) return;
    if (account) {
      if (await send({ action: 'create', name: newClassName.value, description: newClassDesc.value }))
        newClassName.value = newClassDesc.value = '';
      return;
    }
    const cls: Classroom = {
      id: crypto.randomUUID(),
      name: newClassName.value.trim(),
      description: newClassDesc.value.trim() || (isZh.value ? '新建教学班级' : 'New teaching cohort'),
      inviteCode: randomCode(),
      inviteExpiresAt: Date.now() + 7 * 86_400_000,
      archived: false,
      teacherId: teacherId,
      teacherName: 'Teacher A (Demo)',
      members: [{ userId: teacherId, name: 'Teacher A (Demo)', role: 'teacher', joinedAt: Date.now() }],
      resources: [],
      assignments: [],
    };
    ext.value.classrooms.unshift(cls);
    ext.value.activeClassroomId = cls.id;
    newClassName.value = newClassDesc.value = '';
    statusMsg.value = s.value.saved;
  }

  function removeMember(userId: string) {
    if (!activeClass.value || activeClass.value.archived) return;
    if (account) return void send({ action: 'remove', classId: activeClass.value.id, memberId: userId });
    activeClass.value.members = activeClass.value.members.filter((m) => m.userId !== userId || m.role === 'teacher');
  }

  async function publishResource() {
    if (!activeClass.value || activeClass.value.archived || !newResTitle.value.trim()) return;
    if (account) {
      if (
        await send({
          action: 'resource',
          classId: activeClass.value.id,
          name: newResTitle.value,
          skill: newResSkill.value,
          description: newResSummary.value || newResTitle.value,
          rubric: newResRubric.value,
        })
      )
        newResTitle.value = newResSummary.value = newResRubric.value = '';
      return;
    }
    activeClass.value.resources.unshift({
      id: crypto.randomUUID(),
      version: activeClass.value.resources.length + 1,
      title: newResTitle.value.trim(),
      skill: newResSkill.value,
      summary: newResSummary.value.trim() || newResTitle.value.trim(),
      answerKeyPrivate: newResRubric.value.trim() || 'Private rubric',
      createdAt: Date.now(),
    });
    newResTitle.value = newResSummary.value = newResRubric.value = '';
    statusMsg.value = s.value.saved;
  }

  async function createAssignment() {
    if (!activeClass.value || activeClass.value.archived || !newAsgTitle.value.trim()) return;
    const res = activeClass.value.resources.find((r) => r.id === newAsgResId.value) ?? activeClass.value.resources[0];
    const dueMs = newAsgDue.value ? new Date(`${newAsgDue.value}T23:59:59`).getTime() : Date.now() + 3 * 86_400_000;
    if (account) {
      if (
        await send({
          action: 'assign',
          classId: activeClass.value.id,
          name: newAsgTitle.value,
          resourceId: res?.id ?? '',
          dueAt: dueMs,
          allowLate: newAsgAllowLate.value,
          maxAttempts: newAsgMaxAttempts.value,
        })
      )
        newAsgTitle.value = '';
      return;
    }
    const asg: ClassroomAssignment = {
      id: crypto.randomUUID(),
      classroomId: activeClass.value.id,
      resourceId: res?.id ?? 'custom',
      resourceVersion: res?.version ?? 1,
      title: newAsgTitle.value.trim(),
      skill: res?.skill ?? 'writing',
      instructions: res?.summary ?? newAsgTitle.value.trim(),
      openAt: Date.now() - 60_000,
      dueAt: dueMs,
      allowLate: newAsgAllowLate.value,
      maxAttempts: Math.max(1, Math.min(5, newAsgMaxAttempts.value)),
      recipientIds: activeClass.value.members.filter((m) => m.role === 'student').map((m) => m.userId),
      submissions: [],
    };
    activeClass.value.assignments.unshift(asg);
    newAsgTitle.value = '';
    statusMsg.value = s.value.saved;
  }

  async function runAiAssist(asg: ClassroomAssignment, sub: AssignmentSubmission) {
    if (!allowed.value || busySubId.value) return;
    // The teacher can switch classes while the Workflow is running.
    const classId = asg.classroomId;
    busySubId.value = sub.id;
    errorMsg.value = '';
    const controller = new AbortController();
    assistRequest = controller;
    try {
      const res = await runTeacherAssistWorkflow(
        asg.skill,
        asg.instructions,
        sub.content,
        apiClient.getCsrfToken(),
        controller.signal,
        (m) => { if (!controller.signal.aborted) wfMeta.value = m; },
      );
      if (controller.signal.aborted || !allowed.value || authStore.value.user?.id !== account?.id) return;
      if (!res.ok || !res.data) {
        errorMsg.value = s.value.wfUnavailable;
        return;
      }
      sub.aiDraftFeedback = res.data;
      sub.commentDraft = res.data;
      if (account) await saveGrade('draft', sub, classId);
    } catch {
      if (!controller.signal.aborted) errorMsg.value = s.value.wfUnavailable;
    } finally {
      busySubId.value = '';
      assistRequest = undefined;
    }
  }

  function saveGrade(action: string, sub: AssignmentSubmission, classId = activeClass.value?.id) {
    return send({
      action,
      classId,
      assignmentId: sub.assignmentId,
      submissionId: sub.id,
      score: sub.scoreDraft,
      comment: sub.commentDraft,
      reason: changeReasons.value[sub.id],
      expectedPublishedAt: sub.publishedAt,
    });
  }

  function publishGrade(sub: AssignmentSubmission) {
    if (sub.scoreDraft === null || Number.isNaN(sub.scoreDraft)) return;
    const prev = sub.publishedScore;
    const reason = (changeReasons.value[sub.id] ?? '').trim();
    if (prev !== null && !reason) {
      errorMsg.value = isZh.value
        ? '修改已发布成绩时必须填写改分原因。'
        : 'A reason is required when modifying a published grade.';
      return;
    }
    if (account) return void saveGrade('grade', sub);
    sub.publishedScore = Math.min(9, Math.max(0, sub.scoreDraft));
    sub.publishedComment = sub.commentDraft;
    sub.publishedAt = Date.now();
    sub.status = 'graded';
    sub.auditLog.push({
      at: Date.now(),
      actor: 'Teacher A (Demo)',
      action: 'publish_grade',
      detail: `${prev === null ? 'new' : prev} -> ${sub.publishedScore}${reason ? ` (${reason})` : ''}`,
    });
    changeReasons.value[sub.id] = '';
    errorMsg.value = '';
    statusMsg.value = s.value.gradedTag;
  }

  function returnWork(sub: AssignmentSubmission) {
    if (account) return void saveGrade('return', sub);
    sub.status = 'returned';
    sub.auditLog.push({
      at: Date.now(),
      actor: 'Teacher A (Demo)',
      action: 'return',
      detail: sub.commentDraft || 'revision',
    });
    statusMsg.value = s.value.returnedTag;
  }

  async function changeLanguage() {
    const lang = localeStore.value.startsWith('zh') ? 'en' : 'zh-CN';
    await ensureCatalog(lang);
    setLocale(lang);
    if (!authStore.value.authenticated) setLanguageInURL(lang);
  }

  function toggleMenu() {
    if (matchMedia('(max-width: 760px)').matches) drawer.value = !drawer.value;
    else collapsed.value = !collapsed.value;
  }

  const allPending = View.computed(() =>
    activeClass.value
      ? activeClass.value.assignments
          .flatMap((a) => a.submissions.map((sub) => ({ asg: a, sub })))
          .filter(({ sub }) => {
            if (gradeFilter.value === 'pending') return sub.status === 'submitted';
            if (gradeFilter.value === 'late') return sub.isLate;
            if (gradeFilter.value === 'graded') return sub.status === 'graded';
            if (gradeFilter.value === 'returned') return sub.status === 'returned';
            return true;
          })
      : [],
  );
  const sectionLabel = View.computed(() => sections.find((x) => x.id === activeSection.value)!);
  return () => {
    const visibleActiveClass = activeClass.value;
    return (
      <>
        {
          <title>
            {View.text(
              <>
                {isZh.value ? '教师工作台' : 'Teacher Portal'}
                {' · aIELTS'}
              </>,
            )}
          </title>
        }
        <div
          className={View.classes(
            'teacher-app',
            collapsed.value && 'collapsed',
            drawer.value && 'drawer',
            'view-teacherportalview',
          )}
        >
          {drawer.value ? (
            <button
              aria-label="Close"
              onClick={() => (drawer.value = false)}
              className={View.classes('shade', 'view-teacherportalview')}
            />
          ) : null}
          <aside className={View.classes('rail', 'view-teacherportalview')}>
            <div className={View.classes('rail-top', 'view-teacherportalview')}>
              <a href="/teacher-portal" className="view-teacherportalview">
                <Mark />
                <b className="view-teacherportalview">{isZh.value ? '教师端' : 'Teacher'}</b>
              </a>
              <button aria-label="Menu" onClick={toggleMenu} className={View.classes('icon', 'view-teacherportalview')}>
                <PanelLeft />
              </button>
            </div>
            <nav
              aria-label={isZh.value ? '教师端导航' : 'Teacher portal navigation'}
              className={View.classes('rail-scroll', 'view-teacherportalview')}
            >
              <h3 className="view-teacherportalview">{isZh.value ? '教学管理' : 'Teaching'}</h3>
              {View.items(sections).map((sec, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {(() => {
                    const Icon = sec.icon;
                    return (
                      <a
                        href={sec.href}
                        aria-current={activeSection.value === sec.id ? 'page' : undefined}
                        onClick={(e) => {
                          e.preventDefault();
                          drawer.value = false;
                          navigate(sec.href);
                        }}
                        className={View.classes(
                          'rail-item',
                          activeSection.value === sec.id && 'active',
                          'view-teacherportalview',
                        )}
                      >
                        <Icon />
                        <span className="view-teacherportalview">{isZh.value ? sec.zh : sec.en}</span>
                      </a>
                    );
                  })()}
                </View.Fragment>
              ))}
            </nav>
            <SidebarAccountBar
              role="teacher"
              displayName={account?.username ?? (isZh.value ? '教师 A' : 'Teacher A')}
              balance={ext.value.atBalance}
              showBalance={false}
              profileHref="/teacher-portal/classes"
            />
            <div
              className="view-teacherportalview"
              style={View.style('padding:4px 6px 12px;font-size:11.5px;color:#667085;')}
            >
              {isZh.value
                ? '仅可访问授权班级，无法读取学生私人笔记或平台后台。'
                : 'Scoped to authorized classes only. Private student notes and admin tools stay isolated.'}
            </div>
          </aside>
          <main className={View.classes('desk', 'view-teacherportalview')}>
            <header className={View.classes('desk-top', 'view-teacherportalview')}>
              <button
                aria-label="Menu"
                onClick={toggleMenu}
                className={View.classes('icon open-menu', 'view-teacherportalview')}
              >
                <PanelLeft />
              </button>
              <span className={View.classes('teacher-name', 'view-teacherportalview')}>
                {isZh.value ? '教师端' : 'Teacher Portal'}
              </span>
              <ChevronRight className="divider" />
              <span className={View.classes('topic', 'view-teacherportalview')}>
                {isZh.value ? sectionLabel.value.zh : sectionLabel.value.en}
              </span>
              <div className={View.classes('top-actions', 'view-teacherportalview')}>
                <PortalSwitcher current="teacher" />
                <button
                  aria-label="Language"
                  onClick={changeLanguage}
                  className={View.classes('icon', 'view-teacherportalview')}
                >
                  <Languages />
                </button>
              </div>
            </header>
            <div
              className={View.classes('feed', 'view-teacherportalview')}
              ref={View.refFor(__input, 'feedEl', (__node) => {
                feedEl.value = __node;
              })}
            >
              <section className={View.classes('site-page', 'view-teacherportalview')}>
                <div className={View.classes('site-alert info', 'view-teacherportalview')}>
                  <ShieldAlert size={14} style={View.style('display:inline;margin-right:6px;')} />
                  {account
                    ? s.value.teacherOnly
                    : isZh.value
                      ? '独立教师端（本地演示）：不展示学生自学记录、个人对话、账单或平台管理后台。'
                      : 'Isolated Teacher Portal (demo): student self-study, private chats, billing, and admin tools are excluded.'}
                </div>
                {account && allowed.value ? (
                  <ClassroomUpdates rooms={ext.value.classrooms} refresh={() => send()} />
                ) : null}
                {statusMsg.value ? (
                  <div role="status" className={View.classes('site-alert info', 'view-teacherportalview')}>
                    {statusMsg.value}
                  </div>
                ) : null}
                {errorMsg.value ? (
                  <div role="alert" className={View.classes('site-alert error', 'view-teacherportalview')}>
                    {errorMsg.value}
                  </div>
                ) : null}
                {allowed.value ? (
                  <>
                    <WorkflowPipelineBar meta={wfMeta.value} />
                    <div
                      className={View.classes('site-row', 'view-teacherportalview')}
                      style={View.style('margin:12px 0 18px;')}
                    >
                      {View.items(myClasses.value).map((cls, __index) => (
                        <View.Fragment key={View.keyFor(cls.id)}>
                          {
                            <button
                              onClick={() => (ext.value.activeClassroomId = cls.id)}
                              className={View.classes(
                                'site-btn sm',
                                visibleActiveClass?.id === cls.id && 'primary',
                                'view-teacherportalview',
                              )}
                            >
                              {cls.name}
                              {cls.archived ? (
                                <>
                                  {' ('}
                                  {s.value.archivedBadge}
                                  {')'}
                                </>
                              ) : null}
                            </button>
                          }
                        </View.Fragment>
                      ))}
                    </div>
                    {activeSection.value === 'classes' ? (
                      <>
                        <form
                          onSubmit={(e) => {
                            e.preventDefault();
                            createClass();
                          }}
                          className={View.classes('site-panel site-row', 'view-teacherportalview')}
                          style={View.style('margin-bottom:16px;')}
                        >
                          <input
                            placeholder={s.value.className}
                            className={View.classes('inp', 'view-teacherportalview')}
                            style={View.style('width:220px;')}
                            value={newClassName.value ?? ''}
                            onInput={(__event) => {
                              newClassName.value = View.inputValue(__event.currentTarget, newClassName.value);
                            }}
                          />
                          <input
                            placeholder={isZh.value ? '班级说明' : 'Description'}
                            className={View.classes('inp', 'view-teacherportalview')}
                            style={View.style('flex:1;')}
                            value={newClassDesc.value ?? ''}
                            onInput={(__event) => {
                              newClassDesc.value = View.inputValue(__event.currentTarget, newClassDesc.value);
                            }}
                          />
                          <button
                            type="submit"
                            disabled={!newClassName.value.trim()}
                            className={View.classes('site-btn primary sm', 'view-teacherportalview')}
                          >
                            <Plus size={14} />
                            {s.value.createClass}
                          </button>
                        </form>
                        {visibleActiveClass ? (
                          <div
                            className={View.classes('site-panel', 'view-teacherportalview')}
                            style={View.style('display:grid;gap:14px;')}
                          >
                            <div
                              className={View.classes('site-row', 'view-teacherportalview')}
                              style={View.style('justify-content:space-between;')}
                            >
                              <div className="view-teacherportalview">
                                <h2
                                  className="view-teacherportalview"
                                  style={View.style('font-size:17px;font-weight:650;')}
                                >
                                  {visibleActiveClass.name}
                                </h2>
                                <p className={View.classes('site-note', 'view-teacherportalview')}>
                                  {visibleActiveClass.description}
                                </p>
                              </div>
                              {!visibleActiveClass.archived ? (
                                <div className={View.classes('site-row', 'view-teacherportalview')}>
                                  <span className={View.classes('site-pill blue', 'view-teacherportalview')}>
                                    {s.value.inviteCode}
                                    {': '}
                                    {visibleActiveClass.inviteCode}
                                  </span>
                                  <button
                                    onClick={() => {
                                      if (account)
                                        return void send({ action: 'rotate', classId: visibleActiveClass.id });
                                      visibleActiveClass.inviteCode = randomCode();
                                      visibleActiveClass.inviteExpiresAt = Date.now() + 7 * 86_400_000;
                                    }}
                                    className={View.classes('site-btn sm', 'view-teacherportalview')}
                                  >
                                    <RefreshCw size={13} />
                                    {s.value.resetCode}
                                  </button>
                                  <button
                                    onClick={() =>
                                      account
                                        ? void send({ action: 'archive', classId: visibleActiveClass.id })
                                        : (visibleActiveClass.archived = true)
                                    }
                                    className={View.classes('site-btn danger sm', 'view-teacherportalview')}
                                  >
                                    <Archive size={13} />
                                    {s.value.archiveClass}
                                  </button>
                                </div>
                              ) : null}
                            </div>
                            <div className={View.classes('site-list', 'view-teacherportalview')}>
                              {View.items(visibleActiveClass.members).map((m, __index) => (
                                <View.Fragment key={View.keyFor(m.userId)}>
                                  {
                                    <div className={View.classes('site-list-row', 'view-teacherportalview')}>
                                      <span className="view-teacherportalview">
                                        <strong className="view-teacherportalview">{m.name}</strong>{' '}
                                        <span className={View.classes('site-pill', 'view-teacherportalview')}>
                                          {m.role}
                                        </span>
                                      </span>
                                      {m.role === 'student' && !visibleActiveClass.archived ? (
                                        <button
                                          onClick={() => removeMember(m.userId)}
                                          className={View.classes('site-btn sm', 'view-teacherportalview')}
                                        >
                                          <UserMinus size={13} />
                                          {isZh.value ? '移除' : 'Remove'}
                                        </button>
                                      ) : null}
                                    </div>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <>
                        {activeSection.value === 'resources' && visibleActiveClass ? (
                          <>
                            <form
                              onSubmit={(e) => {
                                e.preventDefault();
                                publishResource();
                              }}
                              className={View.classes('site-panel', 'view-teacherportalview')}
                              style={View.style('display:grid;gap:10px;margin-bottom:16px;')}
                            >
                              <div className={View.classes('site-row', 'view-teacherportalview')}>
                                <input
                                  placeholder={isZh.value ? '资源标题' : 'Resource title'}
                                  className={View.classes('inp', 'view-teacherportalview')}
                                  style={View.style('flex:1;')}
                                  value={newResTitle.value ?? ''}
                                  onInput={(__event) => {
                                    newResTitle.value = View.inputValue(__event.currentTarget, newResTitle.value);
                                  }}
                                />
                                <select
                                  className={View.classes('inp', 'view-teacherportalview')}
                                  style={View.style('width:140px;')}
                                  value={newResSkill.value ?? ''}
                                  onChange={(__event) => {
                                    newResSkill.value = View.inputValue(__event.currentTarget, newResSkill.value);
                                  }}
                                >
                                  <option value="writing" className="view-teacherportalview">
                                    {'writing'}
                                  </option>
                                  <option value="reading" className="view-teacherportalview">
                                    {'reading'}
                                  </option>
                                  <option value="listening" className="view-teacherportalview">
                                    {'listening'}
                                  </option>
                                  <option value="speaking" className="view-teacherportalview">
                                    {'speaking'}
                                  </option>
                                  <option value="vocab" className="view-teacherportalview">
                                    {'vocab'}
                                  </option>
                                  <option value="mock" className="view-teacherportalview">
                                    {'mock'}
                                  </option>
                                </select>
                              </div>
                              <input
                                placeholder={isZh.value ? '学生可见题目说明' : 'Student-visible prompt'}
                                className={View.classes('inp', 'view-teacherportalview')}
                                value={newResSummary.value ?? ''}
                                onInput={(__event) => {
                                  newResSummary.value = View.inputValue(__event.currentTarget, newResSummary.value);
                                }}
                              />
                              <input
                                placeholder={
                                  isZh.value ? '仅教师可见答案/评分量表' : 'Teacher-only answer key / rubric'
                                }
                                className={View.classes('inp', 'view-teacherportalview')}
                                value={newResRubric.value ?? ''}
                                onInput={(__event) => {
                                  newResRubric.value = View.inputValue(__event.currentTarget, newResRubric.value);
                                }}
                              />
                              <div className="view-teacherportalview">
                                <button
                                  type="submit"
                                  disabled={visibleActiveClass.archived || !newResTitle.value.trim()}
                                  className={View.classes('site-btn primary sm', 'view-teacherportalview')}
                                >
                                  <Plus size={14} />
                                  {s.value.publishResource}
                                </button>
                              </div>
                            </form>
                            <div className={View.classes('site-list', 'view-teacherportalview')}>
                              {View.items(visibleActiveClass.resources).map((r, __index) => (
                                <View.Fragment key={View.keyFor(r.id)}>
                                  {
                                    <article
                                      className={View.classes('site-panel', 'view-teacherportalview')}
                                      style={View.style('margin-bottom:12px;display:grid;gap:6px;')}
                                    >
                                      <div
                                        className={View.classes('site-row', 'view-teacherportalview')}
                                        style={View.style('justify-content:space-between;')}
                                      >
                                        <strong className="view-teacherportalview">{r.title}</strong>
                                        <span className={View.classes('site-pill blue', 'view-teacherportalview')}>
                                          {'v'}
                                          {r.version}
                                          {' · '}
                                          {r.skill}
                                        </span>
                                      </div>
                                      <p className={View.classes('site-note', 'view-teacherportalview')}>{r.summary}</p>
                                      <p
                                        className={View.classes('site-note', 'view-teacherportalview')}
                                        style={View.style('color:#1e429f;')}
                                      >
                                        {'Rubric (private): '}
                                        {r.answerKeyPrivate}
                                      </p>
                                    </article>
                                  }
                                </View.Fragment>
                              ))}
                            </div>
                          </>
                        ) : (
                          <>
                            {activeSection.value === 'assignments' && visibleActiveClass ? (
                              <>
                                <form
                                  onSubmit={(e) => {
                                    e.preventDefault();
                                    createAssignment();
                                  }}
                                  className={View.classes('site-panel', 'view-teacherportalview')}
                                  style={View.style('display:grid;gap:10px;margin-bottom:16px;')}
                                >
                                  <div className={View.classes('site-grid-3', 'view-teacherportalview')}>
                                    <input
                                      placeholder={isZh.value ? '作业标题' : 'Assignment title'}
                                      className={View.classes('inp', 'view-teacherportalview')}
                                      value={newAsgTitle.value ?? ''}
                                      onInput={(__event) => {
                                        newAsgTitle.value = View.inputValue(__event.currentTarget, newAsgTitle.value);
                                      }}
                                    />
                                    <select
                                      className={View.classes('inp', 'view-teacherportalview')}
                                      value={newAsgResId.value ?? ''}
                                      onChange={(__event) => {
                                        newAsgResId.value = View.inputValue(__event.currentTarget, newAsgResId.value);
                                      }}
                                    >
                                      {View.items(visibleActiveClass.resources).map((r, __index) => (
                                        <View.Fragment key={View.keyFor(__index)}>
                                          {
                                            <option value={r.id} className="view-teacherportalview">
                                              {r.title}
                                              {' (v'}
                                              {r.version}
                                              {')'}
                                            </option>
                                          }
                                        </View.Fragment>
                                      ))}
                                    </select>
                                    <input
                                      type="date"
                                      className={View.classes('inp', 'view-teacherportalview')}
                                      value={newAsgDue.value ?? ''}
                                      onInput={(__event) => {
                                        newAsgDue.value = View.inputValue(__event.currentTarget, newAsgDue.value);
                                      }}
                                    />
                                  </div>
                                  <div className={View.classes('site-row', 'view-teacherportalview')}>
                                    <label
                                      className={View.classes('site-row', 'view-teacherportalview')}
                                      style={View.style('font-size:13px;')}
                                    >
                                      <input
                                        type="checkbox"
                                        className="view-teacherportalview"
                                        checked={newAsgAllowLate.value}
                                        onChange={(__event) => {
                                          newAsgAllowLate.value = __event.currentTarget.checked;
                                        }}
                                      />
                                      {isZh.value ? '允许迟交（标记）' : 'Allow late'}
                                    </label>
                                    <label
                                      className={View.classes('site-row', 'view-teacherportalview')}
                                      style={View.style('font-size:13px;')}
                                    >
                                      {isZh.value ? '最大次数' : 'Max attempts'}
                                      <input
                                        type="number"
                                        min="1"
                                        max="5"
                                        className={View.classes('inp', 'view-teacherportalview')}
                                        style={View.style('width:72px;')}
                                        value={newAsgMaxAttempts.value ?? ''}
                                        onInput={(__event) => {
                                          newAsgMaxAttempts.value = View.inputValue(
                                            __event.currentTarget,
                                            newAsgMaxAttempts.value,
                                          );
                                        }}
                                      />
                                    </label>
                                    <button
                                      type="submit"
                                      disabled={visibleActiveClass.archived || !newAsgTitle.value.trim()}
                                      className={View.classes('site-btn primary sm', 'view-teacherportalview')}
                                    >
                                      <Plus size={14} />
                                      {s.value.createAssignment}
                                    </button>
                                  </div>
                                </form>
                                <div className={View.classes('site-list', 'view-teacherportalview')}>
                                  {View.items(visibleActiveClass.assignments).length ? (
                                    View.items(visibleActiveClass.assignments).map((asg, __index) => (
                                      <View.Fragment key={View.keyFor(asg.id)}>
                                        {
                                          <div className={View.classes('site-list-row', 'view-teacherportalview')}>
                                            <div className="view-teacherportalview">
                                              <strong className="view-teacherportalview">{asg.title}</strong>{' '}
                                              <span className={View.classes('site-pill', 'view-teacherportalview')}>
                                                {'v'}
                                                {asg.resourceVersion}
                                              </span>
                                              <div className={View.classes('site-note', 'view-teacherportalview')}>
                                                {isZh.value ? '应交' : 'Recipients'}
                                                {': '}
                                                {asg.recipientIds.length}
                                                {' · '}
                                                {isZh.value ? '已交' : 'Submissions'}
                                                {': '}
                                                {asg.submissions.length}
                                                {' · Due '}
                                                {new Date(asg.dueAt).toLocaleDateString(localeStore.value)}
                                              </div>
                                            </div>
                                          </div>
                                        }
                                      </View.Fragment>
                                    ))
                                  ) : (
                                    <div className={View.classes('site-empty', 'view-teacherportalview')}>
                                      {s.value.noData}
                                    </div>
                                  )}
                                </div>
                              </>
                            ) : (
                              <>
                                {activeSection.value === 'grading' && visibleActiveClass ? (
                                  <>
                                    <div
                                      className={View.classes('site-row', 'view-teacherportalview')}
                                      style={View.style('margin-bottom:12px;')}
                                    >
                                      {View.items(['all', 'pending', 'late', 'graded', 'returned'] as const).map(
                                        (f, __index) => (
                                          <View.Fragment key={View.keyFor(__index)}>
                                            {
                                              <button
                                                onClick={() => (gradeFilter.value = f)}
                                                className={View.classes(
                                                  'site-btn sm',
                                                  gradeFilter.value === f && 'primary',
                                                  'view-teacherportalview',
                                                )}
                                              >
                                                {f}
                                              </button>
                                            }
                                          </View.Fragment>
                                        ),
                                      )}
                                    </div>
                                    <div
                                      className="view-teacherportalview"
                                      style={View.style('display:grid;gap:12px;')}
                                    >
                                      {View.items(allPending.value).length ? (
                                        View.items(allPending.value).map(({ asg, sub }, __index) => (
                                          <View.Fragment key={View.keyFor(sub.id)}>
                                            {
                                              <article
                                                className={View.classes('site-panel', 'view-teacherportalview')}
                                                style={View.style('display:grid;gap:10px;')}
                                              >
                                                <div
                                                  className={View.classes('site-row', 'view-teacherportalview')}
                                                  style={View.style('justify-content:space-between;')}
                                                >
                                                  <span className="view-teacherportalview">
                                                    <strong className="view-teacherportalview">
                                                      {sub.studentName}
                                                    </strong>
                                                    {' · '}
                                                    {asg.title}
                                                    {' (#'}
                                                    {sub.attemptNo}
                                                    {')'}
                                                  </span>
                                                  <div className={View.classes('site-row', 'view-teacherportalview')}>
                                                    <span
                                                      className={View.classes(
                                                        'site-pill',
                                                        sub.isLate && 'amber',
                                                        !sub.isLate && 'green',
                                                        'view-teacherportalview',
                                                      )}
                                                    >
                                                      {sub.isLate ? s.value.lateTag : s.value.onTimeTag}
                                                    </span>
                                                    <span
                                                      className={View.classes(
                                                        'site-pill blue',
                                                        'view-teacherportalview',
                                                      )}
                                                    >
                                                      {sub.status === 'graded'
                                                        ? s.value.gradedTag
                                                        : sub.status === 'returned'
                                                          ? s.value.returnedTag
                                                          : s.value.draftTag}
                                                    </span>
                                                  </div>
                                                </div>
                                                <p
                                                  className="view-teacherportalview"
                                                  style={View.style('font-size:14px;white-space:pre-wrap;')}
                                                >
                                                  {sub.content}
                                                </p>
                                                <div className={View.classes('site-row', 'view-teacherportalview')}>
                                                  <input
                                                    type="number"
                                                    step="0.5"
                                                    min="0"
                                                    max="9"
                                                    placeholder={s.value.scoreDraft}
                                                    className={View.classes('inp', 'view-teacherportalview')}
                                                    style={View.style('width:120px;')}
                                                    value={sub.scoreDraft ?? ''}
                                                    onInput={(__event) => {
                                                      sub.scoreDraft = View.inputValue(
                                                        __event.currentTarget,
                                                        sub.scoreDraft,
                                                      );
                                                    }}
                                                  />
                                                  <input
                                                    placeholder={s.value.commentDraft}
                                                    className={View.classes('inp', 'view-teacherportalview')}
                                                    style={View.style('flex:1;')}
                                                    value={sub.commentDraft ?? ''}
                                                    onInput={(__event) => {
                                                      sub.commentDraft = View.inputValue(
                                                        __event.currentTarget,
                                                        sub.commentDraft,
                                                      );
                                                    }}
                                                  />
                                                </div>
                                                {sub.publishedScore !== null ? (
                                                  <input
                                                    placeholder={
                                                      isZh.value
                                                        ? '改分原因（修改已发布成绩必填）'
                                                        : 'Reason for grade change (required)'
                                                    }
                                                    className={View.classes('inp', 'view-teacherportalview')}
                                                    value={changeReasons.value[sub.id] ?? ''}
                                                    onInput={(__event) => {
                                                      changeReasons.value[sub.id] = View.inputValue(
                                                        __event.currentTarget,
                                                        changeReasons.value[sub.id],
                                                      );
                                                    }}
                                                  />
                                                ) : null}
                                                <div className={View.classes('site-row', 'view-teacherportalview')}>
                                                  <button
                                                    disabled={Boolean(busySubId.value)}
                                                    onClick={() => runAiAssist(asg, sub)}
                                                    className={View.classes('site-btn sm', 'view-teacherportalview')}
                                                  >
                                                    <WandSparkles size={13} />
                                                    {s.value.aiAssistDraft}
                                                  </button>
                                                  <button
                                                    onClick={() => returnWork(sub)}
                                                    className={View.classes('site-btn sm', 'view-teacherportalview')}
                                                  >
                                                    {s.value.returnForRevision}
                                                  </button>
                                                  <button
                                                    onClick={() => publishGrade(sub)}
                                                    className={View.classes(
                                                      'site-btn primary sm',
                                                      'view-teacherportalview',
                                                    )}
                                                  >
                                                    {s.value.publishGrade}
                                                  </button>
                                                </div>
                                                {sub.auditLog.length ? (
                                                  <div className={View.classes('site-note', 'view-teacherportalview')}>
                                                    {'Audit: '}
                                                    {sub.auditLog.map((a) => `${a.action}(${a.detail})`).join(' · ')}
                                                  </div>
                                                ) : null}
                                              </article>
                                            }
                                          </View.Fragment>
                                        ))
                                      ) : (
                                        <div className={View.classes('site-empty', 'view-teacherportalview')}>
                                          {isZh.value ? '暂无学生提交作业。' : 'No student submissions yet.'}
                                        </div>
                                      )}
                                    </div>
                                  </>
                                ) : (
                                  <>
                                    {visibleActiveClass
                                      ? (() => {
                                          const expected = visibleActiveClass.assignments.reduce(
                                            (sum, a) => sum + a.recipientIds.length,
                                            0,
                                          );
                                          const submitted = visibleActiveClass.assignments.reduce(
                                            (sum, a) => sum + new Set(a.submissions.map((sub) => sub.studentId)).size,
                                            0,
                                          );
                                          const graded = visibleActiveClass.assignments.reduce(
                                            (sum, a) =>
                                              sum + a.submissions.filter((sub) => sub.status === 'graded').length,
                                            0,
                                          );
                                          return (
                                            <>
                                              <div className={View.classes('site-stat-bar', 'view-teacherportalview')}>
                                                <div className={View.classes('site-stat', 'view-teacherportalview')}>
                                                  <span className="view-teacherportalview">
                                                    {isZh.value ? '班级学生' : 'Students'}
                                                  </span>
                                                  <strong className="view-teacherportalview">
                                                    {
                                                      visibleActiveClass.members.filter((m) => m.role === 'student')
                                                        .length
                                                    }
                                                  </strong>
                                                </div>
                                                <div className={View.classes('site-stat', 'view-teacherportalview')}>
                                                  <span className="view-teacherportalview">
                                                    {isZh.value ? '作业总数' : 'Assignments'}
                                                  </span>
                                                  <strong className="view-teacherportalview">
                                                    {visibleActiveClass.assignments.length}
                                                  </strong>
                                                </div>
                                                <div className={View.classes('site-stat', 'view-teacherportalview')}>
                                                  <span className="view-teacherportalview">
                                                    {isZh.value ? '提交完成率' : 'Completion'}
                                                  </span>
                                                  <strong className="view-teacherportalview">
                                                    {expected ? Math.round((submitted / expected) * 100) + '%' : '—'}
                                                  </strong>
                                                </div>
                                                <div className={View.classes('site-stat', 'view-teacherportalview')}>
                                                  <span className="view-teacherportalview">
                                                    {isZh.value ? '已发布批改' : 'Published'}
                                                  </span>
                                                  <strong className="view-teacherportalview">{graded}</strong>
                                                </div>
                                              </div>
                                              <p className={View.classes('site-note', 'view-teacherportalview')}>
                                                {isZh.value
                                                  ? '未交作业与零分严格分开统计；分母采用每次作业发布时的应交名单快照。'
                                                  : 'Missing submissions are tracked separately from zero scores using recipient snapshots.'}
                                              </p>
                                            </>
                                          );
                                        })()
                                      : null}
                                  </>
                                )}
                              </>
                            )}
                          </>
                        )}
                      </>
                    )}
                  </>
                ) : null}
              </section>
            </div>
          </main>
        </div>
      </>
    );
  };
});
export default TeacherPortalView;
