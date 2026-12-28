<script lang="ts">
  import { LogOut } from '@lucide/svelte';
  import { authStore, logout } from '../../auth';
  import { accountPath } from '../../auth/portal';
  import { entry } from '../../i18n/entry';
  import { t } from '../../i18n';
  import { toast } from '../ui/toast';

  let { current }: { current: 'teacher' | 'admin' } = $props();
  async function signOut() {
    try {
      await logout();
      window.location.replace(accountPath('/login', current));
    } catch {
      toast.error($t('error.unknown'));
    }
  }
</script>

<button class="icon" aria-label={$entry.signOut} title={$entry.signOut}
  disabled={$authStore.loading} onclick={signOut}><LogOut /></button>
