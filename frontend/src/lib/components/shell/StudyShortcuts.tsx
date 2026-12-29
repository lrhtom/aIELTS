import * as View from '../../react/view';
import { localeStore } from '../../i18n';
import { routeStore } from '../../router';
import { studentData } from '../../site/student';
import { links } from '../../site/navigation';
import { apiClient } from '../../api';
import { authStore } from '../../auth';
import { runDeterministicWorkflow } from '../../site/workflows';
import { BookOpen, Languages, X } from 'lucide-react';
import './StudyShortcuts.css';

const StudyShortcuts = View.component(function StudyShortcuts() {
  const { study, ext } = studentData();
  const zh = View.computed(() => localeStore.value.startsWith('zh'));
  const key = 'aielts:welcome:1:' + (authStore.value.user?.id ?? 'guest');
  const open = View.state(false),
    guide = View.state(false);
  const query = View.state(''),
    answer = View.state(''),
    todo = View.state(''),
    notice = View.state('');
  const busy = View.state(false);
  let controller: AbortController | undefined;
  const localLinks = View.computed(() => ext.shortcuts.filter((item) => /^\/(?!\/)[\w/-]+$/.test(item.href)));
  View.onMount(() => {
    try {
      guide.value = routeStore.value.path === '/' && !localStorage.getItem(key);
    } catch {
      guide.value = false;
    }
  });
  View.onDestroy(() => controller?.abort());
  function close() {
    open.value = guide.value = false;
    try {
      localStorage.setItem(key, '1');
    } catch {
      /* The guide still works without persistence. */
    }
  }
  function show() {
    const selected = window.getSelection()?.toString().trim().slice(0, 1000);
    if (selected && !busy.value) {
      query.value = selected;
      answer.value = '';
    }
    open.value = true;
  }
  async function translate() {
    const text = query.value.trim();
    if (!text || busy.value) return;
    controller = new AbortController();
    busy.value = true;
    answer.value = '';
    try {
      const res = await runDeterministicWorkflow({
        workflowId: 'translate',
        endpoint: '/api/v1/workflows/generate',
        input: { skill: 'translate', text },
        csrfToken: apiClient.getCsrfToken(),
        signal: controller.signal,
        maxRetries: 0,
        validateInput: () => null,
        preparePayload: (input) => input,
        validateSchema: (raw) =>
          raw && typeof raw === 'object' && 'prompt' in raw && typeof raw.prompt === 'string'
            ? raw.prompt
            : null,
      });
      answer.value =
        res.data ??
        (zh.value
          ? '翻译未完成，请检查模型设置或重试。'
          : 'Translation unavailable. Check model settings or try again.');
    } finally {
      busy.value = false;
    }
  }
  function add() {
    const text = todo.value.trim();
    if (!text) return;
    study.tasks.unshift({ text, done: false });
    todo.value = '';
    notice.value = zh.value ? '已添加到待办' : 'Task added';
  }
  return () => (
    <>
      <View.Listener
        target="window"
        event="keydown"
        handler={(event) => {
          if (event.key === 'Escape' && open.value) close();
          if (event.altKey && event.key.toLowerCase() === 't') {
            event.preventDefault();
            show();
          }
        }}
      />
      <div className="study-shortcuts">
        {!open.value && (
          <button
            className="shortcut-launch"
            title={zh.value ? '学习工具 · Alt+T' : 'Study tools · Alt+T'}
            aria-label={zh.value ? '学习工具' : 'Study tools'}
            onMouseDown={(e) => e.preventDefault()}
            onClick={show}
          >
            <Languages size={19} />
          </button>
        )}
        {guide.value && !open.value && routeStore.value.path === '/' && (
          <aside>
            <button onClick={close} aria-label={zh.value ? '关闭引导' : 'Dismiss'}>
              <X size={15} />
            </button>
            <strong>{zh.value ? '第一次使用？' : 'New here?'}</strong>
            <p>
              {zh.value
                ? '从题库选一份练习，提交后到学习统计看结果。选中文字按 Alt+T，可打开翻译和待办。'
                : 'Start with the question bank and review your results in Insights. Select text and press Alt+T for translation and tasks.'}
            </p>
            <a href={links.collection} onClick={close}>
              {zh.value ? '打开题库' : 'Open question bank'}
            </a>
          </aside>
        )}
        {open.value && (
          <section aria-label={zh.value ? '学习工具' : 'Study tools'}>
            <header>
              <strong>{zh.value ? '学习工具' : 'Study tools'}</strong>
              <button aria-label={zh.value ? '关闭' : 'Close'} onClick={close}>
                <X size={18} />
              </button>
            </header>
            <nav>
              {localLinks.value.map((link) => (
                <a key={link.id} href={link.href}>
                  {link.label}
                </a>
              ))}
              <a href={links.notes}>{zh.value ? '笔记' : 'Notes'}</a>
              <a href={links.tasks}>{zh.value ? '待办' : 'Tasks'}</a>
            </nav>
            <label>
              {zh.value ? '划词翻译 · Alt+T' : 'Translation · Alt+T'}
              <textarea
                rows={3}
                disabled={busy.value}
                value={query.value}
                maxLength={1000}
                onChange={(e) => {
                  query.value = e.target.value;
                  answer.value = '';
                }}
              />
            </label>
            <button className="submit" disabled={busy.value || !query.value.trim()} onClick={translate}>
              {busy.value ? '…' : zh.value ? '翻译' : 'Translate'}
            </button>
            <div role="status">{answer.value}</div>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                add();
              }}
            >
              <input
                aria-label={zh.value ? '新待办' : 'New task'}
                placeholder={zh.value ? '记下下一步' : 'Next task'}
                maxLength={240}
                value={todo.value}
                onChange={(e) => {
                  todo.value = e.target.value;
                  notice.value = '';
                }}
              />
              <button className="submit" disabled={!todo.value.trim()}>
                {zh.value ? '添加' : 'Add'}
              </button>
            </form>
            <span role="status">{notice.value}</span>
            <details>
              <summary>
                <BookOpen size={15} /> {zh.value ? '使用手册与公告' : 'Guide and updates'}
              </summary>
              <p>
                {zh.value
                  ? '练习会自动保存。题库可重做和收藏，个人中心可查看学习记录。登录后可在设备间同步，冲突时请先导出本地副本。'
                  : 'Practice saves automatically. Revisit or star items from the bank. Sign in for sync and export a backup if edits conflict.'}
              </p>
              <p>
                {zh.value
                  ? '本版新增公开模板和分步写作课程。普通出题与批改不扣 AT，小 A 对话按单独规则结算。'
                  : 'Published templates and staged writing lessons are available. Standard workflows use 0 AT. Tutor chat is billed separately.'}
              </p>
            </details>
          </section>
        )}
      </div>
    </>
  );
});
export default StudyShortcuts;
