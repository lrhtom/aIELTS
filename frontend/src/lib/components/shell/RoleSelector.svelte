<script lang="ts">
  import { roles, type Portal } from '../../auth/portal';
  import { entry } from '../../i18n/entry';

  let { role = $bindable(), disabled = false }: { role: Portal; disabled?: boolean } = $props();
</script>

<div class="roles" role="group" aria-label={$entry.chooseRole}>
  {#each roles as value}
    <button type="button" aria-pressed={role === value} data-testid={'role-' + value}
      {disabled} onclick={() => role = value}>{$entry[value]}</button>
  {/each}
</div>

<style>
  .roles { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; margin-bottom: 22px;
    background: #f1f4f8; border: 1px solid #e8edf3; border-radius: 12px; padding: 4px; }
  button { min-height: 38px; border-radius: 8px; font-size: 14px; font-weight: 550;
    color: #52627a; transition: background .15s, color .15s; }
  button:hover { color: #154eb6; }
  button[aria-pressed="true"] { color: #174fc6; background: white; box-shadow: 0 1px 4px #18396a20; }
  button:focus-visible { outline: 2px solid #2460d8; }
</style>
