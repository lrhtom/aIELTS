// Merge independent edits. An assessment and its undo must
// stay atomic, even when the two clients happened to grade the same way.
type Row = Record<string, unknown>;
function object(x: unknown): x is Row {
  return !!x && typeof x === 'object' && !Array.isArray(x);
}
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => equal(x, b[i]));
  return (
    object(a) &&
    object(b) &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every((k) => equal(a[k], b[k]))
  );
}
// Preserve object references held by active turns, job callbacks and editors.
// Only reuse an array element when its stable identity matches.
export function patchInPlace(value: unknown, next: unknown): unknown {
  if (equal(value, next)) return value;
  if (Array.isArray(value) && Array.isArray(next)) {
    const rows = indexed(value);
    if (rows && indexed(next)) {
      const values = next.map((item) => patchInPlace(rows.get(item.id), item));
      value.splice(0, value.length, ...values);
      return value;
    }
  }
  if (object(value) && object(next)) {
    for (const key of Object.keys(value)) if (!Object.hasOwn(next, key)) delete value[key];
    for (const key of Object.keys(next)) {
      if (key === '__proto__' || key === 'constructor' || key === 'prototype') continue;
      value[key] = patchInPlace(value[key], next[key]);
    }
    return value;
  }
  return next;
}
function indexed(list: unknown[]) {
  const map = new Map<string, Row>();
  for (const item of list) {
    if (!object(item) || typeof item.id !== 'string' || map.has(item.id)) return null;
    map.set(item.id, item);
  }
  return map;
}
export function mergeStudy(base: Row, local: Row, cloud: Row, preferCloud = false) {
  let conflict: string | undefined;
  function resolve(path: string, cloudValue: unknown) {
    conflict ??= path;
    if (!preferCloud) throw Error(path);
    return cloudValue;
  }
  function merge(b: unknown, a: unknown, c: unknown, path: string): unknown {
    if (equal(a, b)) return c;
    if (equal(c, b)) return a;
    if (/^\/(plans\/[^/]+\/words|customDecks\/[^/]+\/cards|exams)\/[^/]+$/.test(path)) return resolve(path, c);
    if (equal(a, c)) return a;
    if (path.startsWith('/dailyStudySeconds/') && typeof a === 'number' && typeof c === 'number' &&
        (b === undefined || typeof b === 'number')) return Math.max(a, c);
    if (Array.isArray(a) && Array.isArray(b) && Array.isArray(c)) {
      if (path.endsWith('/studiedTodayIds') && b.every((x) => a.includes(x) && c.includes(x)))
        return [...new Set([...a, ...c])];
      const left = indexed(a),
        right = indexed(c),
        original = indexed(b);
      if (!left || !right || !original) return resolve(path, c);
      return [...new Set([...left.keys(), ...right.keys()])]
        .map((id) => merge(original.get(id), left.get(id), right.get(id), path + '/' + id))
        .filter((x) => x !== undefined);
    }
    if (object(b) && object(a) && object(c)) {
      const out: Row = Object.create(null);
      for (const key of new Set([...Object.keys(a), ...Object.keys(c)])) {
        const value = merge(b[key], a[key], c[key], path + '/' + key);
        if (value !== undefined) out[key] = value;
      }
      return out;
    }
    return resolve(path, c);
  }
  try {
    return { data: merge(base, local, cloud, '') as Row, conflict };
  } catch (error) {
    return { conflict: error instanceof Error ? error.message : '/' };
  }
}
