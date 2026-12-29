import { retryLimit } from '../../site/tutorProgress';
import { useEffect, useState } from 'react';
import { useSignals } from '@preact/signals-react/runtime';
import { Check, Pause, Play, Square } from 'lucide-react';
import { authStore } from '../../auth';
import { localeStore } from '../../i18n';
import { taskBudgetText } from '../../i18n/teacher';
import type { TutorSession } from './tutorSession';
import { useTutorTasks, type TutorTask } from './useTutorTasks';
import TutorMarkdown from './TutorMarkdown';
import './TutorTasks.css';

function labels(zh: boolean) {
  return zh
    ? {
        storage: '学习空间不足，请整理后继续组卷。',
        queued: '排队中',
        running: '执行中',
        paused: '已暂停',
        failed: '需要重试',
        completed: '已完成',
        cancelled: '已取消',
        unknown: '上次请求结果未知，继续可能产生重复费用。',
        context: '内容超出上下文，请缩短目标后新建任务。',
        access: '登录已失效，请重新登录后继续。',
        model: '模型配置已变化，请确认当前模型后继续。',
        interrupted: '上次请求已中断，继续时将重新执行未完成的步骤。',
        provider: '模型暂时不可用，请检查配置后重试。',
        ...taskBudgetText['zh-CN'],
        format: '本步结果格式异常或过长，可从这里重试。',
        plan: '拆解目标',
        summary: '整理最终成果',
      }
    : {
        storage: 'Make space in your study records, then resume.',
        queued: 'Queued',
        running: 'In progress',
        paused: 'Paused',
        failed: 'Retry needed',
        completed: 'Completed',
        cancelled: 'Cancelled',
        unknown: 'The previous call may have been billed. Retrying may incur another charge.',
        context: 'Context limit reached. Start a shorter task.',
        access: 'Sign in again to resume.',
        model: 'Check the selected model before resuming.',
        interrupted: 'The unfinished step will be repeated.',
        provider: 'Check the provider and retry.',
        ...taskBudgetText.en,
        format: 'Unexpected or excessive output. Retry this step.',
        plan: 'Plan the work',
        summary: 'Assemble the final answer',
      };
}

const englishMockSteps = [
  'Listening · 40 questions',
  'Reading · 40 questions',
  'Writing · Task 1',
  'Writing · Task 2',
  'Speaking · Part 1',
  'Speaking · Part 2',
  'Speaking · Part 3',
  'Assemble and save',
];

function MockProgress({ task, zh }: { task: TutorTask; zh: boolean }) {
  const size = englishMockSteps.length;
  const completed = task.outputs.length;
  return (
    <div className="mock-progress">
      {Array.from({ length: task.mockSets ?? 0 }, (_, set) => {
        const first = set * size;
        const count = Math.max(0, Math.min(size, completed - first));
        const active = completed >= first && count < size;
        return (
          <details key={set} open={active}>
            <summary>
              <span>{zh ? '第 ' + (set + 1) + ' 套' : 'Mock ' + (set + 1)}</span>
              <span>
                {count === size ? <Check size={15} /> : null}
                {count} / {size}
              </span>
            </summary>
            <ol>
              {task.steps.slice(first, first + size).map((title, index) => (
                <li key={index} aria-current={active && index === count ? 'step' : undefined}>
                  <span>{index < count ? <Check size={15} /> : index + 1}</span>
                  {zh ? title.split(' · ').slice(1).join(' · ') : englishMockSteps[index]}
                </li>
              ))}
            </ol>
          </details>
        );
      })}
    </div>
  );
}

