import type { User } from '../api';

export const roles = ['student', 'teacher', 'admin'] as const;
export type Portal = (typeof roles)[number];

export function selectedPortal(): Portal {
  const role = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('role');
  return role === 'teacher' || role === 'admin' ? role : 'student';
}

export function accountPath(path: '/login' | '/register', role: Portal) {
  return role === 'student' ? path : path + '?role=' + role;
}

export function homeFor(user?: User | null) {
  if (user?.role === 'admin') return '/admin-portal';
  if (user?.portal === 'teacher') return '/teacher-portal';
  return '/';
}

const publicPages = new Set([
  '/login', '/login/totp', '/register', '/setup', '/forgot-password', '/reset-password',
  '/verify-email', '/confirm-email-change', '/unsubscribe',
]);

export function redirectFor(path: string, user: User | null): string | null {
  const admin = /^\/(admin|admin-portal|console)(\/|$)/.test(path);
  const teacher = /^\/teacher-portal(\/|$)/.test(path);
  if (!user) {
    if (publicPages.has(path)) return null;
    return accountPath('/login', admin ? 'admin' : teacher ? 'teacher' : 'student');
  }
  const home = homeFor(user);
  if (['/login', '/login/totp', '/setup', '/register'].includes(path)) return home;
  if (admin && home !== '/admin-portal') return home;
  if (teacher && home !== '/teacher-portal') return home;
  if (path === '/' && home !== '/') return home;
  return null;
}
