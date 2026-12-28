<script lang="ts">
  import { GraduationCap, House } from '@lucide/svelte';
  import { teacherText as t } from '../../i18n/teacher';
  let { teacher = false, compact = false }: { teacher?: boolean; compact?: boolean } = $props();
</script>

<nav class="mode-switch" class:compact aria-label={$t.switchView}>
  <a href="/" class:chosen={!teacher} aria-current={!teacher ? 'page' : undefined} title={$t.website}>
    <House size={17} /><span>{$t.website}</span>
  </a>
  <a href="/teacher" class:chosen={teacher} aria-current={teacher ? 'page' : undefined} title={$t.teacher}>
    <GraduationCap size={18} /><span>{$t.teacher}</span>
  </a>
</nav>

<style>
  .mode-switch {
    display: flex; gap: 3px; flex: none; padding: 4px; margin: 12px 0 max(14px, env(safe-area-inset-bottom));
    border: 1px solid #e3e6eb; border-radius: 13px; background: #edeff2;
  }
  a {
    display: flex; align-items: center; justify-content: center; gap: 6px; flex: 1; min-height: 36px;
    color: #565f6b; border-radius: 9px; font-size: 13px; font-weight: 550; white-space: nowrap;
  }
  a:hover { background: #f7f8fb; color: #16191e; }
  .chosen, .chosen:hover { background: white; color: #1f57c8; box-shadow: 0 1px 4px #10182816; }
  .compact { flex-direction: column; width: 43px; }
  .compact span { display: none; }
</style>
