<script lang="ts">
  // Safe pure-Svelte Markdown renderer that never injects raw HTML into the parent DOM.
  let { content }: { content: string } = $props();

  type Block =
    | { type: 'heading'; level: number; text: string }
    | { type: 'quote'; text: string }
    | { type: 'list'; items: string[] }
    | { type: 'hr' }
    | { type: 'code'; text: string }
    | { type: 'para'; text: string };

  type Span =
    | { kind: 'text'; value: string }
    | { kind: 'bold'; value: string }
    | { kind: 'code'; value: string };

  function parseBlocks(src: string): Block[] {
    const lines = src.replaceAll('\r\n', '\n').split('\n');
    const blocks: Block[] = [];
    let listItems: string[] = [];
    let codeBuf: string[] | null = null;

    const flushList = () => {
      if (listItems.length) {
        blocks.push({ type: 'list', items: listItems });
        listItems = [];
      }
    };

    for (const line of lines) {
      if (line.trim().startsWith('```')) {
        flushList();
        if (codeBuf === null) {
          codeBuf = [];
        } else {
          blocks.push({ type: 'code', text: codeBuf.join('\n') });
          codeBuf = null;
        }
        continue;
      }
      if (codeBuf !== null) {
        codeBuf.push(line);
        continue;
      }
      const trimmed = line.trim();
      if (!trimmed) {
        flushList();
        continue;
      }
      if (/^---+$/.test(trimmed)) {
        flushList();
        blocks.push({ type: 'hr' });
        continue;
      }
      const h = /^(#{1,3})\s+(.*)$/.exec(trimmed);
      if (h) {
        flushList();
        blocks.push({ type: 'heading', level: h[1]!.length, text: h[2]! });
        continue;
      }
      if (trimmed.startsWith('> ')) {
        flushList();
        blocks.push({ type: 'quote', text: trimmed.slice(2) });
        continue;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        listItems.push(trimmed.replace(/^[-*]\s+/, ''));
        continue;
      }
      flushList();
      blocks.push({ type: 'para', text: trimmed });
    }
    flushList();
    if (codeBuf !== null) blocks.push({ type: 'code', text: codeBuf.join('\n') });
    return blocks;
  }

  function parseInline(text: string): Span[] {
    const spans: Span[] = [];
    const regex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    let lastIndex = 0;
    for (const match of text.matchAll(regex)) {
      const idx = match.index ?? 0;
      if (idx > lastIndex) spans.push({ kind: 'text', value: text.slice(lastIndex, idx) });
      const token = match[0];
      if (token.startsWith('**')) spans.push({ kind: 'bold', value: token.slice(2, -2) });
      else spans.push({ kind: 'code', value: token.slice(1, -1) });
      lastIndex = idx + token.length;
    }
    if (lastIndex < text.length) spans.push({ kind: 'text', value: text.slice(lastIndex) });
    return spans;
  }

  const blocks = $derived(parseBlocks(content));
</script>

{#snippet inline(text: string)}
  {#each parseInline(text) as span}
    {#if span.kind === 'bold'}<strong>{span.value}</strong>
    {:else if span.kind === 'code'}<code>{span.value}</code>
    {:else}{span.value}{/if}
  {/each}
{/snippet}

<div class="safe-md">
  {#each blocks as block}
    {#if block.type === 'heading'}
      {#if block.level === 1}<h1>{@render inline(block.text)}</h1>
      {:else if block.level === 2}<h2>{@render inline(block.text)}</h2>
      {:else}<h3>{@render inline(block.text)}</h3>{/if}
    {:else if block.type === 'quote'}
      <blockquote>{@render inline(block.text)}</blockquote>
    {:else if block.type === 'list'}
      <ul>{#each block.items as item}<li>{@render inline(item)}</li>{/each}</ul>
    {:else if block.type === 'code'}
      <pre><code>{block.text}</code></pre>
    {:else if block.type === 'hr'}
      <hr />
    {:else}
      <p>{@render inline(block.text)}</p>
    {/if}
  {/each}
</div>

<style>
  .safe-md { display: grid; gap: 10px; line-height: 1.75; color: #202124; font-size: 14.5px; }
  h1 { font-size: 20px; font-weight: 650; margin: 4px 0 2px; }
  h2 { font-size: 16px; font-weight: 650; margin: 4px 0 2px; }
  h3 { font-size: 14.5px; font-weight: 600; }
  blockquote { border-left: 3px solid #2563d9; padding: 6px 12px; background: #f4f7fc; color: #344054; border-radius: 0 6px 6px 0; }
  ul { padding-left: 20px; list-style: disc; display: grid; gap: 4px; }
  pre { background: #f4f5f7; border: 1px solid #e5e7eb; border-radius: 8px; padding: 10px 12px; overflow-x: auto; font-size: 13px; }
  code { font-family: ui-monospace, SFMono-Regular, monospace; background: #f2f4f7; padding: 1px 5px; border-radius: 4px; font-size: 0.92em; }
  pre code { background: transparent; padding: 0; }
  hr { border: none; border-top: 1px solid #e7e8eb; margin: 6px 0; }
</style>
