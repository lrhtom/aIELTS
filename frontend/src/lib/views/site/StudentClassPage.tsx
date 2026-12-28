import * as View from '../../react/view';
import './StudentClassPage.css';
import { onMount, untrack } from '../../react/view';
import ClassroomUpdates from '../../components/site/ClassroomUpdates';
import { authStore } from '../../auth';
import { classrooms, SiteError } from '../../site/backend';
import { BookOpenCheck, Plus, Send, ShieldCheck } from 'lucide-react';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import type { ClassroomAssignment, ExtendedSiteState } from '../../site/types';
type ViewProps = { ext: ExtendedSiteState };
const StudentClassPage = View.component<ViewProps>(function StudentClassPage(__input) {
  const ext = View.prop(__input, 'ext');

  const account = untrack(() => authStore.value.user);
  const studentId = account?.id ?? 'u-demo-1';
  const serverClasses = View.state<ExtendedSiteState['classrooms']>([]);
  let saving = false;

  onMount(() => {
    if (account) void send();
  });

  async function send(command?: object) {
    if (saving) return false;
    saving = true;
    errorMsg.value = statusMsg.value = '';
    try {
      serverClasses.value = await classrooms(false, command);
      if (command) statusMsg.value = s.value.saved;
      return true;
    } catch (error) {
      errorMsg.value =
        error instanceof SiteError && error.status === 403 ? s.value.classDenied : s.value.classRequestFailed;
      return false;
    } finally {
      saving = false;
    }
  }

  const joinCode = View.state('');
  const submissionTexts = View.state<Record<string, string>>({});
  const statusMsg = View.state('');
  const errorMsg = View.state('');

  const myClasses = View.computed(() =>
    (account ? serverClasses.value : ext.value.classrooms).filter((c) => c.members.some((m) => m.userId === studentId)),
  );
  const activeClass = View.computed(
    () => myClasses.value.find((c) => c.id === ext.value.activeClassroomId) ?? myClasses.value[0] ?? null,
  );

  async function joinByCode() {
    errorMsg.value = '';
    statusMsg.value = '';
    const code = joinCode.value.trim().toUpperCase();
    if (account) {
      const oldIds = new Set(serverClasses.value.map((c) => c.id));
      if (await send({ action: 'join', code })) {
        const added = serverClasses.value.find((c) => !oldIds.has(c.id));
        if (added) ext.value.activeClassroomId = added.id;
        joinCode.value = '';
      }
      return;
    }
    const target = ext.value.classrooms.find(
      (c) => c.inviteCode.toUpperCase() === code && c.inviteExpiresAt > Date.now() && !c.archived,
    );
    if (!target) {
      errorMsg.value = s.value.invalidInvite;
      return;
    }
    if (target.members.some((m) => m.userId === studentId)) {
      statusMsg.value = s.value.alreadyMember;
      return;
    }
    target.members.push({
      userId: studentId,
      name: ext.value.goals.displayName || 'Student A (Demo)',
      role: 'student',
      joinedAt: Date.now(),
    });
    ext.value.activeClassroomId = target.id;
    joinCode.value = '';
    statusMsg.value = s.value.joinedSuccess;
  }

  async function submitAssignment(asg: ClassroomAssignment) {
    if (!activeClass.value || activeClass.value.archived) return;
    errorMsg.value = '';
    const text = (submissionTexts.value[asg.id] ?? '').trim();
    if (!text) return;
    const mine = asg.submissions.filter((sub) => sub.studentId === studentId);
    if (mine.length >= asg.maxAttempts) {
      errorMsg.value = localeStore.value.startsWith('zh') ? '已达到最大提交次数。' : 'Maximum attempts reached.';
      return;
    }
    if (account) {
      if (
        await send({
          action: 'submit',
          classId: activeClass.value.id,
          assignmentId: asg.id,
          attemptNo: mine.length + 1,
          content: text,
        })
      )
        submissionTexts.value[asg.id] = '';
      return;
    }
    const now = Date.now();
    asg.submissions.unshift({
      id: crypto.randomUUID(),
      assignmentId: asg.id,
      studentId: studentId,
      studentName: ext.value.goals.displayName || 'Student A (Demo)',
      attemptNo: mine.length + 1,
      submittedAt: now,
      isLate: now > asg.dueAt,
      content: text,
      status: 'submitted',
      scoreDraft: null,
      commentDraft: '',
      publishedScore: null,
      publishedComment: '',
      publishedAt: null,
      aiDraftFeedback: '',
      auditLog: [{ at: now, actor: studentId, action: 'submit', detail: `attempt #${mine.length + 1}` }],
    });
    submissionTexts.value[asg.id] = '';
    statusMsg.value = s.value.saved;
  }
  return () => {
    const visibleActiveClass = activeClass.value;
    return (
      <section className={View.classes('site-page', 'view-studentclasspage')}>
        <div className={View.classes('site-head', 'view-studentclasspage')}>
          <div className="view-studentclasspage">
            <h1 className="view-studentclasspage">
              {localeStore.value.startsWith('zh') ? '我的班级与作业' : 'My Classes & Assignments'}
            </h1>
            <p className="view-studentclasspage">
              {localeStore.value.startsWith('zh')
                ? '仅展示学生本人已加入的班级、待办作业与已发布成绩；教师端与管理端已完全独立。'
                : 'Shows only your enrolled classes, assignments, and published grades. Teacher and Admin portals are separate.'}
            </p>
          </div>
          <span className={View.classes('site-pill blue', 'view-studentclasspage')}>
            <ShieldCheck size={13} />
            {s.value.roleStudent}
          </span>
        </div>
        {account && serverClasses.value.length ? (
          <ClassroomUpdates rooms={serverClasses.value} refresh={() => send()} />
        ) : null}
        {statusMsg.value ? (
          <div role="status" className={View.classes('site-alert info', 'view-studentclasspage')}>
            {statusMsg.value}
          </div>
        ) : null}
        {errorMsg.value ? (
          <div role="alert" className={View.classes('site-alert error', 'view-studentclasspage')}>
            {errorMsg.value}
          </div>
        ) : null}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            joinByCode();
          }}
          className={View.classes('site-panel site-row', 'view-studentclasspage')}
          style={View.style('margin-bottom:16px;')}
        >
          <input
            placeholder={s.value.inviteCode}
            aria-label={s.value.inviteCode}
            maxLength={12}
            className={View.classes('inp', 'view-studentclasspage')}
            style={View.style('width:200px;')}
            value={joinCode.value ?? ''}
            onInput={(__event) => {
              joinCode.value = View.inputValue(__event.currentTarget, joinCode.value);
            }}
          />
          <button
            type="submit"
            disabled={!joinCode.value.trim()}
            className={View.classes('site-btn primary sm', 'view-studentclasspage')}
          >
            <Plus size={14} />
            {s.value.joinByCode}
          </button>
          <span className={View.classes('site-note', 'view-studentclasspage')}>{s.value.answerKeyHidden}</span>
        </form>
        <div className={View.classes('site-row', 'view-studentclasspage')} style={View.style('margin-bottom:14px;')}>
          {View.items(myClasses.value).map((cls, __index) => (
            <View.Fragment key={View.keyFor(cls.id)}>
              {
                <button
                  onClick={() => (ext.value.activeClassroomId = cls.id)}
                  className={View.classes(
                    'site-btn sm',
                    visibleActiveClass?.id === cls.id && 'primary',
                    'view-studentclasspage',
                  )}
                >
                  {cls.name}{' '}
                  {cls.archived ? (
                    <>
                      {'('}
                      {s.value.archivedBadge}
                      {')'}
                    </>
                  ) : null}
                </button>
              }
            </View.Fragment>
          ))}
        </div>
        {visibleActiveClass ? (
          <>
            <div
              className={View.classes('site-panel', 'view-studentclasspage')}
              style={View.style('margin-bottom:16px;display:grid;gap:6px;')}
            >
              <div
                className={View.classes('site-row', 'view-studentclasspage')}
                style={View.style('justify-content:space-between;')}
              >
                <strong className="view-studentclasspage">{visibleActiveClass.name}</strong>
                <span className={View.classes('site-note', 'view-studentclasspage')}>
                  {visibleActiveClass.teacherName}
                </span>
              </div>
              <p className={View.classes('site-note', 'view-studentclasspage')}>{visibleActiveClass.description}</p>
            </div>
            <div className={View.classes('site-section', 'view-studentclasspage')}>
              <h2 className="view-studentclasspage">
                <BookOpenCheck size={15} style={View.style('display:inline;margin-right:6px;')} />
                {s.value.assignments}
                {' ('}
                {visibleActiveClass.assignments.length}
                {')'}
              </h2>
              <div className="view-studentclasspage" style={View.style('display:grid;gap:14px;')}>
                {View.items(visibleActiveClass.assignments).length ? (
                  View.items(visibleActiveClass.assignments).map((asg, __index) => (
                    <View.Fragment key={View.keyFor(asg.id)}>
                      {(() => {
                        const mine = asg.submissions.filter((sub) => sub.studentId === studentId);
                        return (
                          <article
                            className={View.classes('site-panel', 'view-studentclasspage')}
                            style={View.style('display:grid;gap:10px;')}
                          >
                            <div
                              className={View.classes('site-row', 'view-studentclasspage')}
                              style={View.style('justify-content:space-between;')}
                            >
                              <strong className="view-studentclasspage">{asg.title}</strong>
                              <span className={View.classes('site-note', 'view-studentclasspage')}>
                                {' v'}
                                {asg.resourceVersion}
                                {' · Due '}
                                {new Date(asg.dueAt).toLocaleDateString(localeStore.value)}
                                {' · '}
                                {mine.length}
                                {'/'}
                                {asg.maxAttempts}
                              </span>
                            </div>
                            <p className={View.classes('site-note', 'view-studentclasspage')}>{asg.instructions}</p>
                            {!visibleActiveClass.archived && mine.length < asg.maxAttempts ? (
                              <>
                                <textarea
                                  rows={4}
                                  placeholder={
                                    localeStore.value.startsWith('zh')
                                      ? '输入作业内容后提交…'
                                      : 'Write your assignment response…'
                                  }
                                  className={View.classes('inp', 'view-studentclasspage')}
                                  value={submissionTexts.value[asg.id] ?? ''}
                                  onInput={(__event) => {
                                    submissionTexts.value[asg.id] = View.inputValue(
                                      __event.currentTarget,
                                      submissionTexts.value[asg.id],
                                    );
                                  }}
                                />
                                <div className="view-studentclasspage">
                                  <button
                                    disabled={!submissionTexts.value[asg.id]?.trim()}
                                    onClick={() => submitAssignment(asg)}
                                    className={View.classes('site-btn primary sm', 'view-studentclasspage')}
                                  >
                                    <Send size={13} />
                                    {s.value.submitWork}
                                  </button>
                                </div>
                              </>
                            ) : null}
                            {View.items(mine).map((sub, __index) => (
                              <View.Fragment key={View.keyFor(sub.id)}>
                                {
                                  <div className={View.classes('sub-box', 'view-studentclasspage')}>
                                    <div
                                      className={View.classes('site-row', 'view-studentclasspage')}
                                      style={View.style('justify-content:space-between;')}
                                    >
                                      <strong className="view-studentclasspage">
                                        {'#'}
                                        {sub.attemptNo}
                                      </strong>
                                      <div className={View.classes('site-row', 'view-studentclasspage')}>
                                        <span
                                          className={View.classes(
                                            'site-pill',
                                            sub.isLate && 'amber',
                                            !sub.isLate && 'green',
                                            'view-studentclasspage',
                                          )}
                                        >
                                          {sub.isLate ? s.value.lateTag : s.value.onTimeTag}
                                        </span>
                                        <span className={View.classes('site-pill blue', 'view-studentclasspage')}>
                                          {sub.status === 'graded'
                                            ? s.value.gradedTag
                                            : sub.status === 'returned'
                                              ? s.value.returnedTag
                                              : s.value.pending}
                                        </span>
                                      </div>
                                    </div>
                                    <p
                                      className="view-studentclasspage"
                                      style={View.style('font-size:13.5px;white-space:pre-wrap;')}
                                    >
                                      {sub.content}
                                    </p>
                                    {sub.publishedScore !== null ? (
                                      <div className={View.classes('site-alert info', 'view-studentclasspage')}>
                                        <strong className="view-studentclasspage">
                                          {'Band '}
                                          {sub.publishedScore}
                                        </strong>
                                        {sub.publishedComment ? (
                                          <>
                                            {' · '}
                                            {sub.publishedComment}
                                          </>
                                        ) : null}
                                      </div>
                                    ) : null}
                                  </div>
                                }
                              </View.Fragment>
                            ))}
                          </article>
                        );
                      })()}
                    </View.Fragment>
                  ))
                ) : (
                  <div className={View.classes('site-empty', 'view-studentclasspage')}>{s.value.noData}</div>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className={View.classes('site-empty', 'view-studentclasspage')}>
            {localeStore.value.startsWith('zh')
              ? '暂未加入任何班级，可输入邀请口令加入（演示口令：DEMO7A）。'
              : 'Not enrolled in any class yet. Join using an invite code (demo: DEMO7A).'}
          </div>
        )}
      </section>
    );
  };
});
export default StudentClassPage;
