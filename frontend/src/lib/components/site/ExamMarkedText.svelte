<script lang="ts">
  let { text, highlights }: { text: string; highlights: string[] } = $props();

  // Match literal spans only. Both the source and the selected text can come from a Workflow.
  const spans = $derived.by(() => {
    const needles = highlights.map((item) => item.trim().toLowerCase()).filter(Boolean);
    if (!needles.length) return [{ text, marked: false }];
    const source = text.toLowerCase();
    let start = 0;
    const pieces = [];
    while (start < text.length) {
      const next = needles.map((needle) => ({ index: source.indexOf(needle, start), length: needle.length }))
        .filter(({ index }) => index >= 0)
        .sort((a, b) => a.index - b.index || b.length - a.length)[0];
      if (!next) {
        pieces.push({ text: text.slice(start), marked: false });
        break;
      }
      if (next.index > start) pieces.push({ text: text.slice(start, next.index), marked: false });
      start = next.index + next.length;
      pieces.push({ text: text.slice(next.index, start), marked: true });
    }
    return pieces;
  });
</script>

{#each spans as span}{#if span.marked}<mark>{span.text}</mark>{:else}{span.text}{/if}{/each}

<style>
  mark { background: #fef0ad; color: inherit; padding: 0.05em 0; border-radius: 3px; }
</style>
