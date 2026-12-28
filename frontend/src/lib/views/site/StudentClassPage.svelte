<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import ClassroomUpdates from '../../components/site/ClassroomUpdates.svelte';
  import { authStore } from '../../auth';
  import { classrooms, SiteError } from '../../site/backend';
  import { BookOpenCheck, Plus, Send, ShieldCheck } from '@lucide/svelte';
  import { localeStore } from '../../i18n';
  import { siteText as s } from '../../i18n/site';
  import type { ClassroomAssignment, ExtendedSiteState } from '../../site/types';

  let { ext = $bindable() }: { ext: ExtendedSiteState } = $props();

  const account = untrack(() => $authStore.user);
  const studentId = account?.id ?? 'u-demo-1';
  let serverClasses = $state<ExtendedSiteState['classrooms']>([]);
  let saving = false;
  onMount(() => { if (account) void send(); });

  async function send(command?: object) {
    if (saving) return false;
    saving = true;
    errorMsg = statusMsg = '';
    try {
      serverClasses = await classrooms(false, command);
      if (command) statusMsg = $s.saved;
      return true;
    } catch (error) {
      errorMsg = error instanceof SiteError && error.status === 403 ? $s.classDenied : $s.classRequestFailed;
      return false;
    } finally {
      saving = false;
    }
  }

  let joinCode = $state('');
  let submissionTexts = $state<Record<string, string>>({});
  let statusMsg = $state('');
  let errorMsg = $state('');

  const myClasses = $derived(
    (account ? serverClasses : ext.classrooms).filter((c) => c.members.some((m) => m.userId === studentId)),
  );
  const activeClass = $derived(
    myClasses.find((c) => c.id === ext.activeClassroomId) ?? myClasses[0] ?? null,
  );

  async function joinByCode() {
    errorMsg = '';
    statusMsg = '';
    const code = joinCode.trim().toUpperCase();
    if (account) {
      const oldIds = new Set(serverClasses.map((c) => c.id));
      if (await send({ action: 'join', code })) {
        const added = serverClasses.find((c) => !oldIds.has(c.id));
        if (added) ext.activeClassroomId = added.id;
        joinCode = '';
      }
      return;
    }
    const target = ext.classrooms.find(
      (c) => c.inviteCode.toUpperCase() === code && c.inviteExpiresAt > Date.now() && !c.archived,
    );
    if (!target) {
      errorMsg = $s.invalidInvite;
      return;
    }
    if (target.members.some((m) => m.userId === studentId)) {
      statusMsg = $s.alreadyMember;
      return;
    }
    target.members.push({
      userId: studentId,
      name: ext.goals.displayName || 'Student A (Demo)',
      role: 'student',
      joinedAt: Date.now(),
    });
    ext.activeClassroomId = target.id;
    joinCode = '';
    statusMsg = $s.joinedSuccess;
  }

  async function submitAssignment(asg: ClassroomAssignment) {
    if (!activeClass || activeClass.archived) return;
    errorMsg = '';
    const text = (submissionTexts[asg.id] ?? '').trim();
    if (!text) return;
    const mine = asg.submissions.filter((sub) => sub.studentId === studentId);
    if (mine.length >= asg.maxAttempts) {
      errorMsg = $localeStore.startsWith('zh') ? '已达到最大提交次数。' : 'Maximum attempts reached.';
      return;
    }
    if (account) {
      if (await send({ action: 'submit', classId: activeClass.id, assignmentId: asg.id,
        attemptNo: mine.length + 1, content: text })) submissionTexts[asg.id] = '';
      return;
    }
    const now = Date.now();
    asg.submissions.unshift({
      id: crypto.randomUUID(),
      assignmentId: asg.id,
      studentId: studentId,
      studentName: ext.goals.displayName || 'Student A (Demo)',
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
    submissionTexts[asg.id] = '';
    statusMsg = $s.saved;
  }
</script>

<section class="site-page">
  <div class="site-head">
    <div>
      <h1>{$localeStore.startsWith('zh') ? '我的班级与作业' : 'My Classes & Assignments'}</h1>
      <p>{$localeStore.startsWith('zh') ? '仅展示学生本人已加入的班级、待办作业与已发布成绩；教师端与管理端已完全独立。' : 'Shows only your enrolled classes, assignments, and published grades. Teacher and Admin portals are separate.'}</p>
    </div>
    <span class="site-pill blue"><ShieldCheck size={13} />{$s.roleStudent}</span>
  </div>

  {#if account && serverClasses.length}<ClassroomUpdates rooms={serverClasses} refresh={() => send()} />{/if}
  {#if statusMsg}<div class="site-alert info" role="status">{statusMsg}</div>{/if}
  {#if errorMsg}<div class="site-alert error" role="alert">{errorMsg}</div>{/if}

  <form class="site-panel site-row" style="margin-bottom:16px;" onsubmit={(e) => { e.preventDefault(); joinByCode(); }}>
    <input
      class="inp"
      style="width:200px;"
      placeholder={$s.inviteCode}
      aria-label={$s.inviteCode}
      bind:value={joinCode}
      maxlength="12"
    />
    <button class="site-btn primary sm" type="submit" disabled={!joinCode.trim()}><Plus size={14} />{$s.joinByCode}</button>
    <span class="site-note">{$s.answerKeyHidden}</span>
  </form>

  <div class="site-row" style="margin-bottom:14px;">
    {#each myClasses as cls (cls.id)}
      <button
        class="site-btn sm"
        class:primary={activeClass?.id === cls.id}
        onclick={() => (ext.activeClassroomId = cls.id)}
      >
        {cls.name} {#if cls.archived}({$s.archivedBadge}){/if}
      </button>
    {/each}
  </div>

  {#if activeClass}
    <div class="site-panel" style="margin-bottom:16px;display:grid;gap:6px;">
      <div class="site-row" style="justify-content:space-between;">
        <strong>{activeClass.name}</strong>
        <span class="site-note">{activeClass.teacherName}</span>
      </div>
      <p class="site-note">{activeClass.description}</p>
    </div>

    <div class="site-section">
      <h2><BookOpenCheck size={15} style="display:inline;margin-right:6px;" />{$s.assignments} ({activeClass.assignments.length})</h2>
      <div style="display:grid;gap:14px;">
        {#each activeClass.assignments as asg (asg.id)}
          {@const mine = asg.submissions.filter((sub) => sub.studentId === studentId)}
          <article class="site-panel" style="display:grid;gap:10px;">
            <div class="site-row" style="justify-content:space-between;">
              <strong>{asg.title}</strong>
              <span class="site-note">
                v{asg.resourceVersion} · Due {new Date(asg.dueAt).toLocaleDateString($localeStore)} · {mine.length}/{asg.maxAttempts}
              </span>
            </div>
            <p class="site-note">{asg.instructions}</p>

            {#if !activeClass.archived && mine.length < asg.maxAttempts}
              <textarea
                class="inp"
                rows="4"
                placeholder={$localeStore.startsWith('zh') ? '输入作业内容后提交…' : 'Write your assignment response…'}
                bind:value={submissionTexts[asg.id]}
              ></textarea>
              <div>
                <button class="site-btn primary sm" disabled={!submissionTexts[asg.id]?.trim()} onclick={() => submitAssignment(asg)}>
                  <Send size={13} />{$s.submitWork}
                </button>
              </div>
            {/if}

            {#each mine as sub (sub.id)}
              <div class="sub-box">
                <div class="site-row" style="justify-content:space-between;">
                  <strong>#{sub.attemptNo}</strong>
                  <div class="site-row">
                    <span class="site-pill" class:amber={sub.isLate} class:green={!sub.isLate}>
                      {sub.isLate ? $s.lateTag : $s.onTimeTag}
                    </span>
                    <span class="site-pill blue">
                      {sub.status === 'graded' ? $s.gradedTag : sub.status === 'returned' ? $s.returnedTag : $s.pending}
                    </span>
                  </div>
                </div>
                <p style="font-size:13.5px;white-space:pre-wrap;">{sub.content}</p>
                {#if sub.publishedScore !== null}
                  <div class="site-alert info">
                    <strong>Band {sub.publishedScore}</strong>
                    {#if sub.publishedComment} · {sub.publishedComment}{/if}
                  </div>
                {/if}
              </div>
            {/each}
          </article>
        {:else}
          <div class="site-empty">{$s.noData}</div>
        {/each}
      </div>
    </div>
  {:else}
    <div class="site-empty">{$localeStore.startsWith('zh') ? '暂未加入任何班级，可输入邀请口令加入（演示口令：DEMO7A）。' : 'Not enrolled in any class yet. Join using an invite code (demo: DEMO7A).'}</div>
  {/if}
</section>

<style>
  .inp { border: 1px solid #d9dce2; border-radius: 8px; padding: 8px 10px; font-size: 13.5px; background: #fff; width: 100%; min-width: 0; }
  .sub-box { border: 1px solid #e4e7ec; border-radius: 9px; padding: 10px 12px; background: #fafbfc; display: grid; gap: 6px; }
</style>
