import { describe, it, expect } from 'vitest';
import { render } from '../lib/react/testing';
import TutorMarkdown from '../lib/views/teacher/TutorMarkdown';

function markdown(content: string, streaming = false) {
  return render(TutorMarkdown, { props: { content, streaming } }).body;
}

describe('Tutor replies', () => {
  it('recognizes formatting as split delimiters arrive and handles an open code fence', () => {
    expect(markdown('**score', true)).not.toContain('<strong');
    expect(markdown('**score**', true)).toContain('<strong');
    const html = markdown('## Grammar\n\n1. *example*\n2. **word**\n\n~~~js\nlet x = 1;', true);
    for (const tag of ['h2', 'ol', 'em', 'strong', 'pre', 'code']) expect(html).toContain('<' + tag);
    expect(html).toContain('let x = 1;');
  });

  it('keeps table structure and inline code in both live and saved messages', () => {
    for (const live of [true, false]) {
      const html = markdown('| Term | Band |\n|---|---:|\n| `topic` | 7 |', live);
      for (const tag of ['table', 'thead', 'tbody', 'th', 'td', 'code']) expect(html).toContain('<' + tag);
    }
  });

  it('never loads images, injects raw tags or links to executable URLs', () => {
    const html = markdown('<script>test</script>\n\n![image](https://example.org/image) [bad](javascript:test) [good](https://example.org/)');
    expect(html).not.toContain('<script');
    expect(html).not.toContain('<img');
    expect(html).not.toContain('href="javascript:');
    expect(html).toContain('href="https://example.org/"');
  });
});
