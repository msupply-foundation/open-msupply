import { createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { t, tPlural } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { Button } from '@/ui/elements/buttons/Button';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import { DetailCanvas } from '@/ui/layout/Detail/DetailCanvas';
import { RecordHeader } from '@/ui/layout/Detail/RecordHeader';
import { HStack } from '@/ui/layout/Stack/HStack';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  CentralUser,
  CentralUserPermissionTypes,
  CentralUserStoreOptions,
  DeleteCentralUser,
  UpdateCentralUser,
} from './users.generated';
import {
  activeInput,
  deleteUserOutcome,
  updateUserOutcome,
  userDisplayName,
  type User,
  type UserField,
} from './userEditor';
import { usersListPath } from './usersList';
import { UserDetailsCard } from './UserDetailsCard';
import { UserStoresCard } from './UserStoresCard';
import { UserPermissionsCard } from './UserPermissionsCard';
import { ResetPasswordDialog } from './ResetPasswordDialog';

/*
 * Configure › Access › Users › one user (#3326): who they are (edited in
 * place), the stores they can log in to and their permissions in each.
 * Deactivate is the everyday way to remove someone — they can't log in, their
 * history stays; Delete is separate and confirmed (they disappear and the
 * username can't be used again). Each change is saved when confirmed.
 *
 * A protected user (the server's setup admin) is shown read-only with a line
 * saying why; they can still be given more stores and permissions, and their
 * password can be reset, as it's the one typed at setup.
 */
