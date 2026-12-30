type PreferenceKey = 'aielts-theme' | 'aielts-sidebar-collapsed';

// The origin can host other applications. Only read this application's own keys.
export function readPreference(storage: Storage, key: PreferenceKey): string | null {
  const value = storage.getItem(key);
  if (key === 'aielts-theme') return value === 'light' || value === 'dark' ? value : null;
  return value === '0' || value === '1' ? value : null;
}
