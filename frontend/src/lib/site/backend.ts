import { sessionFetch } from '../api/session-fetch';
import { apiClient } from '../api';
import { get } from '../react/store';
import { authStore } from '../auth';
import type { Classroom, ExtendedSiteState } from './types';

export class SiteError extends Error {
  constructor(public status: number, public rejected: string[] = []) { super('Site request failed'); }
}

export async function siteRequest<T>(path: string, body?: object, method = 'POST', signal?: AbortSignal): Promise<T> {
  const account = get(authStore).user?.id;
  if (!account) throw new SiteError(401);
  const headers = new Headers({ Accept: 'application/json' });
  if (body) {
    headers.set('Content-Type', 'application/json');
    headers.set('X-CSRF-Token', apiClient.getCsrfToken() ?? '');
  }
  const res = await sessionFetch('/api/v1/' + path, {
    method: body ? method : 'GET', mode: 'same-origin', credentials: 'same-origin',
    cache: 'no-store', redirect: 'error', headers, signal,
    body: body ? JSON.stringify(body) : undefined,
  });
  if (path === 'study' && res.status === 422) {
    const body = await res.json().catch(() => null);
    throw new SiteError(422, Array.isArray(body?.rejected) ? body.rejected : []);
  }
  if (!res.ok) throw new SiteError(res.status);
  const value = await res.json();
  if (get(authStore).user?.id !== account || (value.account && value.account !== account)) throw new SiteError(401);
  return value as T;
}

export async function classrooms(teacher: boolean, command?: object) {
  const result = await siteRequest<{ classes: Classroom[] }>('classes?view=' + (teacher ? 'teacher' : 'student'), command);
  return result.classes;
}

const busy = new WeakSet<ExtendedSiteState>();

export async function updateWallet(ext: ExtendedSiteState, command: object): Promise<number | null> {
  const account = get(authStore).user?.id;
  if (!account || busy.has(ext)) return null;
  busy.add(ext);
  try {
    type Wallet = Pick<ExtendedSiteState, 'transactions' | 'checkins' | 'backpack' | 'atBalance'>;
    const result = await siteRequest<{ wallet: Wallet }>('wallet', { ...command, account });
    const difference = result.wallet.atBalance - ext.atBalance;
    Object.assign(ext, result.wallet);
    return difference;
  } finally {
    busy.delete(ext);
  }
}
