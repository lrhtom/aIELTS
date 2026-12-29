import { writable } from '../../react/store';

/** Storage key for the sidebar's collapsed state. It is only a local display preference and does not go into account settings. */
const SIDEBAR_COLLAPSED_KEY = 'engram-sidebar-collapsed';

function readCollapsed(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage?.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    // Accessing localStorage itself can throw in private mode; treat it as expanded.
    return false;
  }
}

export const sidebarCollapsed = writable<boolean>(readCollapsed());

export function setSidebarCollapsed(collapsed: boolean): void {
  sidebarCollapsed.set(collapsed);
  try {
    window.localStorage?.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch {
    // When storage is unavailable the setting still applies for this session, it is just not remembered.
  }
}
