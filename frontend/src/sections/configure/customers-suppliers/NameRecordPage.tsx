import { createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useNavigate, useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated, notFound } from '@/api/gated';
import { formatNumber, t, tPlural } from '@/intl';
import { Alert } from '@/ui/elements/feedback/Alert';
import { Button } from '@/ui/elements/buttons/Button';
import { ConfirmDialog } from '@/ui/elements/feedback/ConfirmDialog';
import { NotFoundNotice } from '@/ui/elements/feedback/NotFoundNotice';
import { Spinner } from '@/ui/elements/feedback/Spinner';
import { DetailCanvas } from '@/ui/layout/Detail/DetailCanvas';
import { RecordHeader } from '@/ui/layout/Detail/RecordHeader';
import { Page } from '@/ui/layout/Page/Page';
import { Header } from '@/ui/layout/Header/Header';
import { Breadcrumb } from '@/ui/layout/Header/Breadcrumb';
import {
  CentralName,
  CentralNameCurrencyOptions,
  CentralNameStoreOptions,
  CentralNameStores,
  DeleteCentralName,
} from './customersSuppliers.generated';
import {
  deleteNameOutcome,
  marksOf,
  rolesOf,
  ROLE_LABEL_KEYS,
} from './nameEditor';
import { MarkBadges } from './nameLabels';
import {
  ContactCard,
  DetailsCard,
  StoresCard,
  TermsCard,
} from './NameRecordCards';

/*
 * Configure › Customers & suppliers › one name (#3326): who they are, how to
 * reach them, their codes and terms, and which stores see them — one card per
 * group, each edited in place and saved on its own Save. Not legacy mSupply's
 * 17 tabs: a store's orders and shipments with them are store data, on the
 * store's own Customers or Suppliers page.
 *
 * Delete marks the name deleted (it stays, so what refers to it still finds
 * it); the server refuses a name in use and says what uses it.
 */
const NameRecordPage: Component = () => {
  const params = useParams<{ storeId: string; id: string }>();
  const navigate = useNavigate();
  const listPath = () => `/${params.storeId}/configure/customers-suppliers`;

  const [record, { refetch }] = createResource(
    () => ({ storeId: params.storeId, id: params.id }),
    async variables => {
      const result = await graphqlFetch(CentralName, variables);
      if (result.kind !== 'success') return undefined;
      return result.data.centralServer.name.name;
    }
  );
  const [joins, { refetch: refetchJoins }] = createResource(
    () => ({ storeId: params.storeId, nameId: params.id }),
    async variables => {
      const result = await graphqlFetch(CentralNameStores, variables);
      return result.kind === 'success'
        ? result.data.centralServer.name.nameStores.nodes
        : undefined;
    }
  );
  const [stores] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralNameStoreOptions, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.store.stores.nodes
        : undefined;
    }
  );
  const [currencies] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralNameCurrencyOptions, {
        storeId,
      });
      return result.kind === 'success'
        ? result.data.centralServer.currency.currencies.nodes
        : undefined;
    }
  );
  // Every read is non-suspending: each refetches behind a card being edited.
  const found = () => gated(record) ?? undefined;

  const [confirmingDelete, setConfirmingDelete] = createSignal(false);
  const [deleting, setDeleting] = createSignal(false);
  const [deleteError, setDeleteError] = createSignal<string>();

  const remove = async (id: string) => {
    setDeleting(true);
    setDeleteError(undefined);
    const outcome = deleteNameOutcome(
      await graphqlFetch(DeleteCentralName, { storeId: params.storeId, id })
    );
    setDeleting(false);
    switch (outcome.kind) {
      case 'deleted':
        void refetch();
        return;
      case 'in-use':
        setDeleteError(
          t('configure.customers-suppliers.delete-in-use', {
            description: outcome.description,
          })
        );
        return;
      case 'rejected':
        setDeleteError(t(outcome.messageKey));
        return;
      case 'rejected-unknown':
        setDeleteError(
          `${t('configure.customers-suppliers.error.delete')} ${outcome.description}`
        );
        return;
      case 'failed':
        return;
    }
  };

  const onSaved = () => void refetch();

  return (
    <Page
      fillBody
      header={
        <Header>
          <Breadcrumb
            crumbs={[
              { label: t('configure') },
              {
                label: t('configure.page.customers-suppliers'),
                to: listPath(),
              },
              { label: found()?.name ?? '' },
            ]}
          />
        </Header>
      }
    >
      <Show
        when={found()}
        fallback={
          <Show when={notFound(record)} fallback={<Spinner center />}>
            <NotFoundNotice
              testId="name-not-found-notice"
              title={t('configure.customers-suppliers.not-found')}
              description={t('configure.customers-suppliers.back-to-list')}
              onClose={() => navigate(listPath())}
            />
          </Show>
        }
      >
        {name => (
          <DetailCanvas scroll>
            <RecordHeader
              back={{
                label: t('configure.page.customers-suppliers'),
                to: listPath(),
              }}
              title={name().name}
              status={
                <Show when={marksOf(name()).length > 0}>
                  <MarkBadges marks={marksOf(name())} />
                </Show>
              }
              facts={[
                name().code,
                rolesOf(name())
                  .map(role => t(ROLE_LABEL_KEYS[role]))
                  .join(', ') || t('configure.customers-suppliers.no-roles'),
                tPlural(
                  'configure.customers-suppliers.store-count',
                  name().storeCount,
                  { count: formatNumber(name().storeCount) }
                ),
              ]}
              actions={
                <Show when={!name().deletedDatetime}>
                  <Button
                    variant="danger"
                    size="small"
                    data-testid="name-delete-button"
                    loading={deleting()}
                    onClick={() => setConfirmingDelete(true)}
                  >
                    {t('button.delete')}
                  </Button>
                </Show>
              }
            />
            <Show when={deleteError()}>
              <Alert severity="error" testId="name-delete-error">
                {deleteError()}
              </Alert>
            </Show>
            <DetailsCard
              storeId={params.storeId}
              name={name()}
              onSaved={onSaved}
            />
            <ContactCard
              storeId={params.storeId}
              name={name()}
              onSaved={onSaved}
            />
            <TermsCard
              storeId={params.storeId}
              name={name()}
              currencies={gated(currencies) ?? []}
              onSaved={onSaved}
            />
            <StoresCard
              storeId={params.storeId}
              name={name()}
              joins={gated(joins) ?? []}
              stores={gated(stores) ?? []}
              onSaved={() => {
                void refetchJoins();
                void refetch();
              }}
            />
            <ConfirmDialog
              open={confirmingDelete()}
              onClose={() => setConfirmingDelete(false)}
              title={t('configure.customers-suppliers.delete-title')}
              message={t('configure.customers-suppliers.delete-message', {
                name: name().name,
              })}
              confirmLabel={t('button.delete')}
              confirmVariant="danger"
              onConfirm={() => void remove(name().id)}
            />
          </DetailCanvas>
        )}
      </Show>
    </Page>
  );
};

export default NameRecordPage;