const UserPage: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const navigate = useNavigate();

  const [data, { refetch }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async ({ storeId, id }) => {
      const result = await graphqlFetch(CentralUser, { storeId, id });
      return result.kind === 'success'
        ? result.data.centralServer.user.user
        : undefined;
    }
  );
  const [permissionTypes] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralUserPermissionTypes, {
        storeId,
      });
      return result.kind === 'success'
        ? result.data.centralServer.user.permissionTypes
        : undefined;
    }
  );
  const [storeOptions] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralUserStoreOptions, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );

  // Non-suspending reads: each panel's save refetches the user behind the
  // open page, which must not remount it.
  const user = () => gated(data) ?? undefined;
  const name = () => {
    const current = user();
    return current ? userDisplayName(current) : '';
  };
  const listPath = () => usersListPath(params.storeId);

  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();
  const [confirming, setConfirming] = createSignal<
    'deactivate' | 'delete' | undefined
  >();
  const [resetting, setResetting] = createSignal(false);
  const [notice, setNotice] = createSignal<string | undefined>();

  /** The page's own actions answer in its banner: none has a field. */
  const show = (outcome: SaveOutcome<UserField>): boolean => {
    switch (outcome.kind) {
      case 'saved':
        return true;
      case 'rejected':
        setError(t(outcome.messageKey));
        return false;
      case 'rejected-unknown':
        setError(`${t('configure.users.error.saving')} ${outcome.description}`);
        return false;
      case 'failed':
        return false;
    }
  };

  const setActive = async (current: User, isActive: boolean) => {
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    const saved = show(
      updateUserOutcome(
        await graphqlFetch(UpdateCentralUser, {
          storeId: params.storeId,
          input: activeInput(current, isActive),
        })
      )
    );
    setBusy(false);
    if (saved) void refetch();
  };

  const remove = async (current: User) => {
    if (busy()) return;
    setBusy(true);
    setError(undefined);
    setNotice(undefined);
    const saved = show(
      deleteUserOutcome(
        await graphqlFetch(DeleteCentralUser, {
          storeId: params.storeId,
          input: { id: current.id },
        })
      )
    );
    setBusy(false);
    if (saved) navigate(listPath(), { replace: true });
  };

  return (
    <Page
      fillBody
      header={
        <Header>
          <Breadcrumb
            crumbs={[
              { label: t('configure') },
              { label: t('configure.page.users'), to: listPath() },
              { label: name() || t('configure.users.user') },
            ]}
          />
        </Header>
      }
    >
      <DetailCanvas scroll>
        <Show
          when={user()}
          fallback={
            <Show when={!notFound(data)}>
              <Spinner />
            </Show>
          }
        >
          {current => (
            <>
              <RecordHeader
                back={{ label: t('configure.page.users'), to: listPath() }}
                title={name()}
                status={<ActiveStatusBadge isActive={current().isActive} />}
                facts={[
                  current().username,
                  tPlural(
                    'configure.users.store-count',
                    current().stores.length
                  ),
                ]}
                actions={
                  <HStack gap="sm" wrap>
                    <Button
                      variant="secondary"
                      data-testid="user-reset-password"
                      disabled={busy()}
                      onClick={() => {
                        setNotice(undefined);
                        setResetting(true);
                      }}
                    >
                      {t('configure.users.reset-password')}
                    </Button>
                    <Show when={!current().isProtected}>
                      <Show
                        when={current().isActive}
                        fallback={
                          <Button
                            variant="secondary"
                            data-testid="user-reactivate"
                            disabled={busy()}
                            loading={busy()}
                            onClick={() => void setActive(current(), true)}
                          >
                            {t('configure.users.reactivate')}
                          </Button>
                        }
                      >
                        <Button
                          variant="secondary"
                          data-testid="user-deactivate"
                          disabled={busy()}
                          onClick={() => setConfirming('deactivate')}
                        >
                          {t('configure.users.deactivate')}
                        </Button>
                      </Show>
                      <Button
                        variant="danger"
                        data-testid="user-delete"
                        disabled={busy()}
                        onClick={() => setConfirming('delete')}
                      >
                        {t('button.delete')}
                      </Button>
                    </Show>
                  </HStack>
                }
              />
              <Show when={current().isProtected}>
                <Alert severity="info" testId="user-protected-notice">
                  {t('configure.users.protected-notice')}
                </Alert>
              </Show>
              <Show when={!current().isActive}>
                <Alert severity="warning" testId="user-inactive-notice">
                  {t('configure.users.inactive-notice', { name: name() })}
                </Alert>
              </Show>
              <Show when={error()}>
                {message => (
                  <Alert severity="error" testId="user-action-error">
                    {message()}
                  </Alert>
                )}
              </Show>
              <Show when={notice()}>
                {message => (
                  <Alert severity="success" testId="user-action-notice">
                    {message()}
                  </Alert>
                )}
              </Show>
              <UserDetailsCard
                storeId={params.storeId}
                user={current()}
                onSaved={() => void refetch()}
              />
              <UserStoresCard
                storeId={params.storeId}
                user={current()}
                allStores={gated(storeOptions) ?? []}
                name={name()}
                onSaved={() => void refetch()}
              />
              <UserPermissionsCard
                storeId={params.storeId}
                user={current()}
                offered={gated(permissionTypes) ?? []}
                name={name()}
                onSaved={() => void refetch()}
              />

              <ConfirmDialog
                open={confirming() === 'deactivate'}
                onClose={() => setConfirming(undefined)}
                title={t('configure.users.deactivate-title')}
                message={t('configure.users.deactivate-message', {
                  name: name(),
                })}
                confirmLabel={t('configure.users.deactivate')}
                onConfirm={() => void setActive(current(), false)}
              />
              <ConfirmDialog
                open={confirming() === 'delete'}
                onClose={() => setConfirming(undefined)}
                title={t('configure.users.delete-title')}
                message={t('configure.users.delete-message', { name: name() })}
                confirmLabel={t('button.delete')}
                confirmVariant="danger"
                onConfirm={() => void remove(current())}
              />
              <Show when={resetting()}>
                <ResetPasswordDialog
                  storeId={params.storeId}
                  userId={current().id}
                  name={name()}
                  onClose={() => setResetting(false)}
                  onSaved={() => {
                    setResetting(false);
                    setNotice(
                      t('configure.users.password-set', { name: name() })
                    );
                  }}
                />
              </Show>
            </>
          )}
        </Show>
      </DetailCanvas>
      <Show when={notFound(data)}>
        <NotFoundNotice
          testId="user-not-found-notice"
          title={t('configure.users.not-found-title')}
          description={t('configure.users.not-found-description')}
          onClose={() => navigate(listPath(), { replace: true })}
        />
      </Show>
    </Page>
  );
};

export default UserPage;
