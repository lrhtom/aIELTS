import * as View from '../../react/view';
import './CommunityPrompts.css';
import { onMount, tick } from '../../react/view';
import { Heart, Copy, Plus, Star, Trash2 } from 'lucide-react';
import { authStore, timeZoneStore } from '../../auth';
import { localeStore } from '../../i18n';
import { siteText as s } from '../../i18n/site';
import { formatDateTime, formatNumber } from '../../format';
import { siteRequest, SiteError } from '../../site/backend';
import { SKILLS, type PromptItem } from '../../site/types';

type Prompt = PromptItem & { mine?: boolean; favoriteCount?: number };

type Command =
  | { action: 'publish'; title: string; content: string; skill: Prompt['skill'] }
  | { action: 'like' | 'favorite'; id: string; value: boolean }
  | { action: 'delete'; id: string };
type ViewProps = {
  owner: string | null;
  demo?: Prompt[];
  guestName?: string;
};
const CommunityPrompts = View.component<ViewProps>(function CommunityPrompts(__input) {
  const owner = View.prop(__input, 'owner');
  const demo = View.prop(__input, 'demo');
  const guestName = View.prop(__input, 'guestName');

  const zh = {
    demo: '访客演示 · 仅在此浏览器保存，其他用户无法看到。',
    public: '发布后，标题、提示词全文和作者名称将公开展示。请勿填写隐私信息或密钥。',
    confirm: '确认公开发布',
    general: '通用',
    mine: '我的发布',
    local: '访客',
    saved: '已保存到本机',
    published: '已公开发布',
    liked: '取消点赞',
    like: '点赞',
    remove: '确定删除此提示词吗？',
    byte: '字节',
    scope: '提示词分类',
    jump: '跳转',
    first: '首页',
    last: '末页',
    previous: '上一页',
    next: '下一页',
    page: '页码',
    failed: '请求失败，请刷新页面核对后再试。',
    denied: '当前账号没有执行此操作的权限。',
    refresh: '刷新',
    copyFailed: '复制失败，请选择正文后手动复制。',
    range: '标题最多 300 字节，正文最多 12000 字节。',
    compose: '撰写提示词',
    browse: '社区',
    publishedBy: '作者',
    total: '共 {n} 条',
  };
  const en: typeof zh = {
    demo: 'Guest demo · Saved only in this browser. Other users cannot see these prompts.',
    public: 'The title, full prompt and author name will be public. Do not include private details or secrets.',
    confirm: 'Confirm public post',
    general: 'General',
    mine: 'My posts',
    local: 'Guest',
    saved: 'Saved locally',
    published: 'Published publicly',
    liked: 'Unlike',
    like: 'Like',
    remove: 'Delete this prompt?',
    byte: 'bytes',
    scope: 'Prompt category',
    jump: 'Go',
    first: 'First',
    last: 'Last',
    previous: 'Previous',
    next: 'Next',
    page: 'Page number',
    failed: 'Request failed. Refresh and check before retrying.',
    denied: 'This account cannot perform that action.',
    refresh: 'Refresh',
    copyFailed: 'Unable to copy automatically. Select the text and copy manually.',
    range: 'Limit titles to 300 bytes and content to 12000 bytes.',
    compose: 'Write prompt',
    browse: 'Community',
    publishedBy: 'Author',
    total: '{n} prompts',
  };
  const text = View.computed(() => (localeStore.value.startsWith('zh') ? zh : en));
  const allowed = View.computed(
    () =>
      authStore.value.initialized &&
      !authStore.value.loading &&
      (owner.value
        ? authStore.value.authenticated && authStore.value.user?.id === owner.value
        : !authStore.value.user && !authStore.value.authenticated && !authStore.value.error && !!demo.value),
  );
  const skills = ['general', ...SKILLS] as const;
  const pageSize = 20;
  const controller = new AbortController();
  const encoder = new TextEncoder();
  const title = View.state('');
  const content = View.state('');
  const skill = View.state<Prompt['skill']>('writing');
  const filter = View.state<Prompt['skill'] | 'all'>('all');
  const sort = View.state<'newest' | 'popular'>('newest');
  const view = View.state<'browse' | 'favorites' | 'mine' | 'compose'>('browse');
  const page = View.state(1);
  const jump = View.state<number>();
  const remote = View.state<Prompt[]>();
  const search = View.state('');
  const busy = View.state(false);
  const notice = View.state('');
  const error = View.state('');
  const copied = View.state('');
  let copyTimer: ReturnType<typeof setTimeout> | undefined;
  const top = View.state<HTMLElement>();

  const list = View.computed(() => (owner.value ? remote.value : demo.value));
  const titleBytes = View.computed(() => encoder.encode(title.value.trim()).length);
  const contentBytes = View.computed(() => encoder.encode(content.value.trim()).length);
  const tooLong = View.computed(() => titleBytes.value > 300 || contentBytes.value > 12000);
  const ready = View.computed(
    () => !busy.value && allowed.value && !tooLong.value && !!title.value.trim() && !!content.value.trim(),
  );
  const filtered = View.computed(() => {
    const term = search.value.trim().toLowerCase();
    return (list.value ?? [])
      .filter(
        (item) =>
          (filter.value === 'all' || item.skill === filter.value) &&
          (view.value !== 'favorites' || item.favorited) &&
          (view.value !== 'mine' || item.mine) &&
          (!term || [item.title, item.author, item.content].some((value) => value.toLowerCase().includes(term))),
      )
      .sort((a, b) => (sort.value === 'popular' ? b.likes - a.likes : 0) || b.createdAt - a.createdAt);
  });
  const pages = View.computed(() => Math.max(1, Math.ceil(filtered.value.length / pageSize)));
  const current = View.computed(() => Math.min(page.value, pages.value));
  const first = View.computed(() => Math.max(1, Math.min(current.value - 2, pages.value - 4)));
  const numbers = View.computed(() => Array.from({ length: Math.min(5, pages.value) }, (_, i) => first.value + i));

  function label(value: Prompt['skill']) {
    return value === 'general' ? text.value.general : s.value[value];
  }

  function changeView(next: typeof view.value) {
    view.value = next;
    page.value = 1;
    jump.value = undefined;
    notice.value = error.value = '';
  }

  async function go(next?: number) {
    if (!next || !Number.isInteger(next) || next < 1 || next > pages.value) return;
    page.value = next;
    jump.value = undefined;
    await tick();
    top.value?.scrollIntoView({ block: 'start' });
  }

  async function copy(item: Prompt) {
    error.value = '';
    try {
      await navigator.clipboard.writeText(item.content);
      clearTimeout(copyTimer);
      copied.value = item.id;
      copyTimer = setTimeout(() => (copied.value = ''), 2000);
    } catch {
      error.value = text.value.copyFailed;
    }
  }

  function updateDemo(command: Command) {
    if (!demo.value || owner.value || !allowed.value) return;
    if (command.action === 'publish') {
      demo.value.unshift({
        id: crypto.randomUUID(),
        skill: command.skill,
        title: command.title,
        content: command.content,
        author: guestName.value || text.value.local,
        mine: true,
        likes: 0,
        liked: false,
        favoriteCount: 0,
        favorited: false,
        createdAt: Date.now(),
      });
      return;
    }
    const item = demo.value.find((value) => value.id === command.id);
    if (!item) return;
    if (command.action === 'delete') {
      demo.value = demo.value.filter((value) => value.id !== item.id);
    } else if (command.action === 'like' && item.liked !== command.value) {
      item.liked = command.value;
      item.likes = Math.max(0, item.likes + (command.value ? 1 : -1));
    } else if (command.action === 'favorite' && item.favorited !== command.value) {
      const count = item.favoriteCount ?? Number(item.favorited);
      item.favorited = command.value;
      item.favoriteCount = Math.max(0, count + (command.value ? 1 : -1));
    }
  }

  async function request(command?: Command) {
    if (busy.value || !allowed.value) return;
    if (command?.action === 'delete') {
      const item = list.value?.find((entry) => entry.id === command.id);
      if (!item || (owner.value && !item.mine) || !window.confirm(text.value.remove + ' ' + item.title)) return;
    }
    if (
      command?.action === 'publish' &&
      (!ready.value || (owner.value && !window.confirm(text.value.public + '\n' + text.value.confirm + '?')))
    )
      return;
    error.value = notice.value = '';
    busy.value = true;
    try {
      if (owner.value) {
        const result = await siteRequest<{ prompts: Prompt[] }>('prompts', command, 'POST', controller.signal);
        if (controller.signal.aborted || !allowed.value) return;
        remote.value = result.prompts ?? [];
      } else if (command) {
        updateDemo(command);
      }
      if (command?.action === 'publish') {
        title.value = content.value = search.value = '';
        filter.value = 'all';
        sort.value = 'newest';
        changeView('browse');
        notice.value = owner.value ? text.value.published : text.value.saved;
      } else if (page.value > pages.value) {
        page.value = pages.value;
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      const denied = failure instanceof SiteError && [401, 403].includes(failure.status);
      if (denied) remote.value = undefined;
      error.value = denied ? text.value.denied : text.value.failed;
    } finally {
      busy.value = false;
    }
  }

  onMount(() => {
    if (owner.value) void request();
    return () => {
      controller.abort();
      clearTimeout(copyTimer);
    };
  });
  return () => (
    <section
      className={View.classes('prompts', 'view-communityprompts')}
      ref={View.refFor(__input, 'top', (__node) => {
        top.value = __node;
      })}
    >
      {!owner.value ? (
        <div className={View.classes('site-alert info', 'view-communityprompts')}>{text.value.demo}</div>
      ) : null}
      <div className={View.classes('site-row modes', 'view-communityprompts')}>
        <button
          onClick={() => changeView('browse')}
          className={View.classes('site-btn sm', view.value === 'browse' && 'primary', 'view-communityprompts')}
        >
          {text.value.browse}
        </button>
        <button
          onClick={() => changeView('favorites')}
          className={View.classes('site-btn sm', view.value === 'favorites' && 'primary', 'view-communityprompts')}
        >
          {s.value.tabFavorites}
        </button>
        <button
          onClick={() => changeView('mine')}
          className={View.classes('site-btn sm', view.value === 'mine' && 'primary', 'view-communityprompts')}
        >
          {text.value.mine}
        </button>
        <button
          onClick={() => changeView('compose')}
          className={View.classes('site-btn sm', view.value === 'compose' && 'primary', 'view-communityprompts')}
        >
          <Plus size={14} />
          {text.value.compose}
        </button>
        {owner.value ? (
          <button
            disabled={busy.value}
            onClick={() => request()}
            className={View.classes('site-btn sm refresh', 'view-communityprompts')}
          >
            {busy.value ? s.value.loading : text.value.refresh}
          </button>
        ) : null}
      </div>
      {notice.value ? (
        <div role="status" className={View.classes('site-alert info', 'view-communityprompts')}>
          {notice.value}
        </div>
      ) : null}
      {error.value ? (
        <div role="alert" className={View.classes('site-alert error', 'view-communityprompts')}>
          {error.value}
        </div>
      ) : null}
      {allowed.value && view.value === 'compose' ? (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void request({
              action: 'publish',
              title: title.value.trim(),
              content: content.value.trim(),
              skill: skill.value,
            });
          }}
          className={View.classes('site-panel', 'view-communityprompts')}
        >
          {owner.value ? (
            <p className={View.classes('site-alert info', 'view-communityprompts')}>{text.value.public}</p>
          ) : null}
          <div className={View.classes('site-row', 'view-communityprompts')}>
            <input
              required={true}
              disabled={busy.value}
              aria-label={s.value.promptTitle}
              placeholder={s.value.promptTitle}
              maxLength={300}
              className={View.classes('title', 'view-communityprompts')}
              value={title.value ?? ''}
              onInput={(__event) => {
                title.value = View.inputValue(__event.currentTarget, title.value);
              }}
            />
            <select
              aria-label={text.value.scope}
              disabled={busy.value}
              className="view-communityprompts"
              value={skill.value ?? ''}
              onChange={(__event) => {
                skill.value = View.inputValue(__event.currentTarget, skill.value);
              }}
            >
              {View.items(skills).map((value, __index) => (
                <View.Fragment key={View.keyFor(__index)}>
                  {
                    <option value={value} className="view-communityprompts">
                      {label(value)}
                    </option>
                  }
                </View.Fragment>
              ))}
            </select>
          </div>
          <textarea
            required={true}
            disabled={busy.value}
            rows={8}
            aria-label={s.value.promptContent}
            placeholder={s.value.promptContent}
            maxLength={12000}
            className="view-communityprompts"
            value={content.value ?? ''}
            onInput={(__event) => {
              content.value = View.inputValue(__event.currentTarget, content.value);
            }}
          />
          <div className={View.classes('site-note', 'view-communityprompts')}>
            {s.value.promptTitle} {titleBytes.value}
            {'/300 '}
            {text.value.byte}
            {' · '}
            {s.value.promptContent} {contentBytes.value}
            {'/12000 '}
            {text.value.byte}
          </div>
          {tooLong.value ? (
            <p className={View.classes('site-alert error', 'view-communityprompts')}>{text.value.range}</p>
          ) : null}
          <div className={View.classes('site-row', 'view-communityprompts')}>
            <button
              type="submit"
              disabled={!ready.value}
              className={View.classes('site-btn primary sm', 'view-communityprompts')}
            >
              {s.value.publishPrompt}
            </button>
            <button
              type="button"
              disabled={busy.value}
              onClick={() => changeView('browse')}
              className={View.classes('site-btn sm', 'view-communityprompts')}
            >
              {s.value.back}
            </button>
          </div>
        </form>
      ) : (
        <>
          {allowed.value && list.value ? (
            <>
              <div className={View.classes('site-row', 'view-communityprompts')}>
                <input
                  type="search"
                  aria-label={s.value.search}
                  placeholder={s.value.search}
                  onInput={(__event) => {
                    search.value = View.inputValue(__event.currentTarget, search.value);
                    (() => (page.value = 1))?.();
                  }}
                  className="view-communityprompts"
                  value={search.value ?? ''}
                />
                <select
                  aria-label={text.value.scope}
                  onChange={(__event) => {
                    filter.value = View.inputValue(__event.currentTarget, filter.value);
                    (() => (page.value = 1))?.();
                  }}
                  className="view-communityprompts"
                  value={filter.value ?? ''}
                >
                  <option value="all" className="view-communityprompts">
                    {s.value.tabAll}
                  </option>
                  {View.items(skills).map((value, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <option value={value} className="view-communityprompts">
                          {label(value)}
                        </option>
                      }
                    </View.Fragment>
                  ))}
                </select>
                <button
                  onClick={() => {
                    sort.value = 'newest';
                    page.value = 1;
                  }}
                  className={View.classes('site-btn sm', sort.value === 'newest' && 'primary', 'view-communityprompts')}
                >
                  {s.value.sortNewest}
                </button>
                <button
                  onClick={() => {
                    sort.value = 'popular';
                    page.value = 1;
                  }}
                  className={View.classes(
                    'site-btn sm',
                    sort.value === 'popular' && 'primary',
                    'view-communityprompts',
                  )}
                >
                  {s.value.sortPopular}
                </button>
                <span className={View.classes('site-note', 'view-communityprompts')}>
                  {text.value.total.replace('{n}', formatNumber(filtered.value.length, localeStore.value))}
                </span>
              </div>
              {View.items(filtered.value.slice((current.value - 1) * pageSize, current.value * pageSize)).length ? (
                View.items(filtered.value.slice((current.value - 1) * pageSize, current.value * pageSize)).map(
                  (item, __index) => (
                    <View.Fragment key={View.keyFor(item.id)}>
                      {
                        <article className={View.classes('site-panel', 'view-communityprompts')}>
                          <div className={View.classes('site-row', 'view-communityprompts')}>
                            <span className={View.classes('site-pill blue', 'view-communityprompts')}>
                              {label(item.skill)}
                            </span>
                            <strong className="view-communityprompts">{item.title}</strong>
                            <button
                              onClick={() => copy(item)}
                              className={View.classes('site-btn sm refresh', 'view-communityprompts')}
                            >
                              <Copy size={14} />
                              {copied.value === item.id ? s.value.copied : s.value.copy}
                            </button>
                          </div>
                          <p className="view-communityprompts">{item.content}</p>
                          <div className={View.classes('site-row', 'view-communityprompts')}>
                            <span className={View.classes('site-note', 'view-communityprompts')}>
                              {text.value.publishedBy}
                              {' · '}
                              {item.author}
                              {' · '}
                              {formatDateTime(new Date(item.createdAt), localeStore.value, timeZoneStore.value)}
                            </span>
                            <button
                              disabled={busy.value}
                              aria-pressed={item.liked}
                              aria-label={item.liked ? text.value.liked : text.value.like}
                              onClick={() => request({ action: 'like', id: item.id, value: !item.liked })}
                              className={View.classes('site-btn sm refresh', 'view-communityprompts')}
                            >
                              <Heart size={14} fill={item.liked ? '#e11d48' : 'none'} />
                              {item.likes}
                            </button>
                            <button
                              disabled={busy.value}
                              aria-pressed={item.favorited}
                              aria-label={item.favorited ? s.value.unfavorite : s.value.favorite}
                              onClick={() => request({ action: 'favorite', id: item.id, value: !item.favorited })}
                              className={View.classes('site-btn sm', 'view-communityprompts')}
                            >
                              <Star size={14} fill={item.favorited ? '#d97706' : 'none'} />
                              {item.favoriteCount ?? Number(item.favorited)}
                            </button>
                            {!owner.value || item.mine ? (
                              <button
                                disabled={busy.value}
                                aria-label={s.value.delete}
                                onClick={() => request({ action: 'delete', id: item.id })}
                                className={View.classes('site-btn sm', 'view-communityprompts')}
                              >
                                <Trash2 size={14} />
                              </button>
                            ) : null}
                          </div>
                        </article>
                      }
                    </View.Fragment>
                  ),
                )
              ) : (
                <div className={View.classes('site-empty', 'view-communityprompts')}>{s.value.noData}</div>
              )}
              {pages.value > 1 ? (
                <nav aria-label={text.value.page} className={View.classes('site-row', 'view-communityprompts')}>
                  <button
                    disabled={current.value === 1}
                    onClick={() => go(1)}
                    className={View.classes('site-btn sm', 'view-communityprompts')}
                  >
                    {text.value.first}
                  </button>
                  <button
                    disabled={current.value === 1}
                    onClick={() => go(current.value - 1)}
                    className={View.classes('site-btn sm', 'view-communityprompts')}
                  >
                    {text.value.previous}
                  </button>
                  {first.value > 1 ? <span className="view-communityprompts">{'…'}</span> : null}
                  {View.items(numbers.value).map((n, __index) => (
                    <View.Fragment key={View.keyFor(__index)}>
                      {
                        <button
                          aria-current={current.value === n ? 'page' : undefined}
                          onClick={() => go(n)}
                          className={View.classes(
                            'site-btn sm',
                            current.value === n && 'primary',
                            'view-communityprompts',
                          )}
                        >
                          {n}
                        </button>
                      }
                    </View.Fragment>
                  ))}
                  {first.value + 4 < pages.value ? <span className="view-communityprompts">{'…'}</span> : null}
                  <button
                    disabled={current.value === pages.value}
                    onClick={() => go(current.value + 1)}
                    className={View.classes('site-btn sm', 'view-communityprompts')}
                  >
                    {text.value.next}
                  </button>
                  <button
                    disabled={current.value === pages.value}
                    onClick={() => go(pages.value)}
                    className={View.classes('site-btn sm', 'view-communityprompts')}
                  >
                    {text.value.last}
                  </button>
                  <form
                    onSubmit={(event) => {
                      event.preventDefault();
                      void go(jump.value);
                    }}
                    className={View.classes('site-row', 'view-communityprompts')}
                  >
                    <input
                      aria-label={text.value.page}
                      type="number"
                      required={true}
                      min="1"
                      max={pages.value}
                      className={View.classes('jump', 'view-communityprompts')}
                      value={jump.value ?? ''}
                      onInput={(__event) => {
                        jump.value = View.inputValue(__event.currentTarget, jump.value);
                      }}
                    />
                    <span className="view-communityprompts">
                      {'/ '}
                      {pages.value}
                    </span>
                    <button type="submit" className={View.classes('site-btn sm', 'view-communityprompts')}>
                      {text.value.jump}
                    </button>
                  </form>
                </nav>
              ) : null}
            </>
          ) : null}
        </>
      )}
    </section>
  );
});
export default CommunityPrompts;
