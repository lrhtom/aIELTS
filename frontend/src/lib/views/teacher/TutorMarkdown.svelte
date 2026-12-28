<script lang="ts">
  import { marked, type MarkedToken, type Token } from 'marked';

  let { content, streaming = false }: { content: string; streaming?: boolean } = $props();

  // Tokenize the current prefix, including open code fences. Only Svelte creates
  // DOM nodes. Raw HTML stays text and image URLs never trigger network requests.
  const tokens = $derived.by(() => {
    try {
      return marked.lexer(content, { gfm: true, breaks: true });
    } catch {
      return null;
    }
  });

  function externalLink(href: string): string | null {
    try {
      const url = new URL(href);
      if (url.username || url.password) return null;
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
    } catch {
      return null;
    }
  }
</script>

{#snippet renderTokens(items: Token[], depth: number)}
  {#each items as item}
    {@const token = item as MarkedToken}
    {#if depth >= 32}
      {token.raw}
    {:else if token.type === 'heading'}
      <svelte:element this={'h' + token.depth} class="heading">
        {@render renderTokens(token.tokens, depth + 1)}
      </svelte:element>
    {:else if token.type === 'paragraph'}
      <p>{@render renderTokens(token.tokens, depth + 1)}</p>
    {:else if token.type === 'strong'}
      <strong>{@render renderTokens(token.tokens, depth + 1)}</strong>
    {:else if token.type === 'em'}
      <em>{@render renderTokens(token.tokens, depth + 1)}</em>
    {:else if token.type === 'del'}
      <del>{@render renderTokens(token.tokens, depth + 1)}</del>
    {:else if token.type === 'code'}
      <pre><code>{token.text}</code></pre>
    {:else if token.type === 'codespan'}
      <code>{token.text}</code>
    {:else if token.type === 'blockquote'}
      <blockquote>{@render renderTokens(token.tokens, depth + 1)}</blockquote>
    {:else if token.type === 'list'}
      {#if token.ordered}
        <ol start={Number(token.start)}>{@render renderTokens(token.items, depth + 1)}</ol>
      {:else}
        <ul>{@render renderTokens(token.items, depth + 1)}</ul>
      {/if}
    {:else if token.type === 'list_item'}
      <li>{@render renderTokens(token.tokens, depth + 1)}</li>
    {:else if token.type === 'checkbox'}
      <span>{token.checked ? '☑' : '☐'} </span>
    {:else if token.type === 'table'}
      <div class="table-wrap">
        <table>
          <thead><tr>
            {#each token.header as cell}
              <th scope="col" style:text-align={cell.align}>{@render renderTokens(cell.tokens, depth + 1)}</th>
            {/each}
          </tr></thead>
          <tbody>
            {#each token.rows as row}
              <tr>
                {#each row as cell}
                  <td style:text-align={cell.align}>{@render renderTokens(cell.tokens, depth + 1)}</td>
                {/each}
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else if token.type === 'link'}
      {@const href = externalLink(token.href)}
      {#if href}
        <a {href} rel="noopener noreferrer" target="_blank">{@render renderTokens(token.tokens, depth + 1)}</a>
      {:else}
        {@render renderTokens(token.tokens, depth + 1)}
      {/if}
    {:else if token.type === 'text' && token.tokens}
      {@render renderTokens(token.tokens, depth + 1)}
    {:else if token.type === 'br'}
      <br />
    {:else if token.type === 'hr'}
      <hr />
    {:else if token.type !== 'space' && token.type !== 'def'}
      {token.text}
    {/if}
  {/each}
{/snippet}

<div class="tutor-markdown" aria-busy={streaming}>
  {#if tokens}
    {@render renderTokens(tokens, 0)}
  {:else}
    <div class="plain">{content}</div>
  {/if}
</div>

<style>
  .tutor-markdown { min-width: 0; color: #24292f; line-height: 1.75; overflow-wrap: anywhere; }
  .plain { white-space: pre-wrap; }
  .tutor-markdown :global(> * + *) { margin-top: .8em; }
  .heading { color: #181e29; line-height: 1.42; font-weight: 650; font-size: 1.07em; }
  .tutor-markdown :global(h1) { font-size: 1.35em; }
  .tutor-markdown :global(h2) { font-size: 1.2em; }
  strong { font-weight: 650; }
  a { color: #205bc7; text-decoration: underline; text-underline-offset: 3px; }
  ul, ol { padding-left: 1.55em; }
  ul { list-style: disc; }
  ol { list-style: decimal; }
  li + li, li > :global(p + p) { margin-top: .3em; }
  blockquote { border-left: 3px solid #b7c8de; padding-left: 1em; color: #475569; }
  hr { border: none; border-top: 1px solid #e2e6eb; }
  code { font: .9em/1.6 ui-monospace, Consolas, monospace; background: #f0f2f5; border-radius: 5px; padding: .12em .32em; }
  pre, .table-wrap { max-width: 100%; overflow-x: auto; border: 1px solid #e0e5ed; border-radius: 10px; }
  pre { white-space: pre; background: #f7f8fa; padding: 14px 16px; line-height: 1.5; }
  pre code { background: transparent; padding: 0; }
  table { width: 100%; font-size: .94em; border-collapse: collapse; text-align: left; }
  th { background: #f5f7fa; font-weight: 600; }
  th, td { padding: 9px 14px; min-width: 7em; vertical-align: top; }
  td { border-top: 1px solid #e0e5ed; }
  th + th, td + td { border-left: 1px solid #e0e5ed; }
</style>
