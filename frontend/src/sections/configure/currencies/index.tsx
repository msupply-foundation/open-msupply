import { createMemo, createResource, createSignal, Show } from 'solid-js';
import type { Component } from 'solid-js';
import { useParams } from '@solidjs/router';
import { graphqlFetch } from '@/api/graphql';
import { gated } from '@/api/gated';
import { t } from '@/intl';
import { Button } from '@/ui/elements/buttons/Button';
import { DataTable, type Column } from '@/ui/elements/table/DataTable';
import {
  getDateCell,
  getFlagCell,
  getNumberCell,
} from '@/ui/elements/table/tableHelpers';
import { PlusCircleIcon } from '@/ui/icons';
import { createAddAction } from '@/ui/utils/keyActions';
import { ALT_N } from '@/ui/utils/shortcuts';
import { ConfigurePageFrame } from '../shared/ConfigurePageFrame';
import { ActiveStatusBadge } from '../shared/ActiveStatus';
import { CentralCurrencies } from './currencies.generated';
import {
  homeCurrency,
  sortedCurrencies,
  type Currency,
} from './currencyEditor';
import { CurrencyEditDialog } from './CurrencyEditDialog';

/*
 * Configure › Master data › Currencies (#3326) — every currency suppliers can
 * be paid in, active and inactive, the home currency first. Add one, or open
 * one to change its code or its rate against the home currency, to make it
 * the home currency, or to make it inactive or active again (a currency is
 * never deleted: invoices and orders are valued in it). Each change is saved
 * when the user confirms it.
 *
 * Built in the Units pattern (configure/units/). Reached only on a central
 * server that owns its central data, by a user with EDIT_CENTRAL_DATA here
 * (the registry's gate); the server checks it again.
 */
const CurrenciesPage: Component = () => {
  const params = useParams<{ storeId: string }>();
  // undefined = closed; null = adding; a currency = changing that one.
  const [editing, setEditing] = createSignal<Currency | null | undefined>();

  const [data, { refetch }] = createResource(
    () => params.storeId,
    async storeId => {
      const result = await graphqlFetch(CentralCurrencies, { storeId });
      return result.kind === 'success'
        ? result.data.centralServer.currency.currencies
        : undefined;
    }
  );
  // Non-suspending: the list refetches behind the open dialog after a save.
  const currencies = createMemo(() =>
    sortedCurrencies(gated(data)?.nodes ?? [])
  );
  const homeCode = () => homeCurrency(currencies())?.code;

  const openAdd = () => setEditing(null);
  createAddAction({ name: 'configure.currencies.add', run: openAdd });

  const columns = (): Column<Currency, never>[] => [
    {
      c: { key: 'code' },
      header: () => t('label.code'),
      meta: { headerPosition: 'primary' },
    },
    {
      c: { key: 'rate' },
      header: () => t('configure.currencies.rate'),
      ...getNumberCell(),
    },
    {
      c: { accessor: row => row.isHomeCurrency, id: 'home' },
      header: () => t('configure.currencies.home'),
      ...getFlagCell(t('configure.currencies.home')),
    },
    {
      c: { accessor: row => row.dateUpdated, id: 'dateUpdated' },
      header: () => t('configure.currencies.date-updated'),
      ...getDateCell(),
    },
    {
      c: { accessor: row => row.isActive, id: 'status' },
      header: () => t('label.status'),
      cell: ctx => <ActiveStatusBadge isActive={ctx.row.original.isActive} />,
    },
  ];

  return (
    <ConfigurePageFrame
      title={t('label.currencies')}
      scope={t('configure.scope.every-store')}
      fillBody
      actions={
        <Button
          icon={<PlusCircleIcon />}
          shortcut={ALT_N}
          data-testid="new-currency-button"
          onClick={openAdd}
        >
          {t('configure.currencies.add')}
        </Button>
      }
    >
      <DataTable
        columns={columns()}
        rows={currencies()}
        rowKey={row => row.id}
        loading={data.loading}
        onRowClick={currency => setEditing(currency)}
        emptyMessage={t('configure.currencies.empty')}
      />
      <Show when={editing() !== undefined}>
        <CurrencyEditDialog
          storeId={params.storeId}
          currency={editing() ?? undefined}
          homeCode={homeCode()}
          onClose={() => setEditing(undefined)}
          onSaved={() => {
            setEditing(undefined);
            void refetch();
          }}
        />
      </Show>
    </ConfigurePageFrame>
  );
};

export default CurrenciesPage;
