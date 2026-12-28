import * as View from '../react/view';
import Skeleton from '../components/ui/Skeleton';
import Page from '../components/ui/Page';
import { onMount } from '../react/view';
import { routeStore } from '../router';
import { t } from '../i18n';
import { apiClient, ApiClientError } from '../api';
import Select from '../components/ui/Select';
import Button from '../components/ui/Button';
import Badge from '../components/ui/Badge';
import SettingsSection from '../components/ui/SettingsSection';
import { listClasses } from '../components/ui/variants';
import { toast } from '../components/ui/toast';
import { UserMinus, UserPlus, X } from 'lucide-react';

// When embedded is true this component sits inside the deck details' "sharing" tab: it does not render the page-level width/padding shell,
// nor the page header title (the tab already indicates the current section). It is false when /decks/:id/sharing is visited directly, standing alone as a page.
interface Props {
  embedded?: boolean;
}

type Grant = { user_id: string; username: string; role: 'reader' | 'editor' };

// Invitations pending acceptance: the owner must be able to tell "already granted" from "invited but not yet accepted" — the latter can be declined at any time,
// and the UI should not present it as existing access (consent model).
type Invite = { user_id: string; username: string; role: 'reader' | 'editor'; expires_at: string };

type Sharing = { deck_id: string; deck_name: string; grants: Grant[]; pending_invites?: Invite[] };
type ViewProps = Props;
const DeckSharingView = View.component<ViewProps>(function DeckSharingView(__input) {
  const embedded = View.prop(__input, 'embedded', () => false);
  const data = View.state<Sharing | null>(null);
  const loading = View.state(true);
  const failed = View.state(false);
  const saving = View.state(false);

  // Which form's submission is in flight: only its button spins; saving still disables the remaining write operations along with it.
  const submitting = View.state<'grant' | null>(null);
  const error = View.state('');
  const username = View.state('');
  const role = View.state<'reader' | 'editor'>('reader');
  const deckId = View.computed(() => routeStore.value.params.id || '');
  const apiPath = View.computed(() => `/api/v1/decks/${encodeURIComponent(deckId.value)}/sharing`);

  async function load(): Promise<void> {
    loading.value = true;
    failed.value = false;
    try {
      data.value = await apiClient.request<Sharing>(apiPath.value);
    } catch (e) {
      failed.value = true;
      error.value = e instanceof ApiClientError && e.isForbidden ? 'deck.sharing.forbidden' : 'deck.sharing.failed';
    } finally {
      loading.value = false;
    }
  }

  async function change(method: string, path: string, body?: object): Promise<void> {
    saving.value = true;
    error.value = '';
    try {
      await apiClient.request<unknown>(path, { method, ...(body ? { body: JSON.stringify(body) } : {}) });
      await load();
    } catch (e) {
      // The other party set "do not accept shares": that is an explainable outcome, not a failure (the server's 409 recipient_refuses_shares).
      if (e instanceof ApiClientError && e.code === 'recipient_refuses_shares') error.value = 'deck.sharing.refused';
      else if (e instanceof ApiClientError && e.isForbidden) error.value = 'deck.sharing.forbidden';
      else error.value = 'deck.sharing.failed';
      toast.error(t.value(error.value));
    } finally {
      saving.value = false;
    }
  }

  async function grant(event: React.SubmitEvent): Promise<void> {
    event.preventDefault();
    submitting.value = 'grant';
    await change('POST', `${apiPath.value}/grants`, { username: username.value.trim(), role: role.value });
    submitting.value = null;
    if (!error.value) username.value = '';
  }
  const roleOptions = View.computed(() => [
    { value: 'reader', label: t.value('deck.sharing.role.reader') },
    { value: 'editor', label: t.value('deck.sharing.role.editor') },
  ]);

  onMount(() => {
    void load();
  });
  return () => {
    const visibleData = data.value;
    return (
      <Page
        embedded={embedded.value}
        testId="deck-sharing-view"
        children={() => (
          <>
            {loading.value ? (
              <Skeleton testId="deck-sharing-loading" label={t.value('common.loading')} />
            ) : (
              <>
                {failed.value ? (
                  <p role="alert" className="py-16 text-center text-sm text-destructive-foreground">
                    {t.value(error.value)}
                  </p>
                ) : (
                  <>
                    {visibleData ? (
                      <>
                        {!embedded.value ? (
                          <h1 className="mb-6 text-2xl font-semibold tracking-tight text-foreground">
                            {t.value('deck.sharing.title')}
                            {': '}
                            {visibleData.deck_name}
                          </h1>
                        ) : null}
                        <SettingsSection
                          title={t.value('deck.sharing.grants')}
                          description={t.value('deck.sharing.grants_hint')}
                          testId="sharing-members"
                          children={() => (
                            <>
                              <form onSubmit={grant} className="flex flex-wrap items-end gap-2">
                                <label className="min-w-48 flex-1 text-sm font-medium text-foreground">
                                  {t.value('deck.sharing.username')}{' '}
                                  <input
                                    required={true}
                                    className="field-input mt-1.5 block w-full text-sm"
                                    value={username.value ?? ''}
                                    onInput={(__event) => {
                                      username.value = View.inputValue(__event.currentTarget, username.value);
                                    }}
                                  />
                                </label>
                                <Select
                                  value={role.value}
                                  onValueChange={(value) => (role.value = value as typeof role.value)}
                                  ariaLabel={t.value('deck.sharing.role_label')}
                                  options={roleOptions.value}
                                  class="w-28"
                                />
                                <Button
                                  type="submit"
                                  size="lg"
                                  loading={submitting.value === 'grant'}
                                  disabled={saving.value}
                                  testId="sharing-grant"
                                  children={() => (
                                    <>
                                      <UserPlus aria-hidden="true" className="size-4" />
                                      <span>{t.value('deck.sharing.grant')}</span>
                                    </>
                                  )}
                                />
                              </form>
                              {visibleData.grants.length > 0 || (visibleData.pending_invites ?? []).length > 0 ? (
                                <ul className={[listClasses.root, ' mt-4'].join('')}>
                                  {View.items(visibleData.grants).map((g, __index) => (
                                    <View.Fragment key={View.keyFor(g.user_id)}>
                                      {
                                        <li className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0">
                                          <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                                            {g.username}
                                          </span>
                                          <Select
                                            size="sm"
                                            value={g.role}
                                            onValueChange={(next) =>
                                              change('POST', `${apiPath.value}/grants`, {
                                                user_id: g.user_id,
                                                role: next,
                                              })
                                            }
                                            ariaLabel={t.value('deck.sharing.role_label')}
                                            options={roleOptions.value}
                                            class="w-28"
                                          />
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            label={t.value('deck.sharing.revoke')}
                                            title={t.value('deck.sharing.revoke')}
                                            disabled={saving.value}
                                            onclick={() => change('DELETE', `${apiPath.value}/grants/${g.user_id}`)}
                                            class="hover:bg-destructive-soft hover:text-destructive-foreground"
                                            children={() => <UserMinus aria-hidden="true" className="size-4" />}
                                          />
                                        </li>
                                      }
                                    </View.Fragment>
                                  ))}{' '}
                                  {View.items(visibleData.pending_invites ?? []).map((invite, __index) => (
                                    <View.Fragment key={View.keyFor(invite.user_id)}>
                                      {
                                        <li
                                          data-testid="sharing-pending-invites"
                                          title={t.value('deck.sharing.pending_hint')}
                                          className="flex items-center gap-3 border-b border-border px-4 py-2.5 last:border-b-0"
                                        >
                                          <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
                                            {invite.username}
                                          </span>
                                          <Badge
                                            variant="warning"
                                            children={() => t.value('deck.sharing.pending_title')}
                                          />
                                          <span className="w-28 text-[13px] text-muted-foreground">
                                            {t.value(`deck.sharing.role.${invite.role}`)}
                                          </span>
                                          <Button
                                            variant="ghost"
                                            size="icon"
                                            label={t.value('deck.sharing.revoke')}
                                            title={t.value('deck.sharing.revoke')}
                                            disabled={saving.value}
                                            onclick={() =>
                                              change('DELETE', `${apiPath.value}/grants/${invite.user_id}`)
                                            }
                                            children={() => <X aria-hidden="true" className="size-4" />}
                                          />
                                        </li>
                                      }
                                    </View.Fragment>
                                  ))}
                                </ul>
                              ) : null}
                            </>
                          )}
                        />
                      </>
                    ) : null}
                  </>
                )}
              </>
            )}
          </>
        )}
      />
    );
  };
});
export default DeckSharingView;
