import { createMemo, createSignal, For, Show } from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { StatusBadge } from '@/ui/elements/feedback/StatusBadge';
import { Button } from '@/ui/elements/buttons/Button';
import { Combobox } from '@/ui/elements/selectors/Combobox';
import { Table } from '@/ui/elements/table/Table';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { Text } from '@/ui/elements/typography/Text';
import type { SaveOutcome } from '../shared/saveOutcome';
import {
  GrantCentralUserStoreAccess,
  RevokeCentralUserStoreAccess,
  SetCentralUserDefaultStore,
  type CentralUserStoreOptionsResult,
} from './users.generated';
import {
  defaultStoreOutcome,
  grantStoreOutcome,
  revokeStoreOutcome,
  sortedStores,
  storesToGive,
  type StoreField,
  type User,
  type UserStore,
} from './userEditor';

type StoreOption =
  CentralUserStoreOptionsResult['centralServer']['store']['stores']['nodes'][number];

/*
 * A user's Stores panel (#3326): the stores they can log in to, which is
 * their default, and changing that — give them another store, make one the
 * default, take one away (confirmed). Each change is saved at once. A
 * protected user can be given stores but lose none.
 */
export const UserStoresCard = (props: {
  storeId: string;
  user: User;
  /** Every store, for the picker. */
  allStores: StoreOption[];
  /** Name for the confirmation text. */
  name: string;
  onSaved: () => void;
}) => {
  const [picked, setPicked] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  const [removing, setRemoving] = createSignal<UserStore | undefined>();
  const [error, setError] = createSignal<
    { field: StoreField | 'form'; message: string } | undefined
  >();

  const stores = createMemo(() => sortedStores(props.user.stores));
  const options = createMemo(() => storesToGive(props.allStores, props.user));

  const show = (outcome: SaveOutcome<StoreField>): boolean => {
    switch (outcome.kind) {
      case 'saved':
        props.onSaved();
        return true;
      case 'rejected':
        setError({ field: outcome.field, message: t(outcome.messageKey) });
        return false;
      case 'rejected-unknown':
        setError({
          field: 'form',
          message: `${t('configure.users.error.saving')} ${outcome.description}`,
        });
        return false;
      case 'failed':
        return false;
    }
  };

  const run = async (save: () => Promise<SaveOutcome<StoreField>>) => {
    if (busy()) return false;
    setBusy(true);
    setError(undefined);
    const saved = show(await save());
    setBusy(false);
    return saved;
  };

  const give = async () => {
    const storeId = picked();
    if (!storeId) return;
    const variables = {
      storeId: props.storeId,
      // Their first store is their default.
      input: {
        userId: props.user.id,
        storeId,
        isDefault: props.user.stores.length === 0,
      },
    };
    const saved = await run(async () =>
      grantStoreOutcome(
        await graphqlFetch(GrantCentralUserStoreAccess, variables)
      )
    );
    if (saved) setPicked(undefined);
  };

  /** The variables naming this user and one of their stores. */
  const storeVariables = (store: UserStore) => ({
    storeId: props.storeId,
    input: { userId: props.user.id, storeId: store.storeId },
  });

  const makeDefault = (store: UserStore) => {
    const variables = storeVariables(store);
    void run(async () =>
      defaultStoreOutcome(
        await graphqlFetch(SetCentralUserDefaultStore, variables)
      )
    );
  };

  const remove = (store: UserStore) => {
    const variables = storeVariables(store);
    void run(async () =>
      revokeStoreOutcome(
        await graphqlFetch(RevokeCentralUserStoreAccess, variables)
      )
    );
  };

  return (
    <DetailCard
      title={t('configure.users.stores')}
      subtitle={t('configure.users.stores-help')}
      surface="panel"
      testId="user-stores-card"
    >
      <Stack>
        <Show
          when={stores().length > 0}
          fallback={
            <Text variant="bodySmall">
              {t('configure.users.no-stores-help')}
            </Text>
          }
        >
          <Table label={t('configure.users.stores')}>
            <thead>
              <tr>
                <th>{t('label.store')}</th>
                <th>{t('label.code')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              <For each={stores()}>
                {store => (
                  <tr data-testid={`user-store-row-${store.storeId}`}>
                    <td>
                      <HStack gap="sm">
                        {store.name}
                        <Show when={store.isDefault}>
                          <StatusBadge
                            label={t('label.default')}
                            tone="info"
                            testId="user-store-default"
                          />
                        </Show>
                      </HStack>
                    </td>
                    <td>{store.code}</td>
                    <td>
                      <HStack gap="sm" justify="end">
                        <Show when={!store.isDefault}>
                          <Button
                            variant="ghost"
                            size="small"
                            data-testid="user-store-make-default"
                            disabled={busy()}
                            onClick={() => makeDefault(store)}
                          >
                            {t('configure.users.make-default')}
                          </Button>
                        </Show>
                        <Button
                          variant="ghost"
                          size="small"
                          data-testid="user-store-remove"
                          disabled={busy() || props.user.isProtected}
                          disabledReason={
                            props.user.isProtected
                              ? t('configure.users.error.protected-stores')
                              : undefined
                          }
                          onClick={() => setRemoving(store)}
                        >
                          {t('label.remove')}
                        </Button>
                      </HStack>
                    </td>
                  </tr>
                )}
              </For>
            </tbody>
          </Table>
        </Show>
        <HStack gap="sm" align="start" wrap>
          <Combobox<StoreOption>
            label={t('configure.users.give-store')}
            width="long"
            inputTestId="user-store-picker"
            errorTestId="user-store-picker-error"
            items={options()}
            itemToString={store => `${store.name} (${store.code})`}
            itemToValue={store => store.id}
            value={picked()}
            disabled={busy()}
            placeholder={t('configure.users.pick-store')}
            error={error()?.field === 'store' ? error()?.message : undefined}
            onChange={store => {
              setPicked(store?.id);
              if (error()?.field === 'store') setError(undefined);
            }}
          />
          <Button
            variant="secondary"
            data-testid="user-store-give"
            disabled={!picked() || busy()}
            loading={busy() && !!picked()}
            onClick={() => void give()}
          >
            {t('configure.users.give-access')}
          </Button>
        </HStack>
        <Show when={error()?.field === 'form' ? error()?.message : undefined}>
          {message => (
            <Alert severity="error" testId="user-stores-error">
              {message()}
            </Alert>
          )}
        </Show>
      </Stack>
      <ConfirmDialog
        open={removing() !== undefined}
        onClose={() => setRemoving(undefined)}
        title={t('configure.users.remove-store-title')}
        message={t('configure.users.remove-store-message', {
          name: props.name,
          store: removing()?.name ?? '',
        })}
        confirmLabel={t('label.remove')}
        confirmVariant="danger"
        onConfirm={() => {
          const store = removing();
          if (store) remove(store);
        }}
      />
    </DetailCard>
  );
};
