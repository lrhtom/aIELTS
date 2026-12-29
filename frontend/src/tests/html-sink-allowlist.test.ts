import { describe, it, expect } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

// Production React components must not insert raw HTML into the parent document.
const SRC_ROOT = fileURLToPath(new URL('..', import.meta.url));
const USE_PATTERN = /dangerouslySetInnerHTML(?:\s*=\s*\{\{[^}]*\}\})?/g;

function normalise(expression: string): string {
  return expression.replace(/\s+/g, '');
}

function componentFiles(directory: string): string[] {
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...componentFiles(full));
    else if (entry.name.endsWith('.tsx')) files.push(full);
  }
  return files;
}

/** Every HTML sink as `<relative file>::<expression>`, with duplicates kept so the comparison counts uses too. */
function findSinks(): string[] {
  const sinks: string[] = [];
  for (const file of componentFiles(SRC_ROOT)) {
    const relative = path.relative(SRC_ROOT, file).split(path.sep).join('/');
    if (relative === 'lib/react/testing.tsx') continue;
    const content = fs.readFileSync(file, 'utf-8');
    for (const match of content.matchAll(USE_PATTERN)) {
      sinks.push(`${relative}::${normalise(match[0])}`);
    }
  }
  return sinks.sort();
}

describe('parent document HTML sinks', () => {
  it('keeps raw HTML out of production components', () => {
    expect(findSinks()).toEqual([]);
  });
});
