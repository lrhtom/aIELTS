import * as View from '../../react/view';
import { authStore, clearSession } from '../../auth';
import { localeStore } from '../../i18n';
import { siteRequest, SiteError } from '../../site/backend';
import { extendedStorageKey } from '../../site/storage';
import type { ExtendedSiteState } from '../../site/types';

// Only known colors and gradients may reach the page background. Never apply arbitrary CSS from synced data.
export const backgrounds = [
  'clean',
  'warm',
  'slate',
  '#fdf8f3',
  '#f0faf4',
  '#f0f4f8',
  '#f5f0ff',
  'linear-gradient(135deg,#fdf9f0 0%,#e8f4f8 100%)',
  'linear-gradient(135deg,#f0fff4 0%,#e6f7f1 100%)',
  'linear-gradient(135deg,#f5f0ff 0%,#fde8f8 100%)',
  'linear-gradient(135deg,#e0f2fe 0%,#bfdbfe 100%)',
  'linear-gradient(135deg,#fff1f2 0%,#fde8b2 100%)',
];
export function profileBackground(value: string) {
  if (value === 'warm') return '#fdfbf7';
  if (value === 'slate') return '#f6f8fb';
  return value !== 'clean' && backgrounds.includes(value) ? value : '#ffffff';
}

type Goals = ExtendedSiteState['goals'];
const namePattern = /^[a-zA-Z0-9_一-鿿-]{2,30}$/;

export function profileImage(value?: string) {
  return typeof value === 'string' &&
    value.length <= 640000 &&
    /^data:image\/(?:jpeg|png|webp);base64,[0-9a-z+/]+=*$/i.test(value)
    ? value
    : '';
}

async function compress(file: File, limit: number) {
  if (file.size > 8 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) throw Error();
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, limit / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw Error();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = profileImage(canvas.toDataURL('image/jpeg', 0.74));
    if (!url) throw Error();
    return url;
  } finally {
    bitmap.close();
  }
}

async function removeClips(id: string) {
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.open('aielts-speech', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('clips');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('clips', 'readwrite');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
      tx.objectStore('clips').delete(IDBKeyRange.bound([id], [id, []]));
    };
  });
}

