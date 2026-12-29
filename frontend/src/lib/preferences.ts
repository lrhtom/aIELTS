// Migrate only known display preferences. An explicit current value always wins.
const previousKeys = {
  'aielts-theme': 'engram-theme',
  'aielts-sidebar-collapsed': 'engram-sidebar-collapsed',
} as const;

export function readPreference(storage: Storage, key: keyof typeof previousKeys): string | null {
  const current = storage.getItem(key);
  if (current !== null) return current;
  const previous = previousKeys[key];
  const saved = storage.getItem(previous);
  if (saved === null) return null;
  const valid = key === 'aielts-theme'
    ? saved === 'light' || saved === 'dark'
    : saved === '0' || saved === '1';
  if (!valid) return null;
  try {
    storage.setItem(key, saved);
    storage.removeItem(previous);
  } catch {
    // Read-only storage still provides a usable value for the current page.
  }
  return saved;
}
