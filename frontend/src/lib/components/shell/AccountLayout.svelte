<script lang="ts">
  import type { Snippet } from 'svelte';
  import LanguageSwitcher from '../LanguageSwitcher.svelte';
  import { entry } from '../../i18n/entry';
  let { children }: { children: Snippet } = $props();
</script>

<div class="entry">
  <header>
    <a href="/" class="wordmark" aria-label={$entry.home}>
      <svg viewBox="0 0 36 36" width="32" height="32" aria-hidden="true">
        <rect width="36" height="36" rx="10" fill="#215edd"/>
        <path d="M7 26 17 8h3l9 18h-5l-6-12-6 12z" fill="white"/>
        <path d="M15 26l3-6 3 6z" fill="#acd6ff"/>
      </svg>aIELTS
    </a>
    <LanguageSwitcher />
  </header>
  <main>{@render children()}</main>
</div>

<style>
  .entry {
    color-scheme: light;
    --background: white; --foreground: #18202c; --muted-foreground:#687489;
    --border: #dbe1ea; --input: #dbe1ea; --primary: #205cdb; --primary-foreground: white;
    min-height: 100dvh; background: #fff; color: #18202c;
  }
  header { height: 74px; display:flex; align-items:center; justify-content:space-between; padding-inline:clamp(20px,4vw,68px); }
  .wordmark { display:inline-flex; align-items:center; gap:10px; font-size:23px; font-weight:750; letter-spacing:-1px; color:#121c2a; }
  main { max-width:452px; margin:clamp(0px,6vh,76px) auto 0; padding:0 10px 40px; }
  main :global(.max-w-md) { padding-block:18px; }
  main :global(h1) { font-size:28px; line-height:1.25; letter-spacing:-.7px; color:#142034; }
  main :global(label) { font-size:14px; color:#334155; font-weight:550; }
  main :global(input.field-input) {
    background:white; border:1px solid #d6deea; border-radius:10px; min-height:44px;
    padding-inline:13px; color:#142034; font-size:16px;
  }
  main :global(input.field-input:focus) { border-color:#2460d8; outline:3px solid #2460d81a; }
  main :global(a) { color:#215bcd; }
  main :global(a:hover) { text-decoration:underline; }
  main :global(button[type=submit]) { background:#215edd; color:white; border-radius:10px; min-height:46px; font-size:15px; }
  main :global(button[type=submit]:hover:not(:disabled)) { background:#154cbf; }
  @media(max-height:850px){ main { margin-top:0; } header { height:60px; } }
</style>