const ProfileControls = View.component<{ goals: Goals }>(function ProfileControls(input) {
  const goals = View.prop(input, 'goals');
  const zh = View.computed(() => localeStore.value.startsWith('zh'));
  const label = (cn: string, en: string) => (zh.value ? cn : en);
  const name = View.state('');
  const password = View.state('');
  const busy = View.state(false);
  const notice = View.state('');
  const deleting = View.state(false);

  async function upload(file: File | undefined, field: 'avatar' | 'background') {
    if (!file || busy.value) return;
    busy.value = true;
    notice.value = '';
    try {
      goals.value[field] = await compress(file, field === 'avatar' ? 240 : 1100);
    } catch {
      notice.value = label(
        '图片过大或格式不支持，请选择 8 MB 以内的 JPG、PNG 或 WebP。',
        'Use a smaller JPG, PNG or WebP under 8 MB.',
      );
    } finally {
      busy.value = false;
    }
  }

  async function submit() {
    const user = authStore.value.user;
    if (!user || busy.value || !password.value) return;
    const username = name.value.trim();
    if (!deleting.value && (!namePattern.test(username) || username.toLowerCase() === user.username.toLowerCase())) {
      notice.value = label(
        '请使用新用户名，限 2–30 位中文、字母、数字、下划线或短横线。',
        'Use a different name of 2–30 letters, Chinese characters, numbers, underscores or hyphens.',
      );
      return;
    }
    const question = deleting.value
      ? label(
          '永久注销账号并删除学习记录、余额和个人资料？此操作无法撤销。',
          'Permanently delete your account, study records, credits and profile? This cannot be undone.',
        )
      : label('支付 10,000 AT 并将登录名改为 ', 'Pay 10,000 AT to change your login to ') + username + '?';
    if (!window.confirm(question)) return;
    busy.value = true;
    notice.value = '';
    try {
      const body = {
        account: user.id,
        current: user.username,
        password: password.value,
      };
      if (!deleting.value) {
        await siteRequest('account/rename', { ...body, username });
        location.reload();
        return;
      }
      await siteRequest('account', body, 'DELETE');
      clearSession();
      try {
        const key = 'aielts:study:1:account:' + user.id;
        for (const k of [key, key + ':sync', key + ':allow-add', extendedStorageKey(user.id)])
          localStorage.removeItem(k);
        await removeClips(user.id);
      } catch {
        window.alert(
          label('账号已注销，请手动清除本机站点数据。', 'Account closed. Please clear this browser’s site data.'),
        );
      }
      location.replace('/login');
    } catch (error) {
      const status = error instanceof SiteError ? error.status : 0;
      notice.value =
        status === 403
          ? label('密码不正确。', 'Incorrect password.')
          : status === 402
            ? label('AT 余额不足。', 'Insufficient AT.')
            : status === 423
              ? label('请先交接班级或管理员权限。', 'Transfer classes or admin access first.')
              : status === 429
                ? label('请求过于频繁，请稍后再试。', 'Please try again later.')
                : label('操作失败，请检查用户名或刷新后重试。', 'Check the username or refresh and try again.');
    } finally {
      password.value = '';
      busy.value = false;
    }
  }
  return () => (
    <div className="site-panel" style={{ display: 'grid', gap: 16 }}>
      <div className="site-grid-2">
        {(['avatar', 'background'] as const).map((field) => (
          <div key={field} className="site-field">
            <span>{field === 'avatar' ? label('个人头像', 'Avatar') : label('主页背景', 'Home background')}</span>
            <input
              type="file"
              disabled={busy.value}
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                void upload(e.currentTarget.files?.[0], field);
                e.currentTarget.value = '';
              }}
            />
            {profileImage(goals.value[field]) ? (
              <div className="site-row">
                <img
                  alt=""
                  src={profileImage(goals.value[field])}
                  style={{
                    width: field === 'avatar' ? 52 : 100,
                    height: 52,
                    objectFit: 'cover',
                    borderRadius: field === 'avatar' ? 32 : 8,
                  }}
                />
                <button
                  className="site-btn sm"
                  onClick={() => {
                    delete goals.value[field];
                  }}
                >
                  {label('移除', 'Remove')}
                </button>
              </div>
            ) : null}
          </div>
        ))}
      </div>
      {goals.value.background ? (
        <label className="site-field">
          {label('背景模糊', 'Background blur')}
          <input
            type="range"
            min="0"
            max="16"
            value={goals.value.blur ?? 3}
            onInput={(e) => {
              goals.value.blur = e.currentTarget.valueAsNumber;
            }}
          />
        </label>
      ) : null}
      {authStore.value.user ? (
        <details>
          <summary style={{ cursor: 'pointer' }}>
            {label('登录名与账号注销', 'Username and account closure')} · {authStore.value.user.username}
          </summary>
          <form
            style={{ display: 'grid', gap: 10, marginTop: 16 }}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className="site-row">
              <button
                type="button"
                className="site-btn sm"
                disabled={busy.value}
                aria-pressed={!deleting.value}
                onClick={() => {
                  deleting.value = false;
                  notice.value = '';
                }}
              >
                {label('修改用户名', 'Change username')}
              </button>
              <button
                type="button"
                className="site-btn sm"
                disabled={busy.value}
                aria-pressed={deleting.value}
                onClick={() => {
                  deleting.value = true;
                  notice.value = '';
                }}
              >
                {label('注销账号', 'Close account')}
              </button>
            </div>
            {!deleting.value ? (
              <label className="site-field">
                {label('新用户名', 'New username')}
                <input
                  required
                  minLength={2}
                  maxLength={30}
                  autoComplete="off"
                  value={name.value}
                  onChange={(e) => {
                    name.value = e.currentTarget.value;
                  }}
                />
              </label>
            ) : (
              <p>
                {label(
                  '请先导出个人数据。注销后账号、学习记录和余额无法恢复。',
                  'Export your data first. Account deletion is permanent and removes study records and credits.',
                )}
              </p>
            )}
            <label className="site-field">
              {label('当前密码', 'Current password')}
              <input
                required
                type="password"
                autoComplete="current-password"
                value={password.value}
                onChange={(e) => {
                  password.value = e.currentTarget.value;
                }}
              />
            </label>
            <button
              className="site-btn"
              disabled={busy.value}
              style={{
                justifySelf: 'start',
                color: deleting.value ? '#b42318' : undefined,
              }}
            >
              {deleting.value
                ? label('永久注销账号', 'Permanently close account')
                : label('确认改名 · 10,000 AT', 'Rename · 10,000 AT')}
            </button>
          </form>
        </details>
      ) : null}
      {notice.value ? <p role="alert">{notice.value}</p> : null}
    </div>
  );
});
export default ProfileControls;
