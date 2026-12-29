import { describe, expect, it } from 'vitest';
import { visualDocument } from '../lib/views/teacher/TutorVisual';

describe('Tutor demonstrations', () => {
  it('retains accessible interaction without script, embedded content or navigation', () => {
    const page = visualDocument(
      'html',
      '<details open><summary>Try</summary><b onclick="x()">Example</b></details><script>x()</script><a href="/x">link</a><iframe></iframe><img src="/x">',
      true,
    );
    expect(page).toContain('<summary>Try</summary>');
    expect(page).toContain("default-src 'none'");
    expect(page).not.toMatch(/onclick|<script|<iframe|<img|href=/i);
  });
  it('rejects diagram directives and navigation', () => {
    for (const source of [
      '%%{init:{}}%%',
      'flowchart LR\nclick A "url"',
      'flowchart LR\nA[<img>]',
      'graph LR\nA-->B\n%%{init:{}}%%',
    ]) {
      expect(visualDocument('mermaid', source, true)).toBeNull();
    }
    expect(visualDocument('mermaid', 'flowchart LR\nA-->B', true)).toContain('data-diagram=');
  });
});