function Checkpoints({ task, zh }: { task: TutorTask; zh: boolean }) {
  const copy = labels(zh);
  const steps = task.mockSets
    ? task.steps
    : task.steps.length
      ? [copy.plan, ...task.steps, copy.summary]
      : [copy.plan];
  const completed = task.mockSets
    ? task.outputs.length
    : task.result
      ? steps.length
      : task.steps.length
        ? task.outputs.length + 1
        : 0;
  return (
    <article className="checkpoints">
      <progress aria-label={zh ? '任务进度' : 'Task progress'} value={completed} max={steps.length} />
      {task.mockSets ? (
        <MockProgress task={task} zh={zh} />
      ) : (
        <ol>
          {steps.map((title, index) => {
            const content = index > 0 ? task.outputs[index - 1] : undefined;
            const done = index < completed;
            return (
              <li key={index} aria-current={index === completed ? 'step' : undefined}>
                <span>{done ? <Check size={15} /> : index + 1}</span>
                {content ? (
                  <details>
                    <summary>{title}</summary>
                    <TutorMarkdown content={content} zh={zh} />
                  </details>
                ) : (
                  <div>{title}</div>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {!!task.mockSets && (
        <p>
          {zh ? '已保存' : 'Saved'} {task.savedSets ?? 0}/{task.mockSets}
          {' · '}
          {task.savedSets ? (
            <a href="/practice/ai/mock">{zh ? '进入模拟考试' : 'Open mock exams'}</a>
          ) : zh ? (
            '组卷完成后即可开始'
          ) : (
            'Available after assembly'
          )}
        </p>
      )}
      {!!task.retries && (
        <p role="status">
          {task.status === 'queued' || task.status === 'running'
            ? zh
              ? '本步重试中'
              : 'Retrying this step'
            : zh
              ? '本步已重试'
              : 'Retries for this step'}{' '}
          {task.retries}/{retryLimit}
        </p>
      )}
      {task.problem && (
        <p className="task-issue" role="alert">
          {copy[task.problem]}
        </p>
      )}
    </article>
  );
}

// Keep the terminal state even after a later task takes the current slot.
export function cancelledSummary(task: TutorTask) {
  const zh = localeStore.value.startsWith('zh');
  const heading = zh ? '任务已取消' : 'Task cancelled';
  return [heading, ...task.outputs.map((text, index) => '### ' + task.steps[index] + '\n\n' + text)].join(
    '\n\n',
  );
}

export function useConversationTasks(session: TutorSession) {
  const account = authStore.value.user?.id;
  const model = session.selectedModel.value;
  const state = useTutorTasks(
    account,
    model?.id,
    session.selection.value?.modelRevision,
    session.taskRevision.value,
  );
  const { box } = state;
  const savedSets = box?.task?.savedSets;
  const batchId = box?.task?.id;
  useEffect(() => {
    if (savedSets && authStore.value.user?.id === account) void session.syncExams();
  }, [account, batchId, savedSets, session]);

  // Persist finished results in the ordinary conversation. Progress polls
  // never rewrite unrelated messages or user-authored text.
  useEffect(() => {
    if (!box || authStore.value.user?.id !== account) return;
    const current = box.task;
    session.activeTaskThread.value =
      current && ['running', 'queued', 'paused'].includes(current.status) ? current.thread : null;
    for (const task of [box.task, ...(box.recent ?? [])]) {
      if (!task || (!task.result && task.status !== 'cancelled')) continue;
      const thread = session.study.threads.find((row) => row.remoteId === task.thread);
      const reply = thread?.messages.find((item) => item.taskId === task.id);
      const content = task.result || cancelledSummary(task);
      if (reply && reply.content !== content) reply.content = content;
      if (reply && task.savedSets && reply.studyResult?.kind !== 'mock') {
        reply.studyResult = { kind: 'mock', id: task.id };
      }
    }
  }, [box, account, session]);
  return state;
}

type TaskState = ReturnType<typeof useConversationTasks>;
export function FinishedTask({ state, id, thread }: { state: TaskState; id: string; thread?: string }) {
  useSignals();
  const box = state.box;
  if (!box || !thread) return null;
  const task = [box.task, ...(box.recent ?? [])].find((row) => row?.id === id && row.thread === thread);
  if (task?.status !== 'completed' || !task.result) return null;
  const zh = localeStore.value.startsWith('zh');
  const total = task.steps.length + (task.mockSets ? 0 : 2);
  return (
    <details className="tutor-tasks">
      <summary>
        {labels(zh).completed} · {total} / {total}
      </summary>
      <Checkpoints task={task} zh={zh} />
    </details>
  );
}

export function InlineTask({ session, state, id }: { session: TutorSession; state: TaskState; id: string }) {
  useSignals();
  const zh = localeStore.value.startsWith('zh');
  const { box, error, busy, running, refresh, command } = state;
  const [failed, setFailed] = useState(false);
  const stepCount = box?.task?.steps.length;
  useEffect(() => {
    if (stepCount && running && session.nearBottom()) void session.scrollDown();
  }, [stepCount, running, session]);
  const task = box?.task;
  const retry = (
    <button
      type="button"
      onClick={() => {
        setFailed(false);
        refresh();
      }}
    >
      {zh ? '刷新状态' : 'Refresh status'}
    </button>
  );
  if (!task || task.id !== id)
    return (
      <div className="tutor-activity" role="status">
        {zh ? '正在同步任务进度' : 'Loading progress'}
        {retry}
      </div>
    );
  const copy = labels(zh);
  async function action(type: 'pause' | 'resume' | 'cancel') {
    if (
      type === 'cancel' &&
      !confirm(zh ? '取消后无法继续，已完成的步骤会保留。' : 'Cancel permanently and keep completed steps?')
    )
      return;
    if (
      type === 'resume' &&
      !confirm(
        zh
          ? '将目标和已完成步骤发送至当前模型，重新执行未完成的步骤？'
          : 'Send the goal and checkpoints to the selected model and retry the unfinished step?',
      )
    )
      return;
    setFailed(!(await command(type)));
  }
  return (
    <div className="tutor-tasks">
      <div className="task-meta">
        <div className="tutor-activity" role="status">
          {running && <span className="activity-ring" aria-hidden="true" />}
          {copy[task.status]} ·{' '}
          {task.steps.length ? task.outputs.length + ' / ' + task.steps.length : copy.plan}
        </div>
        <span>
          {task.model} · {new Date(task.updated).toLocaleTimeString()}
        </span>
      </div>
      <p>
        {zh
          ? '小 A 会逐步完成并汇总，关页后仍会继续。每一步使用模型额度，退出登录或更换模型会暂停。'
          : 'Work continues after closing the page. Each step uses model quota. Signing out or changing models pauses work.'}
      </p>
      <Checkpoints task={task} zh={zh} />
      {task.status !== 'cancelled' && task.status !== 'completed' && (
        <div className="task-actions">
          {running ? (
            <button disabled={busy} onClick={() => action('pause')}>
              <Pause size={15} />
              {zh ? '暂停' : 'Pause'}
            </button>
          ) : (
            <button
              className="task-primary"
              disabled={!session.selectedModel.value?.enabled || busy}
              onClick={() => action('resume')}
            >
              <Play size={15} />
              {zh ? '从断点继续' : 'Resume'}
            </button>
          )}
          <button disabled={busy} onClick={() => action('cancel')}>
            <Square size={14} />
            {zh ? '取消任务' : 'Cancel task'}
          </button>
        </div>
      )}
      {(!!error || failed) && (
        <p role="alert">
          {zh ? '操作未确认，请刷新任务状态。' : 'Request not confirmed. Refresh task status.'} {retry}
        </p>
      )}
    </div>
  );
}

// A second device may not have the originating chat yet. Always offer a way
// back, without automatically changing whichever conversation is open.
export function TaskReturn({ session, state }: { session: TutorSession; state: TaskState }) {
  useSignals();
  const task = state.box?.task;
  const zh = localeStore.value.startsWith('zh');
  if (
    !task ||
    task.status === 'cancelled' ||
    session.thread.value?.messages.some((item) => item.taskId === task.id)
  )
    return null;
  function restore() {
    if (!task) return;
    let chat = session.study.threads.find((row) => row.remoteId === task.thread);
    if (!chat) {
      session.study.threads.unshift({
        id: crypto.randomUUID(),
        remoteId: task.thread,
        messages: [{ role: 'user', content: task.goal }],
      });
      chat = session.study.threads[0]!;
    }
    if (!chat.messages.some((item) => item.taskId === task.id))
      chat.messages.push({ role: 'assistant', content: task.result || '', taskId: task.id });
    session.select(chat.sample, chat);
  }
  return (
    <button className="task-jump" onClick={restore}>
      {labels(zh)[task.status]} · {task.goal.slice(0, 42)} ↗
    </button>
  );
}
