import {
  createEffect,
  createMemo,
  createSignal,
  For,
  on,
  Show,
} from 'solid-js';
import { graphqlFetch } from '@/api/graphql';
import { t, tPlural } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { Button } from '@/ui/elements/buttons/Button';
import {
  CancelButton,
  SaveButton,
} from '@/ui/elements/buttons/StandardButtons';
import { Checkbox } from '@/ui/elements/inputs/Checkbox';
import { Select } from '@/ui/elements/selectors/Select';
import { Text } from '@/ui/elements/typography/Text';
import { CardGrid } from '@/ui/layout/CardGrid/CardGrid';
import { DetailCard } from '@/ui/layout/Detail/DetailCard';
import { PanelActions } from '@/ui/layout/Detail/PanelEdit';
import { FormSection } from '@/ui/layout/Form/FormSection';
import { HStack } from '@/ui/layout/Stack/HStack';
import { Stack } from '@/ui/layout/Stack/Stack';
import { SetCentralUserStorePermissions } from './users.generated';
import {
  grantablePermissions,
  groupPermissions,
  permissionLabel,
  PERMISSION_GROUP_LABEL_KEYS,
  samePermissions,
  type UserPermission,
} from './permissionGroups';
import {
  permissionsOutcome,
  sortedStores,
  type User,
  type UserStore,
} from './userEditor';

/*
 * A user's Permissions panel (#3326): pick one of the stores they can log in
 * to, tick what they may do there, grouped by area of the app, and Save —
 * which sends the whole set for that store (the server replaces theirs with
 * it). Copy to another store gives another of their stores the same saved
 * set. A protected user can be given permissions but lose none.
 */
