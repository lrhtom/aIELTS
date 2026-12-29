import { useEffect, useState } from 'react';
import { authStore } from '../auth';
import { get } from '../react/store';
import { localeStore } from '../i18n';

const en = {
  keep: 'Keep the last recording on this device',
  saved: 'Saved on this device',
  remove: 'Remove this recording?',
  failed: 'Could not save the recording',
};
const zh = { keep: '将最新录音保留在本机', saved: '已保留在本机', remove: '移除此录音？', failed: '录音保存失败' };
export const recordingLabels = () => (get(localeStore).startsWith('zh') ? zh : en);

// Key the latest explicitly saved clip by account and session. The model
// cannot supply an account, a file path or an audio URL. Audio stays local.
async function clip(session: string, write?: Blob | null): Promise<Blob | undefined> {
  const owner = get(authStore).user?.id;
  if (!owner || !session) throw Error('Missing recording owner');
  if (write && (write.size > 20 * 1024 * 1024 || !write.type.startsWith('audio/'))) throw Error('Invalid recording');
  const key = [owner, session];
  return new Promise((resolve, reject) => {
    const open = indexedDB.open('aielts-speech', 1);
    open.onupgradeneeded = () => open.result.createObjectStore('clips');
    open.onerror = () => reject(open.error);
    open.onsuccess = () => {
      const db = open.result;
      if (owner !== get(authStore).user?.id) {
        db.close();
        reject(Error('Account changed'));
        return;
      }
      const tx = db.transaction('clips', write === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('clips');
      const request = write === undefined ? store.get(key) : write === null ? store.delete(key) : store.put(write, key);
      tx.oncomplete = () => {
        db.close();
        resolve(get(authStore).user?.id === owner && request.result instanceof Blob ? request.result : undefined);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
export function SaveRecording({ session, data }: { session: string; data: Blob }) {
  const [message, setMessage] = useState('');
  const t = recordingLabels();
  return (
    <button
      type="button"
      className="site-btn sm"
      onClick={() =>
        clip(session, data)
          .then(() => setMessage(t.saved))
          .catch(() => setMessage(t.failed))
      }
    >
      {message || t.keep}
    </button>
  );
}
export function RecordingPreview({ session }: { session: string }) {
  const [url, setURL] = useState('');
  useEffect(() => {
    let active = true;
    let current = '';
    setURL('');
    clip(session)
      .then((blob) => {
        if (active && blob) {
          current = URL.createObjectURL(blob);
          setURL(current);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
      if (current) URL.revokeObjectURL(current);
    };
  }, [session]);
  if (!url) return null;
  const t = recordingLabels();
  return (
    <div className="site-row">
      <audio controls src={url} />
      <button
        className="site-btn sm"
        onClick={() => {
          if (window.confirm(t.remove)) void clip(session, null).then(() => setURL(''));
        }}
      >
        {t.remove}
      </button>
    </div>
  );
}
