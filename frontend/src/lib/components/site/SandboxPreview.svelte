<script lang="ts">
  // Strictly isolated iframe preview for user/AI-generated Creative Workshop HTML.
  // No allow-same-origin, so the preview cannot read parent cookies, localStorage, or DOM.
  let { html, title = 'Workshop Preview' }: { html: string; title?: string } = $props();
</script>

<iframe
  class="sandbox-frame"
  {title}
  sandbox="allow-scripts"
  referrerpolicy="no-referrer"
  srcdoc={html}
></iframe>

<style>
  .sandbox-frame {
    width: 100%;
    min-height: 360px;
    border: 1px solid #e4e7ec;
    border-radius: 10px;
    background: #ffffff;
  }
</style>
