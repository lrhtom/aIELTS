<script lang="ts">
  import { teacherText } from '../../i18n/teacher';
  import Mark from '../../views/teacher/Mark.svelte';

  interface Props {
    /** Show only the icon (collapsed sidebar, narrow-screen top bar). */
    iconOnly?: boolean;
  }

  let { iconOnly = false }: Props = $props();
</script>

<a href="/" class="inline-flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground">
  <Mark />
  <span class={iconOnly ? 'sr-only' : 'text-lg font-bold'}>{$teacherText.brand}</span>
</a>