export const UserPermissionsCard = (props: {
  storeId: string;
  user: User;
  /** Every permission the server can give (permissionTypes). */
  offered: UserPermission[];
  name: string;
  onSaved: () => void;
}) => {
  const stores = createMemo(() => sortedStores(props.user.stores));
  const [chosen, setChosen] = createSignal<string | undefined>();
  /** The store shown: the one picked while the user still has it, else
   *  their first (the default). */
  const store = createMemo<UserStore | undefined>(
    () => stores().find(s => s.storeId === chosen()) ?? stores()[0]
  );

  // The store's saved set — republished only when it really changes, so a
  // refetch for another panel's save keeps what is ticked here.
  const saved = createMemo<UserPermission[]>(
    () => grantablePermissions(store()?.permissions ?? []),
    [],
    { equals: samePermissions }
  );
  const [ticked, setTicked] = createSignal<Set<UserPermission>>(new Set());
  createEffect(
    on([() => store()?.storeId, saved], ([, set]) => setTicked(new Set(set)))
  );

  const groups = createMemo(() => groupPermissions(props.offered));
  const dirty = () => !samePermissions([...ticked()], saved());
  const savedHas = createMemo(() => new Set(saved()));

  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | undefined>();
  const [notice, setNotice] = createSignal<string | undefined>();
  const [copyTo, setCopyTo] = createSignal<string | undefined>();
  const [confirmCopy, setConfirmCopy] = createSignal(false);

  const toggle = (permission: UserPermission, checked: boolean) => {
    const next = new Set(ticked());
    if (checked) next.add(permission);
    else next.delete(permission);
    setTicked(next);
    setNotice(undefined);
  };

  const send = async (
    storeId: string,
    permissions: UserPermission[]
  ): Promise<boolean> => {
    if (saving()) return false;
    setSaving(true);
    setError(undefined);
    setNotice(undefined);
    const outcome = permissionsOutcome(
      await graphqlFetch(SetCentralUserStorePermissions, {
        storeId: props.storeId,
        input: { userId: props.user.id, storeId, permissions },
      })
    );
    setSaving(false);
    switch (outcome.kind) {
      case 'saved':
        props.onSaved();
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

  const save = () => {
    const current = store();
    if (current) void send(current.storeId, [...ticked()]);
  };

  const copyTarget = () => stores().find(s => s.storeId === copyTo());
  const copy = async () => {
    const target = copyTarget();
    if (!target) return;
    if (await send(target.storeId, saved())) {
      setNotice(
        t('configure.users.permissions-copied', { store: target.name })
      );
      setCopyTo(undefined);
    }
  };

  return (
    <DetailCard
      title={t('configure.users.permissions')}
      subtitle={t('configure.users.permissions-help')}
      surface="panel"
      testId="user-permissions-card"
    >
      <Show
        when={store()}
        fallback={
          <Text variant="bodySmall">
            {t('configure.users.permissions-need-store')}
          </Text>
        }
      >
        {current => (
          <Stack>
            <HStack gap="md" align="end" wrap>
              <Select
                label={t('configure.users.permissions-in')}
                width="long"
                testId="user-permissions-store-select"
                disabled={saving()}
                options={stores().map(s => ({
                  value: s.storeId,
                  label: `${s.name} (${s.code})`,
                }))}
                value={current().storeId}
                onValueChange={value => {
                  setChosen(value);
                  setError(undefined);
                  setNotice(undefined);
                }}
              />
              <Text variant="bodySmall">
                {tPlural('configure.users.permissions-count', ticked().size, {
                  total: props.offered.length,
                })}
              </Text>
            </HStack>
            <For each={groups()}>
              {group => (
                <FormSection
                  title={t(PERMISSION_GROUP_LABEL_KEYS[group.id])}
                  headingLevel="h3"
                  heading="subgroup"
                  data-testid={`user-permission-group-${group.id}`}
                >
                  <CardGrid minColumnWidth="16rem">
                    <For each={group.permissions}>
                      {permission => (
                        <Checkbox
                          label={permissionLabel(permission)}
                          testId={`user-permission-${permission}`}
                          checked={ticked().has(permission)}
                          disabled={
                            saving() ||
                            (props.user.isProtected &&
                              savedHas().has(permission))
                          }
                          onChange={checked => toggle(permission, checked)}
                        />
                      )}
                    </For>
                  </CardGrid>
                </FormSection>
              )}
            </For>
            <Show when={error()}>
              {message => (
                <Alert severity="error" testId="user-permissions-error">
                  {message()}
                </Alert>
              )}
            </Show>
            <Show when={notice()}>
              {message => (
                <Alert severity="success" testId="user-permissions-notice">
                  {message()}
                </Alert>
              )}
            </Show>
            <PanelActions>
              <Show when={dirty() && !saving()}>
                <CancelButton
                  data-testid="user-permissions-cancel"
                  onClick={() => setTicked(new Set(saved()))}
                />
              </Show>
              <SaveButton
                collapsible={false}
                data-testid="user-permissions-save"
                disabled={!dirty()}
                loading={saving()}
                onClick={save}
              />
            </PanelActions>
            <Show when={stores().length > 1}>
              <HStack gap="sm" align="end" wrap>
                <Select
                  label={t('configure.users.copy-to')}
                  width="long"
                  testId="user-permissions-copy-select"
                  disabled={saving() || dirty()}
                  placeholder={t('configure.users.pick-store')}
                  options={stores()
                    .filter(s => s.storeId !== current().storeId)
                    .map(s => ({
                      value: s.storeId,
                      label: `${s.name} (${s.code})`,
                    }))}
                  value={copyTo() ?? ''}
                  onValueChange={setCopyTo}
                />
                <Button
                  variant="secondary"
                  data-testid="user-permissions-copy"
                  disabled={!copyTarget() || saving() || dirty()}
                  disabledReason={
                    dirty() ? t('configure.users.save-before-copy') : undefined
                  }
                  onClick={() => setConfirmCopy(true)}
                >
                  {t('configure.users.copy')}
                </Button>
              </HStack>
            </Show>
            <ConfirmDialog
              open={confirmCopy()}
              onClose={() => setConfirmCopy(false)}
              title={t('configure.users.copy-title')}
              message={t('configure.users.copy-message', {
                name: props.name,
                from: current().name,
                to: copyTarget()?.name ?? '',
              })}
              confirmLabel={t('configure.users.copy')}
              onConfirm={() => void copy()}
            />
          </Stack>
        )}
      </Show>
    </DetailCard>
  );
};
